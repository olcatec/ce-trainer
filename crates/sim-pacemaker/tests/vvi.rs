//! docs/models/pacemaker.md の「検証の表」と、閾値テストの通し。

use sim_pacemaker::device::{ProgramChange, TestParams};
use sim_pacemaker::heart::{PaceOutcome, VOrigin};
use sim_pacemaker::scenario::Mode;
use sim_pacemaker::{Chamber, Command, Event, Sim, run_replay};

/// 検証の表の条件。`escape` は補充調律の周期、`r_wave_uv` は R 波の波高。
fn scenario(escape: Option<u32>, r_wave_uv: u32, v_amplitude_cv: u32) -> String {
    let escape = escape.map_or(String::new(), |cycle| {
        format!(r#""escape_cycle_ms": {cycle},"#)
    });
    format!(
        r#"{{
          "id": "pm-999", "version": 1, "sim": "pacemaker",
          "debrief": {{ "diagnosis": "テスト", "explanation": "テスト" }},
          "heart": {{
            "sinus_cycle_ms": 800, "a_erp_ms": 200, "av_block": "complete", "v_erp_ms": 250,
            {escape}
            "overdrive_suppression_ms": 1000, "fusion_window_ms": 40, "pseudofusion_window_ms": 40
          }},
          "leads": {{ "v": {{
            "rheobase_na": 673076, "chronaxie_us": 300, "capture_band_cv": 0,
            "r_wave_uv": {r_wave_uv}, "impedance_ohm": 520
          }} }},
          "device": {{
            "mode": "VVI", "lower_rate_bpm": 60, "v_amplitude_cv": {v_amplitude_cv},
            "v_pulse_width_us": 400, "v_sensitivity_uv": 2000, "vrp_ms": 300, "v_blank_ms": 30
          }},
          "rubric": {{
            "version": 1, "threshold_tolerance_cv": 0, "max_pause_ms": 3000,
            "safety_margin_percent": [200, 300]
          }}
        }}"#
    )
}

fn sim(escape: Option<u32>, r_wave_uv: u32, v_amplitude_cv: u32) -> Sim {
    Sim::new(&scenario(escape, r_wave_uv, v_amplitude_cv), 1).expect("シナリオを読める")
}

fn paces(events: &[Event]) -> Vec<(u64, PaceOutcome)> {
    events
        .iter()
        .filter_map(|event| match event {
            Event::Pace { tick, outcome, .. } => Some((*tick, *outcome)),
            _ => None,
        })
        .collect()
}

fn senses(events: &[Event]) -> Vec<(u64, bool)> {
    events
        .iter()
        .filter_map(|event| match event {
            Event::Sense {
                tick, refractory, ..
            } => Some((*tick, *refractory)),
            _ => None,
        })
        .collect()
}

fn v_beats(events: &[Event]) -> Vec<(u64, VOrigin)> {
    events
        .iter()
        .filter_map(|event| match event {
            Event::Beat {
                tick,
                chamber: Chamber::V,
                origin: Some(origin),
            } => Some((*tick, *origin)),
            _ => None,
        })
        .collect()
}

/// 表 1: VVI 60・自己の拍なし → 1000 ms ごとに VP、すべて捕捉
#[test]
fn table_1_paces_every_second_and_captures() {
    let mut sim = sim(None, 8000, 250);
    let events = sim.step(3500);
    assert_eq!(
        paces(&events),
        vec![
            (1000, PaceOutcome::Capture),
            (2000, PaceOutcome::Capture),
            (3000, PaceOutcome::Capture)
        ]
    );
    assert!(senses(&events).is_empty());
}

/// 表 2: 補充調律があっても、捕捉のたびにリセットされて出ない
#[test]
fn table_2_escape_never_emerges_while_capturing() {
    let mut sim = sim(Some(1500), 8000, 250);
    let events = sim.step(10_001);
    assert!(
        v_beats(&events)
            .iter()
            .all(|&(_, origin)| origin == VOrigin::Paced)
    );
    assert_eq!(paces(&events).len(), 10);
}

/// 表 3: VP の 700 ms 後の自己の拍は VS。次の VP は 1700 ms 後
#[test]
fn table_3_sensed_beat_resets_timer() {
    let mut sim = sim(None, 8000, 250);
    sim.debug_schedule_v_beat(1700);
    let events = sim.step(3000);
    assert_eq!(senses(&events), vec![(1700, false)]);
    assert_eq!(
        paces(&events),
        vec![(1000, PaceOutcome::Capture), (2700, PaceOutcome::Capture)]
    );
}

/// 表 4: VP の 270 ms 後の自己の拍は VR。タイマーはリセットしない
#[test]
fn table_4_beat_in_refractory_period_does_not_reset_timer() {
    let mut sim = sim(None, 8000, 250);
    sim.debug_schedule_v_beat(1270);
    let events = sim.step(2500);
    assert_eq!(senses(&events), vec![(1270, true)]);
    assert_eq!(
        paces(&events),
        vec![(1000, PaceOutcome::Capture), (2000, PaceOutcome::Capture)]
    );
}

/// 表 5: 感知できない自己の拍の 20 ms 後の VP は偽フュージョン
#[test]
fn table_5_undersensed_beat_then_pseudofusion() {
    let mut sim = sim(None, 1500, 250);
    sim.debug_schedule_v_beat(1980);
    let events = sim.step(2500);
    assert!(senses(&events).is_empty());
    assert_eq!(
        paces(&events),
        vec![
            (1000, PaceOutcome::Capture),
            (2000, PaceOutcome::Pseudofusion)
        ]
    );
}

/// 表 6: 感知できない自己の拍の 200 ms 後の VP は捕捉なし(不応期)
#[test]
fn table_6_undersensed_beat_then_functional_noncapture() {
    let mut sim = sim(None, 1500, 250);
    sim.debug_schedule_v_beat(1800);
    let events = sim.step(2500);
    assert!(senses(&events).is_empty());
    assert_eq!(
        paces(&events),
        vec![
            (1000, PaceOutcome::Capture),
            (2000, PaceOutcome::NoCaptureRefractory)
        ]
    );
}

/// 表 7: 捕捉していた後に閾値未満へ下げると、最後の捕捉から 2500 ms 後に補充収縮
#[test]
fn table_7_loss_of_capture_then_escape_after_overdrive_suppression() {
    let mut sim = sim(Some(1500), 8000, 250);
    let mut events = sim.step(2500);
    sim.apply(Command::Program(ProgramChange {
        v_amplitude_cv: Some(50),
        ..ProgramChange::default()
    }))
    .expect("設定を変えられる");
    events.extend(sim.step(4000));
    assert_eq!(
        paces(&events),
        vec![
            (1000, PaceOutcome::Capture),
            (2000, PaceOutcome::Capture),
            (3000, PaceOutcome::NoCaptureSubthreshold),
            (4000, PaceOutcome::NoCaptureSubthreshold),
            (5500, PaceOutcome::NoCaptureSubthreshold)
        ]
    );
    // 最後の捕捉 2000 + 1500 + 1000 = 4500 に補充収縮。感知されてタイマーをリセットする
    assert_eq!(senses(&events), vec![(4500, false), (6000, false)]);
    assert_eq!(
        v_beats(&events)[2..],
        [(4500, VOrigin::Escape), (6000, VOrigin::Escape)]
    );
}

fn start_test() -> Command {
    Command::StartThresholdTest(TestParams {
        chamber: Chamber::V,
        mode: Mode::Vvi,
        rate_bpm: 80,
        av_delay_ms: 180,
        start_amplitude_cv: 150,
        pulse_width_us: 400,
        step_cv: 25,
        beats_per_step: 2,
    })
}

/// 閾値テストを通しで行い、指標を確かめる
fn play_threshold_test(sim: &mut Sim) -> Vec<Event> {
    let mut events = sim.step(2100);
    sim.apply(start_test()).expect("テストを始められる");
    // 80 回/分(750 ms)。150 → 125 → 100 → 75 → 50 と 2 拍ずつ下がる
    events.extend(sim.step(8000));
    sim.apply(Command::StopThresholdTest)
        .expect("テストを止められる");
    events.extend(sim.step(3000));
    sim.apply(Command::ReportThreshold {
        chamber: Chamber::V,
        amplitude_cv: 75,
    })
    .expect("閾値を答えられる");
    sim.apply(Command::Program(ProgramChange {
        v_amplitude_cv: Some(150),
        ..ProgramChange::default()
    }))
    .expect("設定を変えられる");
    events.extend(sim.step(2000));
    events
}

#[test]
fn threshold_test_end_to_end() {
    let mut sim = sim(Some(1500), 8000, 350);
    let events = play_threshold_test(&mut sim);

    let test_paces: Vec<_> = events
        .iter()
        .filter_map(|event| match event {
            Event::Pace {
                tick,
                amplitude_cv,
                outcome,
                ..
            } if (2100..10_100).contains(tick) => Some((*amplitude_cv, outcome.captured())),
            _ => None,
        })
        .collect();
    // 閾値 62: 75 までは捕捉、50 で捕捉を失う
    assert_eq!(
        test_paces[..10],
        [
            (150, true),
            (150, true),
            (125, true),
            (125, true),
            (100, true),
            (100, true),
            (75, true),
            (75, true),
            (50, false),
            (50, false)
        ]
    );

    let metrics = sim.metrics();
    assert!(metrics.a.is_none());
    assert_eq!(metrics.final_mode, Mode::Vvi);
    assert_eq!(metrics.v.tests_run, 1);
    assert_eq!(metrics.v.reported_threshold_cv, Some(75));
    assert_eq!(metrics.v.true_threshold_cv, Some(75));
    assert_eq!(metrics.v.test_pulse_width_us, Some(400));
    assert_eq!(metrics.test_duration_ms, 8000);
    assert!(metrics.v.loss_of_capture_paces >= 2);
    // 捕捉を失ってから補充収縮まで 1500 + 1000 ms
    assert_eq!(metrics.longest_vv_interval_ms, 2500);
    assert_eq!(metrics.v.final_amplitude_cv, 150);
    assert_eq!(metrics.v.final_true_threshold_cv, 62);

    // 止めた後は恒久の設定へ戻り、設定を変えた後はその出力で刺激する
    let view = sim.view();
    assert!(view.test.is_none());
    assert_eq!(view.output.v_amplitude_cv, 150);
    assert_eq!(view.output.rate_bpm, 60);
}

#[test]
fn replay_reproduces_metrics_and_state() {
    let json = scenario(Some(1500), 8000, 350);
    let mut sim = Sim::new(&json, 42).expect("シナリオを読める");
    play_threshold_test(&mut sim);
    let replay = sim.replay();
    assert_eq!(replay.end_tick, 15_100);
    assert_eq!(replay.commands.len(), 4);
    assert_eq!(replay.checkpoints.len(), 1);
    // 基準の値。apps/web の engine.test.ts(WebAssembly)と同じ値でなければならない
    assert_eq!(sim.state_hash(), "dd2259633521606a");
    assert_eq!(replay.checkpoints[0].state_hash, "22e02c0c1204317e");

    // JSON を通しても同じ結果になる
    let text = serde_json::to_string(&replay).expect("JSON にできる");
    let parsed = serde_json::from_str(&text).expect("JSON から戻せる");
    let outcome = run_replay(&json, &parsed).expect("リプレイを流せる");
    assert_eq!(outcome.metrics, sim.metrics());
    assert_eq!(outcome.state_hash, sim.state_hash());
    assert!(outcome.checkpoints_match);
}

#[test]
fn tampered_replay_is_detected() {
    let json = scenario(Some(1500), 8000, 350);
    let mut sim = Sim::new(&json, 42).expect("シナリオを読める");
    play_threshold_test(&mut sim);
    let mut replay = sim.replay();
    // テストを止める時刻を遅らせる(心停止が長くなる)
    replay.commands[1].tick += 6000;
    replay.commands[2].tick += 6000;
    replay.commands[3].tick += 6000;
    replay.end_tick += 6000;
    let outcome = run_replay(&json, &replay).expect("リプレイを流せる");
    assert_ne!(outcome.metrics, sim.metrics());
}

#[test]
fn invalid_commands_are_rejected_and_not_logged() {
    let mut sim = sim(Some(1500), 8000, 350);
    assert!(sim.apply(Command::StopThresholdTest).is_err());
    assert!(
        sim.apply(Command::ReportThreshold {
            chamber: Chamber::V,
            amplitude_cv: 75
        })
        .is_err()
    );
    assert!(
        sim.apply_json(r#"{"type":"start_threshold_test","chamber":"v"}"#)
            .is_err()
    );
    assert!(sim.apply_json(r#"{"type":"unknown"}"#).is_err());
    sim.apply(start_test()).expect("テストを始められる");
    assert!(sim.apply(start_test()).is_err());
    assert!(
        sim.apply_json(r#"{"type":"program","v_amplitude_cv":100}"#)
            .is_err()
    );
    assert_eq!(sim.replay().commands.len(), 1);
    sim.apply(Command::StopThresholdTest)
        .expect("テストを止められる");
    // JSON の操作は、項目を平らに並べた形で受け取る
    sim.apply_json(r#"{"type":"program","v_amplitude_cv":100}"#)
        .expect("設定を変えられる");
    assert_eq!(sim.view().permanent.v_amplitude_cv, 100);
    assert!(
        sim.apply_json(r#"{"type":"program","v_amplitude_cv":100,"unknown":1}"#)
            .is_err()
    );
    // 心房リードが無い機種では、心房を使うモード・心房のテストは断る
    assert!(
        sim.apply_json(r#"{"type":"program","mode":"DDD"}"#)
            .is_err()
    );
    assert!(
        sim.apply_json(r#"{"type":"program","a_amplitude_cv":200}"#)
            .is_err()
    );
    let atrial = r#"{"type":"start_threshold_test","chamber":"a","mode":"AAI","rate_bpm":80,
        "av_delay_ms":180,"start_amplitude_cv":150,"pulse_width_us":400,"step_cv":25,"beats_per_step":2}"#;
    assert!(sim.apply_json(atrial).is_err());
    // 心室を刺激しないモードでは、心室の閾値は測れない
    assert!(
        sim.apply_json(&atrial.replace(r#""chamber":"a""#, r#""chamber":"v""#))
            .is_err()
    );
}

#[test]
fn same_seed_gives_same_result_with_probabilistic_capture() {
    let json = scenario(Some(1500), 8000, 350)
        .replace(r#""capture_band_cv": 0"#, r#""capture_band_cv": 15"#);
    let run = |seed: u64| {
        let mut sim = Sim::new(&json, seed).expect("シナリオを読める");
        let events = play_threshold_test(&mut sim);
        (paces(&events), sim.state_hash())
    };
    assert_eq!(run(7), run(7));
    // 帯の中(75 と 50)では seed によって捕捉が変わりうる
    let differs = (1..40).any(|seed| run(seed).0 != run(7).0);
    assert!(differs);
}
