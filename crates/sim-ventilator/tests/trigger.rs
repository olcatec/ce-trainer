//! トリガーと、呼気相の吸気弁(基礎流・PEEP を保つ分)の検証(docs/models/ventilator.md「トリガー」「弁と制御」)。
//! 実測値は `--nocapture` で表示する。

mod common;

use common::*;
use serde_json::{Value, json};
use sim_ventilator::Sim;
use sim_ventilator::machine::{BreathKind, Trigger};

fn psv(pmus1_ccm: u32, settings: Value) -> Value {
    let mut scenario = effort_steady();
    set(&mut scenario, "/effort/pmus1_ccm", pmus1_ccm);
    // 回数 8 /分(周期 7.5 秒): 次の努力までに吐ききる(内因性 PEEP の無い所で、遅れを測る)
    set(&mut scenario, "/effort/f0_bpm", 8);
    let mut merged = json!({ "mode": "PSV", "ps_ccm": 800 });
    for (key, value) in settings.as_object().expect("オブジェクト") {
        merged[key] = value.clone();
    }
    set(&mut scenario, "/machine/settings", merged);
    scenario
}

/// 流量トリガー 2・5・10・15 L/min: 強さ 10 cmH2O の努力(気道抵抗 10・内因性 PEEP なし)でトリガーできる。
/// 感度を鈍くするほど遅れる。判定は、吸気の始まりの 30 ms 前。
/// 努力の始まりから圧が上がり始める(吸気が始まる)までの遅れは、判定までの時間 + 30 ms
#[test]
fn flow_trigger_sensitivity_and_delay() {
    let mut delays = Vec::new();
    for (flow_trigger_mlpm, expected_ms) in
        [(2000, 12_i64), (5000, 32), (10_000, 64), (15_000, 113)]
    {
        let scenario = psv(1000, json!({ "flow_trigger_mlpm": flow_trigger_mlpm }));
        let mut sim = sim(&scenario);
        // 落ち着いた呼吸で測る
        for _ in 0..3 {
            run_to_effort_start(&mut sim);
        }
        let effort_tick = run_to_effort_start(&mut sim);
        let ticks = record(&mut sim, 400);
        let (start_tick, kind, trigger) = ticks
            .iter()
            .find_map(|tick| breath_starts(&tick.events).first().copied())
            .expect("トリガーできない");
        let delay_ms = (start_tick - effort_tick) as i64;
        let decided_ms = delay_ms - 30;
        // 圧が上がり始める刻み: 吸気が始まるまで下がり続けた圧が、最低から 0.1 cmH2O 上がった所
        let lowest = ticks.iter().map(|t| t.sensed.py_ccm).min().unwrap_or(0);
        let lowest_at = ticks
            .iter()
            .position(|t| t.sensed.py_ccm == lowest)
            .unwrap_or(0);
        let rise_ms = ticks[lowest_at..]
            .iter()
            .position(|t| t.sensed.py_ccm >= lowest + 10)
            .map(|offset| lowest_at + offset + 1)
            .expect("圧が上がらない");
        println!(
            "流量トリガー {} L/min・努力 10 cmH2O: 判定まで {decided_ms} ms(見込み {expected_ms})・吸気の始まりまで {delay_ms} ms・圧が上がり始めるまで {rise_ms} ms(圧の最低 {lowest})",
            flow_trigger_mlpm / 1000
        );
        assert_eq!((kind, trigger), (BreathKind::Spontaneous, Trigger::Flow));
        assert!((decided_ms - expected_ms).abs() <= 15, "{decided_ms} ms");
        // 論文の機種ごとの平均 42〜88 ms を含む幅(40〜120 ms)に入るのは、2〜10 L/min
        if flow_trigger_mlpm <= 10_000 {
            assert!((40..=120).contains(&rise_ms), "{rise_ms} ms");
        }
        delays.push(decided_ms);
    }
    assert!(
        delays.windows(2).all(|pair| pair[0] < pair[1]),
        "{delays:?}"
    );
}

/// 補助換気(PCV・回数 6)で、呼気が十分に進んだ所(吸気の始まりから 4 秒以上・次の強制換気まで 2 秒以上)で始まる努力まで進める。
/// PSV だと、トリガーできない組は無呼吸のバックアップ換気に入ってしまうので、時間でも始まるモードで確かめる
fn run_to_quiet_effort(sim: &mut Sim) -> u64 {
    let mut last_start = None;
    for _ in 0..40 {
        let effort_tick = run_to_effort_start(sim);
        if let Some(start) = last_start
            && (4000..=8000).contains(&(effort_tick - start))
        {
            return effort_tick;
        }
        // 次の努力までの間の、最後の吸気の始まりを覚える
        let mut probe = sim.clone();
        let next_effort = run_to_effort_start(&mut probe);
        let ticks = record(sim, (next_effort - effort_tick - 1) as usize);
        for tick in &ticks {
            if let Some(&(at, _, _)) = breath_starts(&tick.events).last() {
                last_start = Some(at);
            }
        }
    }
    panic!("呼気の進んだ所で始まる努力が無い");
}

fn assist(pmus1_ccm: u32, settings: Value) -> Value {
    let mut scenario = effort_steady();
    set(&mut scenario, "/effort/pmus1_ccm", pmus1_ccm);
    set(&mut scenario, "/effort/f0_bpm", 8);
    let mut merged = json!({ "mode": "PCV", "pinsp_ccm": 1000, "rate_bpm": 6, "ti_ms": 1000 });
    for (key, value) in settings.as_object().expect("オブジェクト") {
        merged[key] = value.clone();
    }
    set(&mut scenario, "/machine/settings", merged);
    scenario
}

/// 弱い努力(3 cmH2O)は、流量トリガー 10・15 L/min に届かない(無効な吸気努力)。2・5 L/min なら届く
#[test]
fn weak_effort_cannot_reach_dull_flow_trigger() {
    for (flow_trigger_mlpm, triggers) in
        [(2000, true), (5000, true), (10_000, false), (15_000, false)]
    {
        let scenario = assist(300, json!({ "flow_trigger_mlpm": flow_trigger_mlpm }));
        let mut sim = sim(&scenario);
        let effort_tick = run_to_quiet_effort(&mut sim);
        let ticks = record(&mut sim, 1500);
        let started = ticks
            .iter()
            .find_map(|tick| breath_starts(&tick.events).first().copied());
        let most = ticks[..1000]
            .iter()
            .map(|t| t.sensed.q_in_mlpm - t.sensed.q_ex_mlpm)
            .max()
            .unwrap_or(0);
        println!(
            "努力 3 cmH2O・流量トリガー {} L/min: 吸気の始まり {:?}・「吸気弁 − 呼気弁」の最大 {most} mL/min",
            flow_trigger_mlpm / 1000,
            started.map(|(at, kind, trigger)| (at - effort_tick, kind, trigger))
        );
        match started {
            Some((_, kind, trigger)) => {
                assert!(triggers);
                assert_eq!((kind, trigger), (BreathKind::Assisted, Trigger::Flow));
            }
            None => {
                assert!(!triggers);
                assert!(most < flow_trigger_mlpm);
            }
        }
        // 5 分: 届かない設定では、補助換気が 1 回も無く、努力は無効な吸気努力に数えられる
        // (強制換気の吸気が、努力の収縮の間に始まった分は除かれる)
        let events = sim.step(300_000).expect("数値の異常");
        let assisted = breath_starts(&events)
            .iter()
            .filter(|(_, kind, _)| *kind == BreathKind::Assisted)
            .count();
        let sync = sim.metrics().sync;
        println!(
            "  5 分: 補助換気 {assisted}・無効な吸気努力 {}・機械の呼吸 {}・オートトリガー {}",
            sync.ineffective_efforts, sync.machine_breaths, sync.auto_triggers
        );
        assert_eq!(sync.auto_triggers, 0);
        if triggers {
            assert!(assisted >= 30);
        } else {
            assert_eq!(assisted, 0);
            assert!(sync.ineffective_efforts >= 30, "{sync:?}");
        }
    }
}

/// 圧トリガー: 基礎流は 1 L/min だけ(PEEP を保つ分は無い)。患者が吸うと圧が下がり、「PEEP − 設定」以下でトリガー。
/// 2 cmH2O は、10 cmH2O の努力でも 3 cmH2O の努力でも届く。5 cmH2O は、3 cmH2O の努力では届かない
#[test]
fn pressure_trigger() {
    for (pmus1_ccm, pressure_trigger_ccm, triggers) in [
        (1000, 200, true),
        (300, 200, true),
        (1000, 500, true),
        (300, 500, false),
    ] {
        let scenario = assist(
            pmus1_ccm,
            json!({ "trigger_type": "pressure", "pressure_trigger_ccm": pressure_trigger_ccm }),
        );
        let mut sim = sim(&scenario);
        let effort_tick = run_to_quiet_effort(&mut sim);
        // 呼気の終わり(努力の直前)の基礎流と圧
        let rest = sim.debug_sensed();
        let ticks = record(&mut sim, 1500);
        let started = ticks.iter().enumerate().find_map(|(ms, tick)| {
            breath_starts(&tick.events)
                .first()
                .map(|&(at, kind, trigger)| (ms, at - effort_tick, kind, trigger))
        });
        let lowest = ticks[..1000]
            .iter()
            .map(|t| t.sensed.py_ccm)
            .min()
            .unwrap_or(0);
        println!(
            "圧トリガー {} cmH2O・努力 {} cmH2O: 吸気の始まりまで {:?} ms・圧の最低 {lowest}・呼気の終わりの基礎流 {} mL/min・圧 {}",
            pressure_trigger_ccm / 100,
            pmus1_ccm / 100,
            started.map(|(_, delay, _, _)| delay),
            rest.q_in_mlpm,
            rest.py_ccm
        );
        assert_eq!(rest.q_in_mlpm, 1000);
        // 基礎流 1 L/min が呼気弁を通る分(0.03 cmH2O)と、まだ少し吐いている分だけ、PEEP より高い
        assert!((502..=510).contains(&rest.py_ccm));
        assert_eq!(started.is_some(), triggers);
        if let Some((ms, _, kind, trigger)) = started {
            assert_eq!((kind, trigger), (BreathKind::Assisted, Trigger::Pressure));
            // 判定(吸気の始まりの 30 ms 前)の前の刻みの圧が、PEEP − 設定以下
            assert!(ticks[ms - 30].sensed.py_ccm <= 500 - pressure_trigger_ccm);
            assert!(ticks[ms - 31].sensed.py_ccm > 500 - pressure_trigger_ccm);
        } else {
            assert!(lowest > 500 - pressure_trigger_ccm);
        }
    }
}

/// 内因性 PEEP があると、患者はその分の圧を作ってからでないとトリガーに届かない(式から出る)。
/// 気道抵抗 30・コンプライアンス 50(時定数 1.8 秒)で、回数を上げて吐ききれなくする。
/// 遅れたトリガーは、オートトリガーに数えない
#[test]
fn intrinsic_peep_delays_the_trigger() {
    let mut results = Vec::new();
    for f0_bpm in [6, 15, 20] {
        let mut scenario = linear_with_effort(50.0, 30.0, f0_bpm, 1000, 1000);
        set(
            &mut scenario,
            "/machine/settings",
            json!({ "mode": "PSV", "ps_ccm": 800 }),
        );
        let mut sim = sim(&scenario);
        for _ in 0..3 {
            run_to_effort_start(&mut sim);
        }
        let effort_tick = run_to_effort_start(&mut sim);
        // 努力の始まりの肺胞内圧 − 呼気の終わりの回路の圧 = 内因性 PEEP
        let lung = &sim.debug_plant().lung;
        let palv = lung.mean_palv_cmh2o(&[sim.debug_state().lung_volume_l()], 0.0);
        let auto_peep = palv - 5.0 - base_flow_cmh2o(2.0);
        let ticks = record(&mut sim, 1500);
        let delay_ms = ticks
            .iter()
            .find_map(|tick| {
                breath_starts(&tick.events)
                    .first()
                    .map(|&(at, _, _)| at - effort_tick)
            })
            .expect("トリガーできない");
        // その圧を作るまでの時間(式): Pmus(t) = 内因性 PEEP
        let norm = 1.0 - (-5.0_f64).exp();
        let needed_ms = -200.0 * (1.0 - auto_peep.max(0.0) * norm / 10.0).ln();
        println!(
            "内因性 PEEP と トリガー 回数 {f0_bpm}: 内因性 PEEP {auto_peep:.2} cmH2O・吸気の始まりまで {delay_ms} ms(その圧を作るまで {needed_ms:.0} ms)"
        );
        sim.step(60_000).expect("数値の異常");
        let sync = sim.metrics().sync;
        assert_eq!(
            (sync.auto_triggers, sync.ineffective_efforts),
            (0, 0),
            "{sync:?}"
        );
        results.push((auto_peep, delay_ms, needed_ms));
    }
    // 吐ききれば内因性 PEEP は無く、遅れは 50 ms 前後。内因性 PEEP が大きいほど遅れる
    assert!(results[0].0.abs() < 0.1 && results[0].1 < 60);
    assert!(results[1].0 > 0.5 && results[2].0 > results[1].0 + 0.5);
    assert!(results[1].1 > results[0].1 && results[2].1 > results[1].1);
    // 遅れの増えは、その圧を作るまでの時間の増えと合う(± 15 ms)
    for result in &results[1..] {
        let extra_ms = (result.1 - results[0].1) as f64;
        assert!((extra_ms - result.2).abs() < 15.0, "{result:?}");
    }
}

/// 呼気の途中で PEEP を上げたときの動き(仕様書は決めていない。いまの式から出る動きを確かめておく)。
/// 流量トリガー: PEEP を保つ分(1.0 L/s/cmH2O × 不足の圧)が流れ、「吸気弁 − 呼気弁」が設定を越えて、すぐトリガーされる。
/// 圧トリガー: 圧が「新しい PEEP − 設定」以下なので、すぐトリガーされる(上げ幅が設定以上のとき)。
/// 努力の無い患者なので、どちらもオートトリガーに数えられる
#[test]
fn raising_peep_mid_expiration_triggers_a_breath() {
    for (trigger_type, raise_ccm, expected) in [
        ("flow", 300, Some(Trigger::Flow)),
        ("flow", 100, Some(Trigger::Flow)),
        ("pressure", 300, Some(Trigger::Pressure)),
        // 基礎流 1 L/min が呼気弁を通る分(0.03 cmH2O)だけ圧が高いので、上げ幅が設定とちょうど同じなら届かない
        ("pressure", 200, None),
        ("pressure", 100, None),
    ] {
        let mut scenario = fixture("normal");
        set(
            &mut scenario,
            "/machine/settings",
            json!({ "mode": "PCV", "pinsp_ccm": 1000, "rate_bpm": 10, "trigger_type": trigger_type }),
        );
        let mut sim = sim(&scenario);
        run_to_breath_start(&mut sim);
        // 吸気 1 秒の後、呼気の 2 秒目
        sim.step(3000).expect("数値の異常");
        let change_tick = sim.tick();
        set_settings(&mut sim, json!({ "peep_ccm": 500 + raise_ccm }));
        let ticks = record(&mut sim, 3500);
        let started = ticks
            .iter()
            .find_map(|tick| breath_starts(&tick.events).first().copied());
        let most = ticks[..200]
            .iter()
            .map(|t| t.sensed.q_in_mlpm)
            .max()
            .unwrap_or(0);
        // 圧トリガーで届かないとき: PEEP を保つ分が無いので、基礎流 1 L/min だけで、ゆっくり上がる
        let after_2s = ticks[2000].sensed.py_ccm;
        let sync = sim.metrics().sync;
        println!(
            "呼気の途中で PEEP を {} cmH2O 上げる({trigger_type}): 次の吸気 {:?}(変えてから {:?} ms)・吸気弁の最大 {most} mL/min・オートトリガー {}",
            raise_ccm / 100,
            started.map(|(_, kind, trigger)| (kind, trigger)),
            started.map(|(at, _, _)| at - change_tick),
            sync.auto_triggers
        );
        println!(
            "  変えてから 2 秒後の圧 {after_2s}(新しい PEEP {})",
            500 + raise_ccm
        );
        match expected {
            Some(trigger) => {
                let (at, kind, got) = started.expect("吸気が始まらない");
                assert_eq!((kind, got), (BreathKind::Assisted, trigger));
                // 判定は 1〜数刻みのうち。吸気はその 30 ms 後
                assert!(at - change_tick <= 40, "{}", at - change_tick);
                assert_eq!(sync.auto_triggers, 1);
            }
            None => {
                // 時間で始まる次の強制換気まで待つ(周期 6 秒)
                let (at, kind, got) = started.expect("吸気が始まらない");
                assert_eq!((kind, got), (BreathKind::Mandatory, Trigger::Time));
                assert_eq!(at - change_tick, 3000);
                assert!(after_2s < 500 + raise_ccm);
                assert_eq!(sync.auto_triggers, 0);
            }
        }
    }
}

/// PEEP を保つ分の制御(呼気相の吸気弁)が振動しないこと: 努力の始まりから、吸気が始まる(トリガーできなければ収縮が終わる)まで、
/// Y ピースの圧と吸気弁の流量の向きの変わりを数える。
/// 回路のコンプライアンス 0.5〜2.9・気道抵抗 3〜30・努力 3〜20 cmH2O・立ち上がりの時定数 0.2 秒。
///
/// - トリガーできた組(窓は 50〜160 ms): 圧は下がり続け、流量は増え続ける(向きの変わり 0)。
/// - トリガーできない組(窓は収縮の 1 秒): 努力の流量の山が 1 つあるので、向きの変わりは 1 まで。
///
/// 振れの閾値は、圧 0.05 cmH2O・流量 1 L/min。圧 0.03 cmH2O で数えると、呼気弁が閉じた直後(圧が PEEP を下回った所)の
/// 行き過ぎ(0.04 cmH2O・1 往復で収まる)が 2 回と数えられる組がある。その数も表示する。
/// 流量 1 L/min より小さい振れは、指令が整数の圧(0.01 cmH2O = 0.6 L/min)から作られることによる段。
#[test]
fn peep_hold_does_not_oscillate() {
    let mut worst_fine = 0;
    for cc_ulpc in [500, 1500, 2900] {
        for resistance in [3.0, 10.0, 30.0] {
            for pmus1_ccm in [300, 1000, 2000] {
                let mut scenario = linear_with_effort(50.0, resistance, 8, 1000, pmus1_ccm);
                set(&mut scenario, "/circuit/cc_ulpc", cc_ulpc);
                set(&mut scenario, "/effort/tau_c_ms", 200);
                set(
                    &mut scenario,
                    "/machine/settings",
                    json!({ "mode": "PSV", "ps_ccm": 500, "flow_trigger_mlpm": 15_000 }),
                );
                let mut sim = sim(&scenario);
                run_to_effort_start(&mut sim);
                run_to_effort_start(&mut sim);
                let ticks = record(&mut sim, 1000);
                let triggered = ticks
                    .iter()
                    .position(|tick| !breath_starts(&tick.events).is_empty());
                let end = triggered.unwrap_or(ticks.len());
                let py: Vec<i32> = ticks[..end].iter().map(|t| t.sensed.py_ccm).collect();
                let q_in: Vec<i32> = ticks[..end].iter().map(|t| t.sensed.q_in_mlpm).collect();
                let py_min = py.iter().min().copied().unwrap_or(0);
                let q_max = q_in.iter().max().copied().unwrap_or(0);
                let (in_py, in_py_fine, in_flow) =
                    (reversals(&py, 5), reversals(&py, 3), reversals(&q_in, 1000));
                let name = format!("Cc {cc_ulpc} R {resistance} 努力 {}", pmus1_ccm / 100);
                println!(
                    "PEEP を保つ制御 {name}: 窓 {end} ms・圧の最低 {py_min}・吸気弁の最大 {q_max} mL/min・向きの変わり 圧(0.05 cmH2O){in_py}・圧(0.03 cmH2O){in_py_fine}・流量(1 L/min){in_flow}"
                );
                let natural = usize::from(triggered.is_none());
                assert!(in_py <= natural, "{name}: 圧が振動している");
                assert!(in_flow <= natural, "{name}: 流量が振動している");
                worst_fine = worst_fine.max(in_py_fine.saturating_sub(natural));
            }
        }
    }
    println!("圧 0.03 cmH2O で数えたときの、余分な向きの変わりの最大: {worst_fine}");
}
