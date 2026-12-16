//! 機器の外の操作と、隠れた原因の扱い・決定性:
//! - プレイ中の `view` に、出来事の種類・症例の中の名前が出ない。胸部の状態と解説は、終えた後だけ読める
//! - 操作の JSON の形(余分な項目は拒否)・同時に 1 つだけ・始業点検の操作はテスト肺だけ
//! - 出来事と操作を混ぜたリプレイで、刻みの単位を変えてもハッシュ・出来事・指標が一致し、`run_replay` でも同じ

mod common;

use common::*;
use serde_json::{Value, json};
use sim_ventilator::{Command, Event, ReplayCore, Sim, SimError, run_replay};

/// 出来事を全部入りにした症例(2 区画・HME)。時刻のずれ・ほかの出来事を待つ・ピーク圧を待つ・揺れ・患者の変化を混ぜる
fn busy_events() -> Value {
    let mut scenario = fixture("normal-2c");
    set(
        &mut scenario,
        "/tube/humidifier",
        json!({ "type": "hme", "rhme_cres": 200 }),
    );
    set(
        &mut scenario,
        "/effort",
        json!({ "f0_bpm": 14, "ti_ms": 900, "pmus1_ccm": 300 }),
    );
    scenario = with_events(
        scenario,
        json!([
            { "id": "evt-sputum", "trigger": { "type": "time", "at_ms": 8000, "jitter_ms": 3000 },
              "change": { "type": "secretions", "deff_dmm": 60, "resistance_pct": 150 } },
            { "id": "evt-water", "trigger": { "type": "after_event", "event": "evt-sputum", "delay_ms": 5000 },
              "change": { "type": "circuit_water", "amplitude_mlpm": 3500, "freq_dhz": 50 } },
            { "id": "evt-cuff", "trigger": { "type": "peak_at_least", "peak_ccm": 1500 },
              "change": { "type": "cuff_leak", "k_clpm": 200 } },
            { "id": "evt-hme", "trigger": { "type": "after_resolved", "event": "evt-sputum", "delay_ms": 2000 },
              "change": { "type": "hme_clog", "rhme_cres": 1200 } },
            { "id": "evt-spasm", "trigger": { "type": "time", "at_ms": 30000 }, "ramp_ms": 20000,
              "change": { "type": "bronchospasm", "resistance_pct": 200 } },
            { "id": "evt-calm", "trigger": { "type": "time", "at_ms": 20000 }, "ramp_ms": 10000,
              "change": { "type": "patient_change", "sigma_pct": 40, "lung_b_pct": 80 } },
            { "id": "evt-tube", "trigger": { "type": "time", "at_ms": 70000 },
              "change": { "type": "mainstem_intubation" } },
            { "id": "evt-px", "trigger": { "type": "time", "at_ms": 75000 },
              "change": { "type": "tension_pneumothorax", "side": "left", "gpx_ul_per_s_cmh2o": 2000 } }
        ]),
    );
    scenario
}

/// 出来事の種類と、症例の中の名前(画面に出てはいけない文字列)
const HIDDEN: [&str; 19] = [
    "bronchospasm",
    "secretions",
    "mainstem",
    "pneumothorax",
    "cuff_leak",
    "circuit_leak",
    "disconnection",
    "circuit_water",
    "hme_clog",
    "filter_clog",
    "patient_change",
    "evt-sputum",
    "evt-water",
    "evt-cuff",
    "evt-hme",
    "evt-spasm",
    "evt-calm",
    "evt-tube",
    "evt-px",
];

/// 操作を混ぜて流す。`chunk` 刻みずつ進め、出来事を集める
fn play(sim: &mut Sim, chunk: u32, check_view: bool) -> Vec<Event> {
    let mut events = Vec::new();
    let script: [(u64, &str); 12] = [
        (2_000, r#"{"type":"o2_boost","on":true}"#),
        (5_000, r#"{"type":"examine","exam":"auscultation"}"#),
        (26_000, r#"{"type":"suction"}"#),
        (70_000, r#"{"type":"inspect","site":"water_trap"}"#),
        (81_000, r#"{"type":"fix","site":"exp_limb"}"#),
        (92_000, r#"{"type":"examine","exam":"chest_motion"}"#),
        (103_000, r#"{"type":"inspect","site":"cuff_pilot"}"#),
        (124_000, r#"{"type":"fix","site":"cuff_pilot"}"#),
        (145_000, r#"{"type":"report","finding":"bronchospasm"}"#),
        (146_000, r#"{"type":"set_settings","peep_ccm":800}"#),
        (150_000, r#"{"type":"inspect","site":"tube_depth"}"#),
        (170_000, r#"{"type":"fix","site":"tube_depth"}"#),
    ];
    for (tick, json) in script {
        while sim.tick() < tick {
            let step = u32::try_from(tick - sim.tick()).unwrap_or(0).min(chunk);
            events.extend(sim.step(step).expect("数値の異常"));
            sim.take_samples();
            if check_view {
                assert_hidden(sim);
            }
        }
        command(sim, json);
    }
    while sim.tick() < 200_000 {
        let step = u32::try_from(200_000 - sim.tick()).unwrap_or(0).min(chunk);
        events.extend(sim.step(step).expect("数値の異常"));
        sim.take_samples();
    }
    events
}

/// プレイ中の画面・出来事・指標に、隠れた原因が出ない
fn assert_hidden(sim: &Sim) {
    let view = serde_json::to_string(&sim.view()).expect("JSON");
    let metrics = serde_json::to_string(&sim.metrics()).expect("JSON");
    for word in HIDDEN {
        assert!(!view.contains(word), "view に {word}: {view}");
        assert!(!metrics.contains(word), "metrics に {word}");
    }
    assert!(sim.chest_view().is_err());
    assert!(sim.debrief().is_err());
    assert!(sim.metrics().incidents.is_none());
}

/// 隠れた原因は、プレイ中の画面にも出来事にも指標にも出ない。胸部の状態と解説は、終えた後だけ読める
#[test]
fn hidden_causes_stay_hidden_until_finish() {
    let mut sim = sim(&busy_events());
    let events = play(&mut sim, 997, true);
    let text = serde_json::to_string(&events).expect("JSON");
    for word in HIDDEN {
        assert!(!text.contains(word), "出来事に {word}");
    }
    let view = sim.view();
    println!(
        "診察・点検の結果: {}",
        serde_json::to_string(&view.bedside_results).expect("JSON")
    );
    assert_eq!(view.bedside_results.len(), 9);
    sim.apply(Command::Finish {}).expect("終える");
    let debrief = sim.debrief().expect("解説");
    let json = serde_json::to_string(&debrief).expect("JSON");
    println!("解説: {json}");
    assert!(json.contains("secretions") && json.contains("evt-px"));
    let chest = sim.chest_view().expect("胸部の状態");
    assert!(chest.zones[1].pneumothorax_ml > 0);
    let started: Vec<_> = debrief
        .incidents
        .incidents
        .iter()
        .map(|r| (r.id.as_str(), r.started_tick, r.resolved_tick))
        .collect();
    println!("出来事: {started:?}");
    assert!(
        debrief
            .incidents
            .incidents
            .iter()
            .all(|r| r.started_tick.is_some())
    );
    assert!(debrief.incidents.reports[0].correct);
    assert!(sim.metrics().incidents.is_some());
}

/// 出来事と操作を混ぜても、刻みの単位を変えてもハッシュ・出来事・指標が一致し、`replay()` → `run_replay` でも同じ。
/// seed を変えると、時刻のずれと揺れの位相が変わる
#[test]
fn events_and_bedside_are_deterministic() {
    let scenario = busy_events();
    // リプレイは駆動を固定しないので、ガス交換を駆動へつないだまま流す
    let mut a = sim_linked(&scenario);
    let mut b = sim_linked(&scenario);
    let events_a = play(&mut a, 1, false);
    let events_b = play(&mut b, 4096, false);
    assert_eq!(a.state_hash(), b.state_hash());
    assert_eq!(events_a, events_b);
    assert_eq!(a.metrics(), b.metrics());
    a.apply(Command::Finish {}).expect("終える");
    b.apply(Command::Finish {}).expect("終える");
    assert_eq!(a.debrief().expect("解説"), b.debrief().expect("解説"));
    let replay = a.replay();
    let json = serde_json::to_string(&replay).expect("JSON");
    let parsed: ReplayCore = serde_json::from_str(&json).expect("リプレイの JSON");
    let outcome = run_replay(&scenario.to_string(), &parsed).expect("リプレイ");
    assert!(outcome.checkpoints_match);
    assert_eq!(outcome.state_hash, a.state_hash());
    assert_eq!(outcome.metrics, a.metrics());
    println!(
        "出来事と操作のリプレイ: 操作 {} 件・チェックポイント {} 件・ハッシュ {}",
        replay.commands.len(),
        replay.checkpoints.len(),
        a.state_hash()
    );
    // seed が違えば、痰の始まりがずれる
    let other = Sim::new(&scenario.to_string(), 2).expect("症例");
    let mut other = other;
    let events_other = play(&mut other, 4096, false);
    assert_ne!(events_other, events_a);
}

/// 操作の JSON の形: 余分な項目は拒否する(`measure_p01`・`silence_alarm`・`finish` も)。同時に 1 つだけ。報告の側
#[test]
fn command_shapes_and_busy() {
    let mut sim = sim(&busy_events());
    for bad in [
        r#"{"type":"measure_p01","now":true}"#,
        r#"{"type":"silence_alarm","seconds":60}"#,
        r#"{"type":"finish","why":"x"}"#,
        r#"{"type":"suction","ms":1000}"#,
        r#"{"type":"examine","exam":"percussion"}"#,
        r#"{"type":"inspect","site":"ventilator"}"#,
        r#"{"type":"inspect"}"#,
        r#"{"type":"fix","site":"y_piece","how":"tape"}"#,
        r#"{"type":"report","finding":"pneumonia"}"#,
        r#"{"type":"report","finding":"tension_pneumothorax"}"#,
        r#"{"type":"report","finding":"secretions","side":"left"}"#,
        r#"{"type":"o2_boost"}"#,
        r#"{"type":"occlude_y","occluded":true}"#,
    ] {
        assert!(
            matches!(sim.apply_json(bad), Err(SimError::Command(_))),
            "{bad}"
        );
    }
    assert!(sim.replay().commands.is_empty());
    for good in [
        r#"{"type":"measure_p01"}"#,
        r#"{"type":"silence_alarm"}"#,
        r#"{"type":"o2_boost","on":true}"#,
    ] {
        command(&mut sim, good);
    }
    assert_eq!(sim.view().o2_boost_left_ms, Some(120_000));
    command(&mut sim, r#"{"type":"inspect","site":"y_piece"}"#);
    let progress = sim.view().bedside.expect("進んでいる操作");
    assert_eq!(progress.done_tick - progress.started_tick, 10_000);
    assert!(sim.apply_json(r#"{"type":"suction"}"#).is_err());
    sim.step(10_000).expect("数値の異常");
    assert!(sim.view().bedside.is_none());
    command(&mut sim, r#"{"type":"suction"}"#);
    sim.step(60_000).expect("数値の異常");
    assert_eq!(sim.view().o2_boost_left_ms, Some(50_000));
    command(&mut sim, r#"{"type":"o2_boost","on":false}"#);
    assert_eq!(sim.view().o2_boost_left_ms, None);
    command(&mut sim, r#"{"type":"finish"}"#);
    assert!(sim.view().finished);
}

/// 回路外れの出来事: Y ピースの点検で「外れている」、つなぎ直すと戻る
#[test]
fn disconnection_event() {
    let mut scenario = fixture("normal");
    scenario = with_events(
        scenario,
        json!([{ "id": "off", "trigger": { "type": "time", "at_ms": 5000 }, "change": { "type": "disconnection" } }]),
    );
    let mut sim = sim(&scenario);
    let events = sim.step(30_000).expect("数値の異常");
    let started: Vec<_> = alarm_log(&events)
        .into_iter()
        .filter(|(_, _, on)| *on)
        .map(|(_, kind, _)| kind)
        .collect();
    command(&mut sim, r#"{"type":"inspect","site":"y_piece"}"#);
    let mut status = None;
    for event in sim.step(10_000).expect("数値の異常") {
        if let Event::BedsideResult { result, .. } = event {
            status = Some(result);
        }
    }
    command(&mut sim, r#"{"type":"fix","site":"y_piece"}"#);
    sim.step(30_000).expect("数値の異常");
    let peak = sim.view().last_breath.map(|b| b.peak_ccm);
    println!("回路外れ: アラーム {started:?}・点検 {status:?}・つないだ後のピーク圧 {peak:?}");
    assert!(started.contains(&sim_ventilator::machine::alarm::AlarmKind::PawLow));
    assert!(matches!(
        status,
        Some(sim_ventilator::bedside::BedsideResult::Inspect {
            status: sim_ventilator::bedside::Status::Open,
            ..
        })
    ));
    assert!(peak.is_some_and(|p| p > 1000));
}

/// 気道内圧の下限の既定: 準備の最後の呼吸のピーク圧の 70 % を 1 cmH2O に丸め、下は 1(安全対策マニュアルの目安)
#[test]
fn default_low_pressure_limit() {
    let seventy_pct = |peak: i32| ((peak * 7 + 500) / 1000 * 100).max(100);
    // 正常肺・VCV(ピーク圧 約 13): 約 9
    let s = sim(&fixture("normal"));
    let peak = s.view().last_breath.map(|b| b.peak_ccm);
    let low = s.view().alarm_limits.paw_low_ccm;
    println!("正常肺: 準備の最後のピーク圧 {peak:?} → 下限の既定 {low:?}");
    assert_eq!(low, peak.map(seventy_pct));
    assert!(low.is_some_and(|l| l > 500));
    // CPAP(PS 0・PEEP 5): ピーク圧 約 5 → 約 4 cmH2O。PEEP より下だが、ピーク圧より下なので鳴りっぱなしにならない
    let mut cpap = effort_steady();
    set(
        &mut cpap,
        "/machine/settings",
        json!({ "mode": "PSV", "ps_ccm": 0, "peep_ccm": 500 }),
    );
    let mut s = sim(&cpap);
    let peak = s.view().last_breath.map(|b| b.peak_ccm);
    let low = s.view().alarm_limits.paw_low_ccm;
    let events = s.step(30_000).expect("数値の異常");
    println!("CPAP: 準備の最後のピーク圧 {peak:?} → 下限の既定 {low:?}");
    assert_eq!(low, peak.map(seventy_pct));
    assert!(low.is_some_and(|l| l < 500));
    assert!(
        !alarm_log(&events)
            .iter()
            .any(|(_, kind, _)| *kind == sim_ventilator::machine::alarm::AlarmKind::PawLow)
    );
    // 症例に書いた値は、そのまま
    let mut written = fixture("normal");
    set(
        &mut written,
        "/machine/alarm_limits",
        json!({ "paw_low_ccm": 1000 }),
    );
    assert_eq!(sim(&written).view().alarm_limits.paw_low_ccm, Some(1000));
}
