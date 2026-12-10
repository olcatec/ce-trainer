//! 波高(感度)テストと、自己調律の所見。

use sim_pacemaker::device::{SensingParams, TestParams};
use sim_pacemaker::findings::{AvConduction, IntrinsicVentricular, Problem, Rhythm, Sinus};
use sim_pacemaker::scenario::Mode;
use sim_pacemaker::{Chamber, Command, Event, Sim};

fn scenario(heart: &str, mode: &str, with_a_lead: bool) -> String {
    let a_lead = if with_a_lead {
        r#""a": { "rheobase_na": 1041666, "chronaxie_us": 300, "capture_band_cv": 0,
                  "p_wave_uv": 2500, "impedance_ohm": 480 },"#
    } else {
        ""
    };
    format!(
        r#"{{
          "id": "pm-997", "version": 1, "sim": "pacemaker",
          "debrief": {{ "diagnosis": "テスト", "explanation": "テスト" }},
          "heart": {{
            {heart}, "a_erp_ms": 200, "v_erp_ms": 250,
            "overdrive_suppression_ms": 1000, "fusion_window_ms": 40, "pseudofusion_window_ms": 40
          }},
          "leads": {{
            {a_lead}
            "v": {{ "rheobase_na": 673076, "chronaxie_us": 300, "capture_band_cv": 0,
                    "r_wave_uv": 8000, "impedance_ohm": 520 }}
          }},
          "device": {{
            "mode": "{mode}", "lower_rate_bpm": 60, "v_amplitude_cv": 350,
            "v_pulse_width_us": 400, "v_sensitivity_uv": 2000, "vrp_ms": 300, "v_blank_ms": 30
          }},
          "rubric": {{
            "version": 1, "threshold_tolerance_cv": 0, "max_pause_ms": 3000,
            "safety_margin_percent": [200, 300]
          }}
        }}"#
    )
}

/// 完全房室ブロック・補充調律 40 回/分
const BLOCK_WITH_ESCAPE: &str =
    r#""sinus_cycle_ms": 800, "av_block": "complete", "escape_cycle_ms": 1500"#;
/// 完全房室ブロック・補充調律なし(依存)
const BLOCK_DEPENDENT: &str = r#""sinus_cycle_ms": 800, "av_block": "complete""#;
/// 洞不全(40 回/分)・房室伝導あり
const SICK_SINUS: &str = r#""sinus_cycle_ms": 1500, "av_block": "none", "av_conduction_ms": 180"#;

fn sensing(chamber: Chamber, mode: Mode, rate_bpm: u32) -> Command {
    Command::StartSensingTest(SensingParams {
        chamber,
        mode,
        rate_bpm,
        av_delay_ms: 300,
    })
}

fn measured(events: &[Event]) -> Vec<(u64, u32)> {
    events
        .iter()
        .filter_map(|event| match event {
            Event::SensingMeasured {
                tick, amplitude_uv, ..
            } => Some((*tick, *amplitude_uv)),
            _ => None,
        })
        .collect()
}

/// VVI 30 にすると補充調律が出て、3 拍測ると自動で終わり、恒久の設定に戻る
#[test]
fn ventricular_sensing_test_finds_escape_rhythm() {
    let mut sim = Sim::new(&scenario(BLOCK_WITH_ESCAPE, "VVI", false), 1).expect("読める");
    sim.step(3000);
    sim.apply(sensing(Chamber::V, Mode::Vvi, 30))
        .expect("テストを始められる");
    assert_eq!(sim.view().output.rate_bpm, 30);
    let events = sim.step(8000);
    let beats = measured(&events);
    assert_eq!(beats.len(), 3);
    assert!(beats.iter().all(|&(_, amplitude)| amplitude == 8000));
    // 補充調律の間隔は 1500 ms
    assert_eq!(beats[2].0 - beats[1].0, 1500);
    assert!(events.iter().any(|event| matches!(
        event,
        Event::SensingTestStopped {
            measured_uv: Some(8000),
            ..
        }
    )));
    let view = sim.view();
    assert!(view.sensing.is_none());
    assert_eq!(view.output.rate_bpm, 60);
    assert_eq!(view.measured_v_uv, Some(8000));
    let metrics = sim.metrics();
    assert_eq!(metrics.v.sensing_tests_run, 1);
    assert_eq!(metrics.v.measured_sensing_uv, Some(8000));
    assert_eq!(metrics.v.final_sensitivity_uv, 2000);
    // 最後の刺激から最初の補充収縮まで(2000 ms で刺激し、その 1500 ms 後)
    assert!(metrics.longest_vv_interval_ms <= 2000);
}

/// 依存の患者では自己の拍が出ず、止めても測れない。テストの間の心停止は刺激の間隔まで
#[test]
fn ventricular_sensing_test_in_dependent_patient_measures_nothing() {
    let mut sim = Sim::new(&scenario(BLOCK_DEPENDENT, "VVI", false), 1).expect("読める");
    sim.step(2500);
    sim.apply(sensing(Chamber::V, Mode::Vvi, 30))
        .expect("テストを始められる");
    let mut events = sim.step(6000);
    assert!(measured(&events).is_empty());
    sim.apply(Command::StopSensingTest)
        .expect("テストを止められる");
    events.extend(sim.step(1500));
    assert!(events.iter().any(|event| matches!(
        event,
        Event::SensingTestStopped {
            measured_uv: None,
            ..
        }
    )));
    let metrics = sim.metrics();
    assert_eq!(metrics.v.measured_sensing_uv, None);
    assert_eq!(metrics.longest_vv_interval_ms, 2000);
    assert!(sim.apply(Command::StopSensingTest).is_err());
}

/// 心房の波高は AAI で測る。心房を感知しないモードや、テストの重なりは断る
#[test]
fn atrial_sensing_test_and_rejections() {
    let mut sim = Sim::new(&scenario(SICK_SINUS, "DDD", true), 1).expect("読める");
    sim.step(2000);
    assert!(sim.apply(sensing(Chamber::A, Mode::Vvi, 30)).is_err());
    assert!(sim.apply(sensing(Chamber::A, Mode::Aoo, 30)).is_err());
    sim.apply(sensing(Chamber::A, Mode::Aai, 30))
        .expect("テストを始められる");
    // 波高テストの中は、閾値テスト・設定の変更・もう 1 つの波高テストを断る
    assert!(sim.apply(sensing(Chamber::V, Mode::Vvi, 30)).is_err());
    let threshold = Command::StartThresholdTest(TestParams {
        chamber: Chamber::V,
        mode: Mode::Vvi,
        rate_bpm: 80,
        av_delay_ms: 180,
        start_amplitude_cv: 150,
        pulse_width_us: 400,
        step_cv: 25,
        beats_per_step: 2,
    });
    assert!(sim.apply(threshold).is_err());
    assert!(
        sim.apply_json(r#"{"type":"program","v_amplitude_cv":100}"#)
            .is_err()
    );
    let events = sim.step(6000);
    assert_eq!(measured(&events).len(), 3);
    assert_eq!(sim.view().measured_a_uv, Some(2500));
    assert_eq!(
        sim.metrics().a.expect("心房の指標").measured_sensing_uv,
        Some(2500)
    );
}

/// 所見の正解はシナリオの心臓の設定から出す。記録した所見は指標と状態に入る
#[test]
fn rhythm_report_and_truth() {
    let truth = |heart: &str| {
        Sim::new(&scenario(heart, "VVI", false), 1)
            .expect("読める")
            .metrics()
            .true_rhythm
    };
    assert_eq!(
        truth(BLOCK_WITH_ESCAPE),
        Rhythm {
            sinus: Sinus::Normal,
            av_conduction: AvConduction::Blocked,
            intrinsic_ventricular: IntrinsicVentricular::Present,
            problem: Problem::None,
        }
    );
    assert_eq!(
        truth(BLOCK_DEPENDENT).intrinsic_ventricular,
        IntrinsicVentricular::Absent
    );
    let sick = truth(SICK_SINUS);
    assert_eq!(
        (sick.sinus, sick.av_conduction),
        (Sinus::Bradycardia, AvConduction::Intact)
    );

    let mut sim = Sim::new(&scenario(BLOCK_DEPENDENT, "VVI", false), 1).expect("読める");
    let before = sim.state_hash();
    sim.apply_json(
        r#"{"type":"report_rhythm","sinus":"normal","av_conduction":"blocked","intrinsic_ventricular":"absent","problem":"none"}"#,
    )
    .expect("所見を記録できる");
    assert_ne!(sim.state_hash(), before);
    assert_eq!(sim.view().reported_rhythm, Some(sim.metrics().true_rhythm));
    assert!(
        sim.apply_json(r#"{"type":"report_rhythm","sinus":"fast"}"#)
            .is_err()
    );
}
