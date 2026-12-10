//! PV ディレイ・DDI・オートモードスイッチ・レート応答と、設定の範囲。

use sim_pacemaker::device::ProgramChange;
use sim_pacemaker::heart::PaceOutcome;
use sim_pacemaker::scenario::Mode;
use sim_pacemaker::{Chamber, Command, Event, Sim};

fn scenario(heart: &str, device: &str) -> String {
    format!(
        r#"{{
          "id": "pm-996", "version": 1, "sim": "pacemaker",
          "debrief": {{ "diagnosis": "テスト", "explanation": "テスト" }},
          "heart": {{
            {heart}, "a_erp_ms": 200, "v_erp_ms": 250,
            "overdrive_suppression_ms": 1000, "fusion_window_ms": 40, "pseudofusion_window_ms": 40
          }},
          "leads": {{
            "a": {{ "rheobase_na": 1041666, "chronaxie_us": 300, "capture_band_cv": 0,
                    "p_wave_uv": 2500, "impedance_ohm": 480 }},
            "v": {{ "rheobase_na": 673076, "chronaxie_us": 300, "capture_band_cv": 0,
                    "r_wave_uv": 8000, "impedance_ohm": 520 }}
          }},
          "device": {{
            "lower_rate_bpm": 60, "v_amplitude_cv": 350,
            "v_pulse_width_us": 400, "v_sensitivity_uv": 2000, "vrp_ms": 300, "v_blank_ms": 30,
            "upper_rate_bpm": 130, {device}
          }},
          "rubric": {{
            "version": 1, "threshold_tolerance_cv": 0, "max_pause_ms": 3000,
            "safety_margin_percent": [200, 300]
          }}
        }}"#
    )
}

/// 完全房室ブロック・洞結節 75 回/分
const AV_BLOCK: &str = r#""sinus_cycle_ms": 800, "av_block": "complete", "escape_cycle_ms": 1500"#;
/// 完全房室ブロック・心房の頻拍 200 回/分(心房の不応期 200 ms より長い 300 ms 周期)
const ATRIAL_TACHY: &str =
    r#""sinus_cycle_ms": 300, "av_block": "complete", "escape_cycle_ms": 1500"#;
/// 洞徐脈 40 回/分・房室伝導あり
const SICK_SINUS: &str = r#""sinus_cycle_ms": 1500, "av_block": "none", "av_conduction_ms": 180"#;

fn sim(heart: &str, device: &str) -> Sim {
    Sim::new(&scenario(heart, device), 1).expect("シナリオを読める")
}

fn paces(events: &[Event], of: Chamber) -> Vec<u64> {
    events
        .iter()
        .filter_map(|event| match event {
            Event::Pace { tick, chamber, .. } if *chamber == of => Some(*tick),
            _ => None,
        })
        .collect()
}

/// DDD: 心房を感知した後は PV ディレイ、心房を刺激した後は AV ディレイで心室を刺激する
#[test]
fn pv_delay_after_sensed_and_av_delay_after_paced_atrium() {
    let mut sensed = sim(
        AV_BLOCK,
        r#""mode": "DDD", "av_delay_ms": 200, "pv_delay_ms": 120"#,
    );
    let ventricular = paces(&sensed.step(2500), Chamber::V);
    assert_eq!(ventricular, vec![520, 1320, 2120]);

    let mut paced = sim(
        SICK_SINUS,
        r#""mode": "DDD", "av_delay_ms": 100, "pv_delay_ms": 300"#,
    );
    let events = paced.step(4000);
    let atrial = paces(&events, Chamber::A);
    let ventricular = paces(&events, Chamber::V);
    assert!(!atrial.is_empty());
    // 刺激した心房の 100 ms 後に心室を刺激する(伝導 180 ms より短い)
    for a in atrial {
        assert!(ventricular.contains(&(a + 100)));
    }
}

/// DDI: 心房を感知しても追従しない。心室は下限レートの周期で刺激する
#[test]
fn ddi_does_not_track_atrium() {
    let mut sim = sim(AV_BLOCK, r#""mode": "DDI""#);
    let events = sim.step(5100);
    let ventricular = paces(&events, Chamber::V);
    assert_eq!(ventricular, vec![1000, 2000, 3000, 4000, 5000]);
}

/// オートモードスイッチ: 速い心房の興奮が続くと DDI に切り替わり、心房に追従しなくなる
#[test]
fn auto_mode_switch_to_ddi_on_atrial_tachycardia() {
    let mut sim = sim(ATRIAL_TACHY, r#""mode": "DDD", "ams_base_rate_bpm": 70"#);
    let events = sim.step(8000);
    let switched = events.iter().find_map(|event| match event {
        Event::ModeSwitch { tick, active: true } => Some(*tick),
        _ => None,
    });
    let switched = switched.expect("モードスイッチが入る");
    assert!(switched < 4000);
    let view = sim.view();
    assert!(view.output.mode_switched);
    assert_eq!(view.output.mode, Mode::Ddi);
    assert_eq!(view.permanent.mode, Mode::Ddd);
    assert_eq!(view.output.rate_bpm, 70);
    // 切り替わった後は、心室を 70 回/分(857 ms)で刺激する
    let after: Vec<_> = paces(&events, Chamber::V)
        .into_iter()
        .filter(|&tick| tick > switched + 2000)
        .collect();
    assert!(after.windows(2).all(|pair| pair[1] - pair[0] == 857));

    // モードスイッチを切ると、DDD に戻る
    sim.apply(Command::Program(ProgramChange {
        mode_switch: Some(false),
        ..ProgramChange::default()
    }))
    .expect("設定を変えられる");
    assert!(!sim.view().output.mode_switched);
    assert_eq!(sim.view().output.mode, Mode::Ddd);
}

/// 洞調律ではモードスイッチは入らない
#[test]
fn no_mode_switch_in_sinus_rhythm() {
    let mut sim = sim(AV_BLOCK, r#""mode": "DDD""#);
    let events = sim.step(10_000);
    assert!(
        !events
            .iter()
            .any(|event| matches!(event, Event::ModeSwitch { .. }))
    );
}

/// レート応答: 活動が上がるとセンサーのレートが上がり、安静に戻ると下がる
#[test]
fn rate_response_follows_activity() {
    let mut sim = sim(
        AV_BLOCK,
        r#""mode": "VVI", "rate_response": true, "max_sensor_rate_bpm": 120,
           "activity_threshold": 3, "response_factor": 8, "reaction_time_s": 30, "recovery_time_min": 2"#,
    );
    sim.step(5000);
    assert_eq!(sim.view().output.rate_bpm, 60);
    sim.apply(Command::SetActivity { level: 2 })
        .expect("活動を変えられる");
    sim.step(30_000);
    // 速歩: (2 × 4 − 3) × 8 = 40 → 上限の 32/32 で最大センサーレートまで
    assert_eq!(sim.view().output.rate_bpm, 120);
    sim.apply(Command::SetActivity { level: 0 })
        .expect("活動を変えられる");
    sim.step(60_000);
    let rate = sim.view().output.rate_bpm;
    assert!(rate > 60 && rate < 120, "回復の途中 {rate}");
    sim.step(70_000);
    assert_eq!(sim.view().output.rate_bpm, 60);
    assert!(sim.apply(Command::SetActivity { level: 3 }).is_err());
}

/// レート応答を切っていれば、活動が上がってもレートは変わらない
#[test]
fn no_rate_change_without_rate_response() {
    let mut sim = sim(AV_BLOCK, r#""mode": "VVI""#);
    sim.apply(Command::SetActivity { level: 2 })
        .expect("活動を変えられる");
    let events = sim.step(40_000);
    let ventricular = paces(&events, Chamber::V);
    assert!(ventricular.windows(2).all(|pair| pair[1] - pair[0] == 1000));
    assert!(!events.iter().any(|event| matches!(
        event,
        Event::Pace {
            outcome: PaceOutcome::Fusion,
            ..
        }
    )));
}

/// 新しい設定の項目も範囲を検査し、上限レートは下限レートより高くなければ断る
#[test]
fn program_ranges_and_rate_order() {
    let mut sim = sim(AV_BLOCK, r#""mode": "DDD""#);
    let program = |sim: &mut Sim, json: &str| sim.apply_json(json);
    assert!(program(&mut sim, r#"{"type":"program","pvarp_ms":100}"#).is_err());
    assert!(program(&mut sim, r#"{"type":"program","response_factor":20}"#).is_err());
    assert!(
        program(
            &mut sim,
            r#"{"type":"program","upper_rate_bpm":90,"lower_rate_bpm":90}"#
        )
        .is_err()
    );
    program(
        &mut sim,
        r#"{"type":"program","pv_delay_ms":140,"pvarp_ms":300,"rate_response":true,"mode":"DDI"}"#,
    )
    .expect("設定を変えられる");
    let s = sim.view().permanent;
    assert_eq!(
        (s.pv_delay_ms, s.pvarp_ms, s.rate_response, s.mode),
        (140, 300, true, Mode::Ddi)
    );
}
