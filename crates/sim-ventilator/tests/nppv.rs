//! NPPV(docs/models/ventilator.md「NPPV の送気」「NPPV のリークの見積もり」「検証」の NPPV の行)。
//! 実測値は `--nocapture` で表示する。

mod common;

use common::*;
use serde_json::{Value, json};
use sim_ventilator::machine::measure::BreathMeasure;
use sim_ventilator::machine::{BreathKind, CycledBy, Trigger};
use sim_ventilator::{Event, Sim};

fn step_ms(sim: &mut Sim, ms: u32) -> Vec<Event> {
    sim.step(ms).expect("数値の異常")
}

/// `nppv.json`(正常肺・気道抵抗 3・努力 16 /分・強さ 6 cmH2O・ゆらぎなし・口鼻マスク・S/T 10/4)の設定を変えたもの
fn nppv(change: Value) -> Value {
    let mut scenario = fixture("nppv");
    let mut settings = scenario
        .pointer("/machine/settings")
        .cloned()
        .expect("設定");
    for (key, value) in change.as_object().expect("オブジェクト") {
        set(&mut settings, &format!("/{key}"), value.clone());
    }
    set(&mut scenario, "/machine/settings", settings);
    scenario
}

/// 始めからの、マスクの縁の意図しないリーク(係数 k。0.01 L/min。n = 0.5)
fn with_leak(mut scenario: Value, k_clpm: u32) -> Value {
    set(&mut scenario, "/mask/leak", json!({ "k_clpm": k_clpm }));
    scenario
}

/// 途中でマスクがずれる(`at_ms` 刻みから。係数 k)
fn with_displacement(mut scenario: Value, at_ms: u32, k_clpm: u32) -> Value {
    set(
        &mut scenario,
        "/events",
        json!([{ "id": "mask", "trigger": { "type": "time", "at_ms": at_ms },
                 "change": { "type": "mask_leak", "k_clpm": k_clpm } }]),
    );
    scenario
}

/// 呼吸の終わり(刻み・終わり方・測定値)
fn ends(events: &[Event]) -> Vec<(u64, CycledBy, BreathMeasure)> {
    events
        .iter()
        .filter_map(|e| match e {
            Event::BreathEnd {
                tick,
                cycled_by,
                measure,
            } => Some((*tick, *cycled_by, *measure)),
            _ => None,
        })
        .collect()
}

/// 刻みごとの記録から、呼気相・吸気相の圧の、目標からのずれの最大(0.01 cmH2O)と、
/// 呼気の始めに圧が EPAP ± 1 に入るまでの時間の最大(ms)。吸気相は立ち上がり + 100 ms から、呼気相は始めの `skip_exp_ms` を除く
fn pressure_errors(
    ticks: &[Tick],
    epap_ccm: i32,
    ipap_ccm: i32,
    rise_ms: u64,
    skip_exp_ms: u64,
) -> (i32, i32, usize, u64) {
    let all_events: Vec<Event> = ticks.iter().flat_map(|t| t.events.clone()).collect();
    let first_tick = ticks.first().map_or(0, |t| t.tick);
    let (mut exp_err, mut insp_err, mut breaths, mut settle_ms) = (0, 0, 0, 0);
    for (end_tick, _, measure) in ends(&all_events) {
        let start = end_tick - u64::from(measure.insp_ms + measure.exp_ms);
        if start < first_tick {
            continue;
        }
        breaths += 1;
        let insp_end = start + u64::from(measure.insp_ms);
        if let Some(settled) = ticks
            .iter()
            .find(|t| t.tick >= insp_end && (t.sensed.py_ccm - epap_ccm).abs() <= 100)
        {
            settle_ms = settle_ms.max(settled.tick - insp_end);
        }
        for t in ticks
            .iter()
            .filter(|t| t.tick >= start && t.tick < end_tick)
        {
            let py = t.sensed.py_ccm;
            if t.tick < insp_end {
                if t.tick >= start + rise_ms + 100 {
                    insp_err = insp_err.max((py - ipap_ccm).abs());
                }
            } else if t.tick >= insp_end + skip_exp_ms {
                exp_err = exp_err.max((py - epap_ccm).abs());
            }
        }
    }
    (exp_err, insp_err, breaths, settle_ms)
}

/// EPAP 4・IPAP 8〜10 で、総リーク 30〜60 L/min でも、マスクの圧が設定の ± 1 cmH2O に保たれる。
/// 呼気の始めは IPAP から EPAP へ下がる途中なので、呼気は始めの 0.3 秒を除いて見る(下がるまでの時間も表示する)
#[test]
fn mask_pressure_tracks_epap_and_ipap_with_leak() {
    for (ipap, k_clpm) in [(1000, 800), (800, 800), (1000, 1200), (800, 1500)] {
        let mut sim = common::sim(&with_leak(nppv(json!({ "ipap_ccm": ipap })), k_clpm));
        step_ms(&mut sim, 10_000);
        let ticks = record(&mut sim, 20_000);
        let (exp_err, insp_err, breaths, settle_ms) = pressure_errors(&ticks, 400, ipap, 200, 0);
        let (exp_late, _, _, _) = pressure_errors(&ticks, 400, ipap, 200, 300);
        let last = sim.view().last_breath.expect("呼吸");
        println!(
            "IPAP {} / EPAP 4・リーク k {:.0} L/min: 総リーク {:.1} L/min・患者リーク {:.1} L/min・{breaths} 呼吸・\
             呼気のずれ 最大 {:.2}(始めの 0.3 秒を除くと {:.2}。± 1 に入るまで 最大 {settle_ms} ms)・吸気のずれ 最大 {:.2} cmH2O・PEEP {:.2}・ピーク {:.2}",
            ipap / 100,
            f64::from(k_clpm) / 100.0,
            f64::from(last.total_leak_mlpm.unwrap_or(0)) / 1000.0,
            f64::from(last.patient_leak_mlpm.unwrap_or(0)) / 1000.0,
            f64::from(exp_err) / 100.0,
            f64::from(exp_late) / 100.0,
            f64::from(insp_err) / 100.0,
            f64::from(last.peep_ccm) / 100.0,
            f64::from(last.peak_ccm) / 100.0,
        );
        let total = last.total_leak_mlpm.unwrap_or(0);
        assert!((30_000..=60_000).contains(&total), "総リーク {total}");
        assert!(breaths >= 4);
        assert!(exp_late <= 100, "呼気のずれ {exp_late}");
        assert!(settle_ms <= 300, "{settle_ms}");
        assert!(insp_err <= 100, "吸気のずれ {insp_err}");
    }
}

/// 意図的リーク(呼気ポート)は `7.3 · P^0.56` L/min。マスクの種類の曲線を症例で上書きできる
#[test]
fn intentional_leak_matches_formula() {
    for (port, k, n) in [(None, 7.3, 0.56), (Some((500, 60)), 5.0, 0.60)] {
        let mut scenario = nppv(json!({}));
        if let Some((k_clpm, n_centi)) = port {
            set(
                &mut scenario,
                "/mask/port",
                json!({ "k_clpm": k_clpm, "n_centi": n_centi }),
            );
        }
        let mut sim = common::sim(&scenario);
        step_ms(&mut sim, 5000);
        let mut worst = 0.0_f64;
        for _ in 0..5000 {
            step_ms(&mut sim, 1);
            let py = sim.debug_state().py_cmh2o;
            let expected_lpm = k * py.powf(n);
            let actual_lpm = sim.debug_flows().q_port_lps * 60.0;
            worst = worst.max((actual_lpm - expected_lpm).abs() / expected_lpm);
        }
        println!(
            "呼気ポート k {k}・n {n}: 式との違い 最大 {:.3} %",
            worst * 100.0
        );
        assert!(worst < 0.01);
    }
    // 10 cmH2O で約 27 L/min
    assert!((7.3 * 10.0_f64.powf(0.56) - 26.5).abs() < 0.5);
}

/// 見積もりの係数(µL/s/√cmH2O)と、症例の意図しないリークの係数(0.01 L/min)の差(%)
fn ku_error_pct(sim: &Sim, k_clpm: u32) -> f64 {
    let (ku, _) = sim.debug_nppv_estimate().expect("NPPV");
    let truth = f64::from(k_clpm) / 100.0 / 60.0 * 1e6;
    (f64::from(ku) - truth) / truth * 100.0
}

/// リークの見積もりは、入れた意図しないリークに追いつく(始めから・途中で増えたとき・直して減ったとき)
#[test]
fn leak_estimate_converges_to_injected_leak() {
    // 始めからのリーク: 準備の時間(60 秒)の間に追いつく
    for k_clpm in [0, 500, 1500] {
        let mut sim = common::sim(&with_leak(nppv(json!({})), k_clpm));
        step_ms(&mut sim, 10_000);
        let (ku, patient) = sim.debug_nppv_estimate().expect("NPPV");
        let error = if k_clpm == 0 {
            f64::from(ku)
        } else {
            ku_error_pct(&sim, k_clpm)
        };
        println!(
            "始めからのリーク k {:.0} L/min: 見積もり {ku} µL/s/√cmH2O(違い {error:.1}{})・患者の流量の見積もり {patient} mL/min",
            f64::from(k_clpm) / 100.0,
            if k_clpm == 0 { " µL/s" } else { " %" }
        );
        if k_clpm == 0 {
            assert!(ku < 5000, "{ku}");
        } else {
            assert!(error.abs() < 5.0, "{error}");
        }
    }
    // 途中でマスクがずれる(k 20 L/min・すぐ): 何呼吸で 5 % に入るか
    let mut sim = common::sim(&with_displacement(nppv(json!({})), 10_000, 2000));
    step_ms(&mut sim, 10_000);
    let mut breaths = 0;
    let mut converged = None;
    let mut trace = Vec::new();
    for _ in 0..20 {
        run_to_breath_start(&mut sim);
        breaths += 1;
        let error = ku_error_pct(&sim, 2000);
        trace.push(format!("{error:.0}"));
        if converged.is_none() && error.abs() < 5.0 {
            converged = Some(breaths);
        }
    }
    println!(
        "途中のずれ k 20 L/min: 呼吸ごとの見積もりの違い(%){trace:?}・5 % に入った呼吸 {converged:?}"
    );
    assert!(converged.is_some_and(|n| n <= 3), "{converged:?}");
    // 直すと、また追いつく
    sim.apply_json(r#"{ "type": "fix", "site": "mask" }"#)
        .expect("直せない");
    step_ms(&mut sim, 15_000);
    let mut trace = Vec::new();
    let mut converged = None;
    for n in 1..=10 {
        run_to_breath_start(&mut sim);
        let (ku, _) = sim.debug_nppv_estimate().expect("NPPV");
        trace.push(ku);
        if converged.is_none() && ku < 10_000 {
            converged = Some(n);
        }
    }
    println!("直した後: 呼吸ごとの見積もり(µL/s/√cmH2O){trace:?}");
    assert!(converged.is_some());
}

/// 見積もった患者の流量でトリガーし、PSV の ① で終わる。リークが急に増えると、追いつくまでの間に
/// オートトリガーか、終了の遅れ(最大吸気時間)が出る
#[test]
fn trigger_and_cycle_work_with_leak() {
    // ふつう: リーク 40 L/min ほどでも、努力ごとに 1 回トリガーし、流量で終わる
    let mut sim = common::sim(&with_leak(nppv(json!({ "nppv_type": "S" })), 1200));
    step_ms(&mut sim, 5000);
    let events = step_ms(&mut sim, 30_000);
    let starts = breath_starts(&events);
    let finished = ends(&events);
    let by_flow = finished
        .iter()
        .filter(|(_, c, _)| *c == CycledBy::Flow)
        .count();
    let sync = sim.metrics().sync;
    println!(
        "リーク k 12: 30 秒に {} 呼吸(努力 16 /分 = 8 回)・流量で終わった {by_flow}・非同調 {:?}",
        starts.len(),
        sync
    );
    assert_eq!(starts.len(), 8);
    assert!(
        starts
            .iter()
            .all(|s| s.1 == BreathKind::Spontaneous && s.2 == Trigger::Flow)
    );
    assert_eq!(by_flow, finished.len());
    assert_eq!(sync.auto_triggers + sync.ineffective_efforts, 0);

    // 急に大きくずれる(k 40 L/min): 追いつくまでの数呼吸に、非同調が出る
    let mut sim = common::sim(&with_displacement(
        nppv(json!({ "nppv_type": "S" })),
        5000,
        4000,
    ));
    step_ms(&mut sim, 4000);
    let before = sim.metrics().sync;
    let events = step_ms(&mut sim, 20_000);
    let after = sim.metrics().sync;
    let max_time = ends(&events)
        .iter()
        .filter(|(_, c, _)| *c == CycledBy::MaxTime)
        .count();
    println!(
        "急なずれ k 40: 20 秒に {} 呼吸・最大吸気時間で終わった {max_time}・オートトリガー {}・終了の遅れ {}・無効な努力 {}",
        breath_starts(&events).len(),
        after.auto_triggers - before.auto_triggers,
        after.late_cycles - before.late_cycles,
        after.ineffective_efforts - before.ineffective_efforts
    );
    let asynchrony = (after.auto_triggers - before.auto_triggers)
        + (after.late_cycles - before.late_cycles)
        + max_time as u32;
    assert!(asynchrony > 0);
}

/// S/T: 努力が無ければ、間隔(60 ÷ 回数)で機械の呼吸が来て、吸気時間で終わる。S は無呼吸でバックアップ換気。
/// CPAP は無呼吸のアラームだけ
#[test]
fn st_backup_s_apnea_and_cpap_alarm_only() {
    let mut scenario = nppv(json!({ "nppv_rate_bpm": 15, "nppv_ti_ms": 1000 }));
    set(&mut scenario, "/drive/sigma_pct", 0);
    let mut sim = common::sim(&scenario);
    let events = step_ms(&mut sim, 30_000);
    let starts = breath_starts(&events);
    let gaps: Vec<u64> = starts.windows(2).map(|w| w[1].0 - w[0].0).collect();
    let finished = ends(&events);
    println!(
        "S/T 15 /分・努力なし: 間隔 {gaps:?}・吸気 {:?}",
        finished
            .iter()
            .map(|(_, c, m)| (m.insp_ms, *c))
            .collect::<Vec<_>>()
    );
    assert!(
        starts
            .iter()
            .all(|s| (s.1, s.2) == (BreathKind::Mandatory, Trigger::Time))
    );
    assert!(gaps.iter().all(|&gap| gap == 4000));
    assert!(
        finished
            .iter()
            .all(|(_, c, m)| *c == CycledBy::Time && m.insp_ms == 1000)
    );

    // S: 無呼吸時間(20 秒)でバックアップ換気
    let mut scenario = nppv(json!({ "nppv_type": "S" }));
    set(&mut scenario, "/drive/sigma_pct", 0);
    let mut sim = common::sim(&scenario);
    let events = step_ms(&mut sim, 40_000);
    let backup = events
        .iter()
        .any(|e| matches!(e, Event::BackupStarted { .. }));
    let kinds: Vec<BreathKind> = breath_starts(&events).iter().map(|s| s.1).collect();
    println!("S・努力なし: バックアップ換気 {backup}・呼吸 {kinds:?}");
    assert!(sim.view().backup || backup);
    assert!(kinds.contains(&BreathKind::Backup));

    // CPAP: アラームだけ(呼吸は来ない)
    let mut scenario = nppv(json!({ "nppv_type": "CPAP", "epap_ccm": 800 }));
    set(&mut scenario, "/drive/sigma_pct", 0);
    let mut sim = common::sim(&scenario);
    let events = step_ms(&mut sim, 40_000);
    println!(
        "CPAP・努力なし: 呼吸 {}・鳴っているアラーム {:?}",
        breath_starts(&events).len(),
        sim.view().alarms
    );
    assert!(breath_starts(&events).is_empty());
    assert!(!sim.view().backup);
    assert!(
        sim.view()
            .alarms
            .contains(&sim_ventilator::machine::alarm::AlarmKind::Apnea)
    );
}

/// CPAP: 患者が吸っても吐いても、マスクの圧は EPAP(CPAP)の ± 1 cmH2O に保たれる
#[test]
fn cpap_keeps_epap() {
    let mut sim = common::sim(&with_leak(
        nppv(json!({ "nppv_type": "CPAP", "epap_ccm": 800 })),
        800,
    ));
    step_ms(&mut sim, 10_000);
    let ticks = record(&mut sim, 20_000);
    let worst = ticks
        .iter()
        .map(|t| (t.sensed.py_ccm - 800).abs())
        .max()
        .unwrap_or(0);
    let breaths = ticks
        .iter()
        .flat_map(|t| t.events.iter())
        .filter(|e| matches!(e, Event::BreathStart { .. }))
        .count();
    let last = sim.view().last_breath.expect("呼吸");
    println!(
        "CPAP 8: 20 秒に {breaths} 呼吸・圧のずれ 最大 {:.2} cmH2O・1 回換気量 {} mL",
        f64::from(worst) / 100.0,
        last.vte_ml
    );
    assert!(breaths >= 4);
    assert!(worst <= 100);
}

/// COPD の型(呼気の流量の頭打ち + 吸気努力): IPAP を上げると PaCO2 が下がる
#[test]
fn copd_higher_ipap_lowers_paco2() {
    let mut steady = Vec::new();
    for ipap in [1000, 1400, 1800] {
        let mut scenario = nppv(json!({ "ipap_ccm": ipap, "epap_ccm": 500, "nppv_type": "S" }));
        set(&mut scenario, "/airway/rin_cres", 800);
        set(&mut scenario, "/airway/rex_cres", 1200);
        set(
            &mut scenario,
            "/airway/flow_limit",
            json!({ "q0_mlps": 40, "g_mlps_per_l": 100 }),
        );
        set(
            &mut scenario,
            "/effort",
            json!({ "f0_bpm": 22, "ti_ms": 900, "pmus1_ccm": 500, "variability_pct": 0 }),
        );
        set(&mut scenario, "/gas", json!({ "vco2_mlpm": 220 }));
        let mut sim = common::sim(&scenario);
        step_ms(&mut sim, 120_000);
        let gas = sim.metrics().gas.expect("ガス");
        let last = sim.view().last_breath.expect("呼吸");
        let paco2 = gas.steady_paco2_dmmhg.expect("落ち着いた PaCO2");
        println!(
            "COPD IPAP {}: 1 回換気量(見積もり){} mL・肺胞換気量 {} mL/min・落ち着いた PaCO2 {:.1} mmHg・PEEP {:.1}",
            ipap / 100,
            last.vte_ml,
            gas.alveolar_ventilation_mlpm,
            f64::from(paco2) / 10.0,
            f64::from(last.peep_ccm) / 100.0
        );
        steady.push(paco2);
    }
    assert!(steady[0] > steady[1] && steady[1] > steady[2], "{steady:?}");
}

/// マスクのずれ: リークが増え、非同調が出る。点検で「ずれている」と分かり、直すと戻る
#[test]
fn mask_displacement_and_fix() {
    let mut sim = common::sim(&with_displacement(
        nppv(json!({ "nppv_type": "S" })),
        30_000,
        3500,
    ));
    step_ms(&mut sim, 29_000);
    let leak_before = sim.metrics().nppv_patient_leak_mlpm.expect("患者リーク");
    let sync_before = sim.metrics().sync;
    step_ms(&mut sim, 31_000);
    let leak_during = sim.metrics().nppv_patient_leak_mlpm.expect("患者リーク");
    let sync_during = sim.metrics().sync;
    sim.apply_json(r#"{ "type": "inspect", "site": "mask" }"#)
        .expect("点検できない");
    let events = step_ms(&mut sim, 10_000);
    let inspected = events.iter().find_map(|e| match e {
        Event::BedsideResult {
            result: sim_ventilator::bedside::BedsideResult::Inspect { status, .. },
            ..
        } => Some(*status),
        _ => None,
    });
    sim.apply_json(r#"{ "type": "fix", "site": "mask" }"#)
        .expect("直せない");
    step_ms(&mut sim, 20_000);
    let sync_fixed = sim.metrics().sync;
    step_ms(&mut sim, 60_000);
    let leak_after = sim.metrics().nppv_patient_leak_mlpm.expect("患者リーク");
    let sync_after = sim.metrics().sync;
    let count = |s: &sim_ventilator::engine::SyncMetrics| {
        s.auto_triggers + s.late_cycles + s.ineffective_efforts + s.double_triggers + s.early_cycles
    };
    println!(
        "マスクのずれ k 35: 患者リーク {:.1} → {:.1} → 直した後 {:.1} L/min・非同調(累計){} → {} → {} → {}・点検 {inspected:?}",
        f64::from(leak_before) / 1000.0,
        f64::from(leak_during) / 1000.0,
        f64::from(leak_after) / 1000.0,
        count(&sync_before),
        count(&sync_during),
        count(&sync_fixed),
        count(&sync_after),
    );
    assert!(leak_during > leak_before + 15_000);
    assert!(leak_after < leak_before + 2000);
    assert!(count(&sync_during) > count(&sync_before));
    assert_eq!(count(&sync_after), count(&sync_fixed));
    assert_eq!(inspected, Some(sim_ventilator::bedside::Status::Displaced));
}

/// NPPV では、ホールドと P0.1・気管吸引・チューブの箇所の点検・ほかのモードへの切り替えはエラー。状態は変わらない
#[test]
fn nppv_rejects_holds_p01_and_tube_operations() {
    let mut sim = common::sim(&nppv(json!({})));
    step_ms(&mut sim, 3000);
    let before = sim.state_hash();
    for command in [
        r#"{ "type": "insp_hold", "pressed": true }"#,
        r#"{ "type": "exp_hold", "pressed": true }"#,
        r#"{ "type": "insp_hold", "pressed": false }"#,
        r#"{ "type": "measure_p01" }"#,
        r#"{ "type": "suction" }"#,
        r#"{ "type": "inspect", "site": "cuff_pilot" }"#,
        r#"{ "type": "fix", "site": "exp_filter" }"#,
        r#"{ "type": "set_settings", "mode": "VCV" }"#,
        r#"{ "type": "set_settings", "ipap_ccm": 500 }"#,
    ] {
        let result = sim.apply_json(command);
        println!("{command}: {result:?}");
        assert!(result.is_err(), "{command}");
        assert_eq!(sim.state_hash(), before, "{command}");
    }
    // 挿管の症例は NPPV にできない・マスクを点検できない
    let mut tube = sim_linked(&fixture("normal"));
    let before = tube.state_hash();
    assert!(
        tube.apply_json(r#"{ "type": "set_settings", "mode": "NPPV" }"#)
            .is_err()
    );
    assert!(
        tube.apply_json(r#"{ "type": "inspect", "site": "mask" }"#)
            .is_err()
    );
    assert_eq!(tube.state_hash(), before);
}

/// 症例の検査: マスクとチューブはどちらか 1 つ・NPPV はマスクだけ・マスクにチューブの出来事は書けない
#[test]
fn nppv_scenario_checks() {
    let broken = |scenario: Value, why: &str| {
        let result = Sim::new(&scenario.to_string(), 1);
        assert!(result.is_err(), "{why}");
    };
    let mut both = nppv(json!({}));
    set(
        &mut both,
        "/tube",
        json!({ "id_dmm": 80, "humidifier": { "type": "heated" } }),
    );
    broken(both, "チューブとマスクの両方");
    let mut vcv_mask = fixture("nppv");
    set(&mut vcv_mask, "/machine/settings", json!({ "mode": "VCV" }));
    broken(vcv_mask, "マスクで VCV");
    let mut nppv_tube = fixture("normal");
    set(
        &mut nppv_tube,
        "/machine/settings",
        json!({ "mode": "NPPV" }),
    );
    broken(nppv_tube, "チューブで NPPV");
    let mut cuff = nppv(json!({}));
    set(
        &mut cuff,
        "/events",
        json!([{ "id": "a", "trigger": { "type": "initial" }, "change": { "type": "cuff_leak", "k_clpm": 100 } }]),
    );
    broken(cuff, "マスクにカフ漏れ");
    let mut mask_on_tube = fixture("normal");
    set(
        &mut mask_on_tube,
        "/events",
        json!([{ "id": "a", "trigger": { "type": "initial" }, "change": { "type": "mask_leak", "k_clpm": 100 } }]),
    );
    broken(mask_on_tube, "チューブにマスクのずれ");
    broken(nppv(json!({ "ipap_ccm": 500 })), "IPAP < EPAP + 2");
    broken(nppv(json!({ "epap_ccm": 300 })), "EPAP 4 未満");
    broken(nppv(json!({ "nppv_rise_ms": 525 })), "立ち上がりの刻み");
    // CPAP は IPAP を見ない
    Sim::new(
        &nppv(json!({ "nppv_type": "CPAP", "ipap_ccm": 500 })).to_string(),
        1,
    )
    .expect("CPAP は IPAP を見ない");
}

/// 記録・レントゲン: 設定欄は IPAP・EPAP(S/T は回数も)、レントゲンの写しは NPPV の印
#[test]
fn records_show_nppv() {
    let mut sim = common::sim(&nppv(json!({})));
    sim.apply_json(r#"{ "type": "draw_abg" }"#)
        .expect("採血できない");
    sim.apply_json(r#"{ "type": "xray" }"#).expect("撮れない");
    step_ms(&mut sim, 1_000_000);
    let view = sim.view();
    let settings = view.blood_gases.last().expect("記録").settings;
    println!(
        "記録の設定欄 {settings:?}・レントゲンの NPPV {}",
        sim.debug_chest().nppv
    );
    assert_eq!(settings.ipap_ccm, Some(1000));
    assert_eq!(settings.epap_ccm, Some(400));
    assert_eq!(settings.peep_ccm, None);
    assert_eq!(settings.rate_bpm, Some(12));
    assert!(sim.debug_chest().nppv);
}

/// 決定性: 刻みの単位を変えても、ハッシュ・出来事・指標が同じ。`replay()` を `run_replay` に通すと一致する
#[test]
fn nppv_is_deterministic_and_replays() {
    let scenario = with_displacement(with_leak(nppv(json!({})), 600), 20_000, 2500);
    let text = scenario.to_string();
    let mut runs = Vec::new();
    for chunk in [1_u32, 7, 4096, 1_000_000] {
        let mut sim = Sim::new(&text, 20261213).expect("症例が読めない");
        let mut events = Vec::new();
        let mut hashes = Vec::new();
        let mut advance = |sim: &mut Sim, ticks: u32| {
            let mut left = ticks;
            while left > 0 {
                let n = left.min(chunk);
                events.extend(sim.step(n).expect("数値の異常"));
                sim.take_samples();
                left -= n;
            }
            hashes.push(sim.state_hash());
        };
        advance(&mut sim, 13_001);
        set_settings(&mut sim, json!({ "ipap_ccm": 1200, "nppv_rise_ms": 100 }));
        advance(&mut sim, 20_000);
        sim.apply_json(r#"{ "type": "fix", "site": "mask" }"#)
            .expect("直せない");
        advance(&mut sim, 27_000);
        finish(&mut sim);
        runs.push((hashes, format!("{events:?}"), sim.metrics(), sim));
    }
    for run in &runs[1..] {
        assert_eq!(run.0, runs[0].0);
        assert_eq!(run.1, runs[0].1);
        assert_eq!(run.2, runs[0].2);
    }
    let sim = &runs[0].3;
    let outcome = sim_ventilator::run_replay(&text, &sim.replay()).expect("リプレイを流せない");
    assert!(outcome.checkpoints_match);
    assert_eq!(outcome.state_hash, sim.state_hash());
    assert_eq!(outcome.metrics, sim.metrics());
    println!(
        "NPPV の決定性: 最後のハッシュ {}・患者リーク {:?}",
        sim.state_hash(),
        sim.metrics().nppv_patient_leak_mlpm
    );
}
