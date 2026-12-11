//! 心室ペーシング抑制: AV 延長サーチ型と心房優先型。

use sim_pacemaker::device::{ProgramChange, TestParams};
use sim_pacemaker::scenario::Mode;
use sim_pacemaker::vpmin::VpMin;
use sim_pacemaker::{Chamber, Command, Event, Sim};

fn sim(heart: &str, device: &str) -> Sim {
    let json = format!(
        r#"{{
          "id": "pm-994", "version": 1, "sim": "pacemaker",
          "debrief": {{ "diagnosis": "テスト", "explanation": "テスト" }},
          "heart": {{
            "a_erp_ms": 200, "v_erp_ms": 250, "overdrive_suppression_ms": 1000,
            "fusion_window_ms": 40, "pseudofusion_window_ms": 40, {heart}
          }},
          "leads": {{
            "a": {{ "rheobase_na": 1041666, "chronaxie_us": 300, "capture_band_cv": 0,
                    "p_wave_uv": 2500, "impedance_ohm": 480 }},
            "v": {{ "rheobase_na": 673076, "chronaxie_us": 300, "capture_band_cv": 0,
                    "r_wave_uv": 8000, "impedance_ohm": 520 }}
          }},
          "device": {{
            "mode": "DDD", "lower_rate_bpm": 60, "v_amplitude_cv": 350, "v_pulse_width_us": 400,
            "v_sensitivity_uv": 2000, "vrp_ms": 300, "v_blank_ms": 30, "upper_rate_bpm": 130,
            "av_delay_ms": 180, "pv_delay_ms": 150, {device}
          }},
          "rubric": {{
            "version": 1, "threshold_tolerance_cv": 0, "max_pause_ms": 3000,
            "safety_margin_percent": [200, 300]
          }}
        }}"#
    );
    Sim::new(&json, 3).expect("シナリオを読める")
}

const INTACT: &str = r#""sinus_cycle_ms": 800, "av_block": "none", "av_conduction_ms": 220"#;
const BLOCK: &str = r#""sinus_cycle_ms": 800, "av_block": "complete", "escape_cycle_ms": 2000"#;
const TWO_TO_ONE: &str = r#""sinus_cycle_ms": 800, "av_block": "mobitz2", "block_every": 2, "av_conduction_ms": 200, "escape_cycle_ms": 2500"#;

fn v_paces(events: &[Event]) -> usize {
    events
        .iter()
        .filter(|event| {
            matches!(
                event,
                Event::Pace {
                    chamber: Chamber::V,
                    ..
                }
            )
        })
        .count()
}

fn vp_events(events: &[Event]) -> Vec<(u64, bool, bool)> {
    events
        .iter()
        .filter_map(|event| match event {
            Event::VpMinState {
                tick,
                av_extended,
                atrial_priority,
            } => Some((*tick, *av_extended, *atrial_priority)),
            _ => None,
        })
        .collect()
}

/// AV 延長サーチ型: 伝導(220 ms)が延ばした AV ディレイ(300 ms)の中に来るので、心室を刺激しない
#[test]
fn av_search_keeps_intrinsic_conduction() {
    let mut off = sim(INTACT, r#""vp_min": "off""#);
    assert!(v_paces(&off.step(10_000)) >= 10);
    let mut search = sim(
        INTACT,
        r#""vp_min": "av_search", "av_search_extended_ms": 300"#,
    );
    let events = search.step(10_000);
    assert_eq!(v_paces(&events), 0);
    let output = search.view().output;
    assert!(output.av_extended);
    assert_eq!(output.pv_delay_ms, 300);
}

/// AV 延長サーチ型: 完全房室ブロックでは延ばしても刺激が続くので元に戻し、決まった拍数ごとに探し直す
#[test]
fn av_search_gives_up_and_searches_again() {
    let mut sim = sim(
        BLOCK,
        r#""vp_min": "av_search", "av_search_extended_ms": 300, "av_search_interval_beats": 8"#,
    );
    let events = sim.step(30_000);
    let changes = vp_events(&events);
    // 延ばしたまま始まり、2 拍で戻し、8 拍ごとに延ばして探す
    assert!(changes.len() >= 4);
    assert!(!changes[0].1, "最初の変化は、延ばすのをやめる");
    assert!(changes.iter().any(|&(_, extended, _)| extended));
    assert!(v_paces(&events) > 30);
}

/// 心房優先型: 房室伝導があれば ADI で動き、心室を刺激しない
#[test]
fn atrial_priority_runs_adi_with_intact_conduction() {
    let mut sim = sim(INTACT, r#""vp_min": "atrial_priority""#);
    let events = sim.step(10_000);
    assert_eq!(v_paces(&events), 0);
    let output = sim.view().output;
    assert_eq!(output.mode, Mode::Adi);
    assert!(output.atrial_priority);
    assert_eq!(sim.view().permanent.mode, Mode::Ddd);
}

/// 心房優先型: 2:1 房室ブロックでは心室に伝わらない拍があり、DDD に切り替わる。
/// 決まった時間の後に心房優先を試し、また DDD に戻る
#[test]
fn atrial_priority_switches_to_ddd_on_av_block_and_retries() {
    let mut sim = sim(
        TWO_TO_ONE,
        r#""vp_min": "atrial_priority", "ap_check_interval_s": 30"#,
    );
    let events = sim.step(70_000);
    let changes = vp_events(&events);
    assert!(
        changes
            .first()
            .is_some_and(|&(tick, _, priority)| !priority && tick < 5000)
    );
    // 30 秒後に心房優先を試し、すぐ DDD に戻る
    let retries = changes.iter().filter(|&&(_, _, priority)| priority).count();
    assert!(retries >= 2);
    assert!(sim.metrics().longest_vv_interval_ms <= 3000);
}

/// 心房優先型: 依存の患者でも、心室の休止が下限レートの周期の 2 倍に届く前に DDD にする
#[test]
fn atrial_priority_pause_guard_limits_asystole() {
    let heart = r#""sinus_cycle_ms": 1300, "av_block": "complete""#;
    let mut sim = sim(heart, r#""vp_min": "atrial_priority""#);
    let events = sim.step(8000);
    assert!(v_paces(&events) >= 3);
    let beats: Vec<_> = events
        .iter()
        .filter_map(|event| match event {
            Event::Beat {
                tick,
                chamber: Chamber::V,
                ..
            } => Some(*tick),
            _ => None,
        })
        .collect();
    assert!(
        beats[0] <= 2000,
        "最初の心室の拍は下限レートの周期の 2 倍まで"
    );
}

/// テストの間は心室ペーシング抑制を止め、利用者が ADI を選ぶことはできない。心房リードが無ければ使えない
#[test]
fn vp_min_is_suspended_during_tests_and_validated() {
    let mut sim = sim(INTACT, r#""vp_min": "atrial_priority""#);
    sim.step(2000);
    sim.apply(Command::StartThresholdTest(TestParams {
        chamber: Chamber::V,
        mode: Mode::Ddd,
        rate_bpm: 80,
        av_delay_ms: 100,
        start_amplitude_cv: 150,
        pulse_width_us: 400,
        step_cv: 25,
        beats_per_step: 2,
    }))
    .expect("テストを始められる");
    let output = sim.view().output;
    assert_eq!(output.mode, Mode::Ddd);
    assert!(!output.atrial_priority);
    assert!(v_paces(&sim.step(4000)) >= 4);
    sim.apply(Command::StopThresholdTest).expect("止められる");
    assert!(
        sim.apply_json(r#"{"type":"program","mode":"ADI"}"#)
            .is_err()
    );
    sim.apply(Command::Program(ProgramChange {
        vp_min: Some(VpMin::AvSearch),
        ..ProgramChange::default()
    }))
    .expect("型を変えられる");
    assert!(sim.view().output.av_extended);
}
