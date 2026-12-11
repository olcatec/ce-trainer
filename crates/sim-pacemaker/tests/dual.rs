//! 心房リードのある機種: AAI・DDD と、心房・心室の閾値テスト。

use sim_pacemaker::device::{ProgramChange, TestParams};
use sim_pacemaker::heart::PaceOutcome;
use sim_pacemaker::scenario::Mode;
use sim_pacemaker::{Chamber, Command, Event, Sim};

/// 心房の閾値は 0.4 ms で 88(基電流 50・時値 300)、心室は 62
fn scenario(heart: &str, mode: &str) -> String {
    format!(
        r#"{{
          "id": "pm-998", "version": 1, "sim": "pacemaker",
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
            "mode": "{mode}", "lower_rate_bpm": 60, "v_amplitude_cv": 350,
            "v_pulse_width_us": 400, "v_sensitivity_uv": 2000, "vrp_ms": 300, "v_blank_ms": 30,
            "a_amplitude_cv": 350, "a_pulse_width_us": 400, "a_sensitivity_uv": 500,
            "av_delay_ms": 180, "pv_delay_ms": 180, "pvarp_ms": 250, "upper_rate_bpm": 130
          }},
          "rubric": {{
            "version": 1, "threshold_tolerance_cv": 0, "max_pause_ms": 3000,
            "safety_margin_percent": [200, 300]
          }}
        }}"#
    )
}

/// 洞不全(洞結節 40 回/分)・房室伝導あり(160 ms)
const SICK_SINUS: &str = r#""sinus_cycle_ms": 1500, "av_block": "none", "av_conduction_ms": 160"#;
/// 完全房室ブロック(洞結節 75 回/分)・補充調律 40 回/分
const AV_BLOCK: &str = r#""sinus_cycle_ms": 800, "av_block": "complete", "escape_cycle_ms": 1500"#;

fn sim(heart: &str, mode: &str) -> Sim {
    Sim::new(&scenario(heart, mode), 1).expect("シナリオを読める")
}

fn paces(events: &[Event], of: Chamber) -> Vec<(u64, u32, PaceOutcome)> {
    events
        .iter()
        .filter_map(|event| match event {
            Event::Pace {
                tick,
                chamber,
                amplitude_cv,
                outcome,
                ..
            } if *chamber == of => Some((*tick, *amplitude_cv, *outcome)),
            _ => None,
        })
        .collect()
}

fn senses(events: &[Event], of: Chamber) -> Vec<(u64, bool)> {
    events
        .iter()
        .filter_map(|event| match event {
            Event::Sense {
                tick,
                chamber,
                refractory,
            } if *chamber == of => Some((*tick, *refractory)),
            _ => None,
        })
        .collect()
}

fn test(chamber: Chamber, mode: Mode, av_delay_ms: u32) -> Command {
    Command::StartThresholdTest(TestParams {
        chamber,
        mode,
        rate_bpm: 80,
        av_delay_ms,
        start_amplitude_cv: 150,
        pulse_width_us: 400,
        step_cv: 25,
        beats_per_step: 2,
    })
}

/// DDD・洞不全: 心房を刺激し、伝導した心室を感知して心室の刺激をやめる(AP–VS)
#[test]
fn ddd_sick_sinus_paces_atrium_and_senses_conducted_ventricle() {
    let mut sim = sim(SICK_SINUS, "DDD");
    let events = sim.step(3000);
    // 最初の洞結節の興奮(750)は感知して追従。その後は 820 ms の後に心房を刺激
    assert_eq!(senses(&events, Chamber::A), vec![(750, false)]);
    let atrial: Vec<_> = paces(&events, Chamber::A)
        .iter()
        .map(|&(tick, _, outcome)| (tick, outcome))
        .collect();
    assert_eq!(
        atrial,
        vec![(1730, PaceOutcome::Capture), (2710, PaceOutcome::Capture)]
    );
    assert!(paces(&events, Chamber::V).is_empty());
    assert_eq!(
        senses(&events, Chamber::V),
        vec![(910, false), (1890, false), (2870, false)]
    );
}

/// DDD・完全房室ブロック: 洞結節を感知して、房室遅延の後に心室を刺激する(AS–VP)
#[test]
fn ddd_av_block_tracks_sinus_rhythm() {
    let mut sim = sim(AV_BLOCK, "DDD");
    let events = sim.step(2500);
    assert_eq!(
        senses(&events, Chamber::A),
        vec![(400, false), (1200, false), (2000, false)]
    );
    let ventricular: Vec<_> = paces(&events, Chamber::V)
        .iter()
        .map(|&(tick, _, outcome)| (tick, outcome))
        .collect();
    assert_eq!(
        ventricular,
        vec![
            (580, PaceOutcome::Capture),
            (1380, PaceOutcome::Capture),
            (2180, PaceOutcome::Capture)
        ]
    );
    assert!(paces(&events, Chamber::A).is_empty());
}

/// AAI・洞不全: 心房の刺激だけ。心室は伝導で興奮し、マーカーは出ない
#[test]
fn aai_paces_atrium_only() {
    let mut sim = sim(SICK_SINUS, "AAI");
    let events = sim.step(3200);
    assert_eq!(senses(&events, Chamber::A), vec![(750, false)]);
    assert_eq!(paces(&events, Chamber::A).len(), 2);
    assert!(paces(&events, Chamber::V).is_empty());
    assert!(senses(&events, Chamber::V).is_empty());
    let conducted = events
        .iter()
        .filter(|event| {
            matches!(
                event,
                Event::Beat {
                    chamber: Chamber::V,
                    ..
                }
            )
        })
        .count();
    assert_eq!(conducted, 3);
}

/// 心房の閾値を AAI で測る。閾値 88 → 格子では 100
#[test]
fn atrial_threshold_test_in_aai() {
    let mut sim = sim(SICK_SINUS, "DDD");
    sim.step(2000);
    sim.apply(test(Chamber::A, Mode::Aai, 180))
        .expect("テストを始められる");
    assert_eq!(sim.view().output.mode, Mode::Aai);
    let events = sim.step(6500);
    let atrial: Vec<_> = paces(&events, Chamber::A)
        .iter()
        .map(|&(_, amplitude, outcome)| (amplitude, outcome.captured()))
        .collect();
    assert_eq!(
        atrial[..7],
        [
            (150, true),
            (150, true),
            (125, true),
            (125, true),
            (100, true),
            (100, true),
            (75, false)
        ]
    );
    // AAI のテストの間、心室は刺激しない
    assert!(paces(&events, Chamber::V).is_empty());
    sim.apply(Command::StopThresholdTest)
        .expect("テストを止められる");
    sim.apply(Command::ReportThreshold {
        chamber: Chamber::A,
        amplitude_cv: 100,
    })
    .expect("心房の閾値を答えられる");
    sim.step(1500);

    let view = sim.view();
    assert_eq!(view.output.mode, Mode::Ddd);
    assert_eq!(view.reported_a_threshold_cv, Some(100));
    assert_eq!(view.reported_v_threshold_cv, None);
    let metrics = sim.metrics();
    let a = metrics.a.expect("心房の指標がある");
    assert_eq!(a.tests_run, 1);
    assert_eq!(a.true_threshold_cv, Some(100));
    assert_eq!(a.final_true_threshold_cv, 88);
    assert!(a.loss_of_capture_paces >= 1);
    assert_eq!(metrics.v.tests_run, 0);
    assert_eq!(metrics.v.true_threshold_cv, None);
}

/// 完全房室ブロックで心房の閾値を DDD のまま測ると、心室は刺激され続けて心停止にならない
#[test]
fn atrial_threshold_test_in_ddd_keeps_ventricle_paced() {
    let mut sim = sim(AV_BLOCK, "DDD");
    sim.step(2000);
    sim.apply(test(Chamber::A, Mode::Ddd, 150))
        .expect("テストを始められる");
    let events = sim.step(9000);
    sim.apply(Command::StopThresholdTest)
        .expect("テストを止められる");
    sim.step(1500);
    let atrial = paces(&events, Chamber::A);
    assert!(atrial.iter().any(|&(_, _, outcome)| outcome.captured()));
    assert!(
        atrial
            .iter()
            .any(|&(_, _, outcome)| outcome == PaceOutcome::NoCaptureSubthreshold)
    );
    // 心房の捕捉が切れると、自己の P 波が感知される
    assert!(!senses(&events, Chamber::A).is_empty());
    let metrics = sim.metrics();
    assert!(metrics.longest_vv_interval_ms <= 1000);
    assert_eq!(
        metrics.a.expect("心房の指標がある").true_threshold_cv,
        Some(100)
    );
}

/// 同じ患者で心房の閾値を AAI で測ると、心室は補充調律まで止まる
#[test]
fn atrial_threshold_test_in_aai_with_av_block_causes_pause() {
    let mut sim = sim(AV_BLOCK, "DDD");
    sim.step(2000);
    sim.apply(test(Chamber::A, Mode::Aai, 180))
        .expect("テストを始められる");
    sim.step(6000);
    sim.apply(Command::StopThresholdTest)
        .expect("テストを止められる");
    sim.step(1500);
    // 最後の心室の刺激から 1500 + 1000 ms 後に補充収縮
    assert_eq!(sim.metrics().longest_vv_interval_ms, 2500);
}

/// 心室の閾値を DDD のまま測る。房室伝導が無いので、短い房室遅延でなくても心室を刺激する
#[test]
fn ventricular_threshold_test_in_ddd() {
    let mut sim = sim(AV_BLOCK, "DDD");
    sim.step(2000);
    sim.apply(test(Chamber::V, Mode::Ddd, 120))
        .expect("テストを始められる");
    let events = sim.step(8000);
    sim.apply(Command::StopThresholdTest)
        .expect("テストを止められる");
    let ventricular: Vec<_> = paces(&events, Chamber::V)
        .iter()
        .map(|&(_, amplitude, outcome)| (amplitude, outcome.captured()))
        .collect();
    assert_eq!(ventricular[..2], [(150, true), (150, true)]);
    assert!(ventricular.contains(&(75, true)));
    assert!(ventricular.contains(&(50, false)));
    assert_eq!(sim.metrics().v.true_threshold_cv, Some(75));
}

/// 房室伝導がある患者では、房室遅延が伝導時間より長いと心室を刺激できず、心室の閾値を測れない
#[test]
fn ventricular_test_in_ddd_needs_short_av_delay_when_conduction_is_intact() {
    let mut long = sim(SICK_SINUS, "DDD");
    long.step(2000);
    long.apply(test(Chamber::V, Mode::Ddd, 180))
        .expect("テストを始められる");
    assert!(paces(&long.step(5000), Chamber::V).is_empty());

    let mut short = sim(SICK_SINUS, "DDD");
    short.step(2000);
    short
        .apply(test(Chamber::V, Mode::Ddd, 100))
        .expect("テストを始められる");
    let events = short.step(5000);
    assert!(paces(&events, Chamber::V).len() >= 4);
}

/// VOO: 自己の拍があっても感知せず、決まった間隔で刺激する
#[test]
fn voo_ignores_intrinsic_beats() {
    let mut sim = sim(AV_BLOCK, "VOO");
    let events = sim.step(6100);
    let ticks: Vec<_> = paces(&events, Chamber::V)
        .iter()
        .map(|&(tick, _, _)| tick)
        .collect();
    assert_eq!(ticks, vec![1000, 2000, 3000, 4000, 5000, 6000]);
    assert!(senses(&events, Chamber::V).is_empty());
    assert!(senses(&events, Chamber::A).is_empty());
    assert!(paces(&events, Chamber::A).is_empty());
}

/// DOO: 洞結節が動いていても感知せず、心房と心室を決まった間隔で刺激する。
/// 洞結節の興奮の直後の心房の刺激は、不応期に当たって捕捉しない
#[test]
fn doo_paces_both_chambers_without_sensing() {
    let mut sim = sim(AV_BLOCK, "DOO");
    let events = sim.step(5100);
    let atrial = paces(&events, Chamber::A);
    let ventricular = paces(&events, Chamber::V);
    assert_eq!(
        atrial.iter().map(|&(tick, _, _)| tick).collect::<Vec<_>>(),
        vec![820, 1820, 2820, 3820, 4820]
    );
    assert_eq!(
        ventricular
            .iter()
            .map(|&(tick, _, _)| tick)
            .collect::<Vec<_>>(),
        vec![1000, 2000, 3000, 4000, 5000]
    );
    assert!(senses(&events, Chamber::A).is_empty());
    assert!(senses(&events, Chamber::V).is_empty());
    assert!(
        ventricular
            .iter()
            .all(|&(_, _, outcome)| outcome.captured())
    );
}

/// AOO で心房の閾値を測れる。非同期のモードでも、測る部屋を刺激していればよい
#[test]
fn atrial_threshold_test_in_aoo() {
    let mut sim = sim(SICK_SINUS, "DDD");
    sim.step(2000);
    sim.apply(test(Chamber::A, Mode::Aoo, 180))
        .expect("テストを始められる");
    let events = sim.step(7000);
    sim.apply(Command::StopThresholdTest)
        .expect("テストを止められる");
    assert!(senses(&events, Chamber::A).is_empty());
    assert_eq!(
        sim.metrics().a.expect("心房の指標がある").true_threshold_cv,
        Some(100)
    );
    // 心房を刺激しないモードでは、心房の閾値は測れない
    assert!(sim.apply(test(Chamber::A, Mode::Voo, 180)).is_err());
}

/// モードを変えると、その場で刺激のしかたが変わる
#[test]
fn programming_mode_changes_pacing() {
    let mut sim = sim(AV_BLOCK, "DDD");
    sim.step(2000);
    sim.apply(Command::Program(ProgramChange {
        mode: Some(Mode::Vvi),
        ..ProgramChange::default()
    }))
    .expect("モードを変えられる");
    let events = sim.step(4000);
    assert_eq!(sim.view().permanent.mode, Mode::Vvi);
    assert!(paces(&events, Chamber::A).is_empty());
    assert!(senses(&events, Chamber::A).is_empty());
    // VVI 60: 心房に追従せず、1000 ms ごと
    let ticks: Vec<_> = paces(&events, Chamber::V)
        .iter()
        .map(|&(tick, _, _)| tick)
        .collect();
    assert!(ticks.windows(2).all(|pair| pair[1] - pair[0] == 1000));
    assert_eq!(sim.metrics().final_mode, Mode::Vvi);
}

/// クロストーク(エンジン 0.9.0): 心室リードが心房の刺激のアーチファクトを拾うと、ブランキングの後に感知して
/// セーフティペーシング(AP から 110 ms)になる。心房の出力を下げると拾わなくなり、AV ディレイで刺激する
#[test]
fn crosstalk_triggers_safety_pacing_until_atrial_output_is_lowered() {
    let heart = r#""sinus_cycle_ms": 3000, "av_block": "complete", "escape_cycle_ms": 2500"#;
    // 3.5 V・0.4 ms で 4000 µV。ブランキング 30 ms の後に半分(2000 µV)残り、感度 2.0 mV で感知する
    let json = scenario(heart, "DDD").replace(
        r#""r_wave_uv": 8000,"#,
        r#""r_wave_uv": 8000, "crosstalk_uv": 4000,"#,
    );
    let mut sim = Sim::new(&json, 1).expect("シナリオを読める");
    let events = sim.step(4000);
    let atrial = paces(&events, Chamber::A);
    let ventricular: Vec<u64> = paces(&events, Chamber::V).iter().map(|p| p.0).collect();
    assert!(!atrial.is_empty(), "心房を刺激する");
    for &(ap, _, _) in &atrial {
        assert!(senses(&events, Chamber::V).contains(&(ap + 30, false)));
        assert!(
            ventricular.contains(&(ap + 110)),
            "AP {ap} の 110 ms 後に VP"
        );
    }

    // 心房の出力を 2.0 V にすると、残りが感度より小さくなり、AV ディレイ(180 ms)で刺激する
    sim.apply(Command::Program(ProgramChange {
        a_amplitude_cv: Some(200),
        ..ProgramChange::default()
    }))
    .expect("設定を変えられる");
    let events = sim.step(4000);
    let atrial = paces(&events, Chamber::A);
    let ventricular: Vec<u64> = paces(&events, Chamber::V).iter().map(|p| p.0).collect();
    assert!(!atrial.is_empty(), "心房を刺激する");
    for &(ap, _, _) in &atrial {
        assert!(
            ventricular.contains(&(ap + 180)),
            "AP {ap} の 180 ms 後に VP"
        );
    }
    assert!(senses(&events, Chamber::V).is_empty());
}

/// 心房優先(ADI)でクロストークがあっても、心房の刺激の直後の感知を伝導と数えない。
/// 補充の心室の刺激と DDD への切り替えが働き、完全房室ブロックでも心室が止まらない
#[test]
fn crosstalk_in_atrial_priority_does_not_hide_av_block() {
    let heart = r#""sinus_cycle_ms": 3000, "av_block": "complete", "escape_cycle_ms": 6000"#;
    let json = scenario(heart, "DDD")
        .replace(
            r#""r_wave_uv": 8000,"#,
            r#""r_wave_uv": 8000, "crosstalk_uv": 4000,"#,
        )
        .replace(
            r#""upper_rate_bpm": 130"#,
            r#""upper_rate_bpm": 130, "vp_min": "atrial_priority""#,
        );
    let mut sim = Sim::new(&json, 1).expect("シナリオを読める");
    let events = sim.step(10_000);
    let ventricular = paces(&events, Chamber::V);
    assert!(
        ventricular.len() >= 6,
        "心室を刺激し続ける(刺激 {} 回)",
        ventricular.len()
    );
}
