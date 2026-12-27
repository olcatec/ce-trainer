//! 心室期外収縮(PVC)と PVC 応答(エンジン 0.11.0)。

use sim_pacemaker::heart::{AtrialSource, AvOutcome, PaceOutcome, VOrigin};
use sim_pacemaker::scenario::HeartPatch;
use sim_pacemaker::{Chamber, Command, Event, Sim};

/// 洞調律と房室伝導のある心臓。`heart` に足す項目、`device` に足す設定、`v_lead` に足すリードの項目を書く
fn scenario(heart: &str, mode: &str, device: &str, v_lead: &str) -> String {
    format!(
        r#"{{
          "id": "pm-996", "version": 1, "sim": "pacemaker",
          "debrief": {{ "diagnosis": "テスト", "explanation": "テスト" }},
          "heart": {{
            {heart}, "a_erp_ms": 200, "v_erp_ms": 250,
            "overdrive_suppression_ms": 0, "fusion_window_ms": 40, "pseudofusion_window_ms": 40
          }},
          "leads": {{
            "a": {{ "rheobase_na": 1041666, "chronaxie_us": 300, "capture_band_cv": 0,
                    "p_wave_uv": 2500, "impedance_ohm": 480 }},
            "v": {{ "rheobase_na": 673076, "chronaxie_us": 300, "capture_band_cv": 0,
                    "r_wave_uv": 8000, "impedance_ohm": 520 {v_lead} }}
          }},
          "device": {{
            "mode": "{mode}", "lower_rate_bpm": 40, "v_amplitude_cv": 350,
            "v_pulse_width_us": 400, "v_sensitivity_uv": 2000, "vrp_ms": 300, "v_blank_ms": 30,
            "a_amplitude_cv": 350, "a_pulse_width_us": 400, "a_sensitivity_uv": 500,
            "av_delay_ms": 180, "pv_delay_ms": 150, "pvarp_ms": 250, "upper_rate_bpm": 120
            {device}
          }},
          "rubric": {{
            "version": 1, "threshold_tolerance_cv": 0, "max_pause_ms": 3000,
            "safety_margin_percent": [200, 300]
          }}
        }}"#
    )
}

fn sim(heart: &str, mode: &str, device: &str, v_lead: &str) -> Sim {
    Sim::new(&scenario(heart, mode, device, v_lead), 1).expect("シナリオを読める")
}

fn v_beat_ticks(events: &[Event], origin: VOrigin) -> Vec<u64> {
    events
        .iter()
        .filter_map(|event| match event {
            Event::Beat {
                tick,
                chamber: Chamber::V,
                origin: Some(o),
            } if *o == origin => Some(*tick),
            _ => None,
        })
        .collect()
}

fn v_pace_ticks(events: &[Event]) -> Vec<u64> {
    events
        .iter()
        .filter_map(|event| match event {
            Event::Pace {
                tick,
                chamber: Chamber::V,
                outcome,
                ..
            } if *outcome != PaceOutcome::NoCaptureSubthreshold => Some(*tick),
            _ => None,
        })
        .collect()
}

fn v_sense_ticks(events: &[Event]) -> Vec<u64> {
    events
        .iter()
        .filter_map(|event| match event {
            Event::Sense {
                tick,
                chamber: Chamber::V,
                ..
            } => Some(*tick),
            _ => None,
        })
        .collect()
}

fn retrograde(events: &[Event]) -> usize {
    events
        .iter()
        .filter(|event| {
            matches!(
                event,
                Event::AtrialActivation {
                    source: AtrialSource::Retrograde,
                    ..
                }
            )
        })
        .count()
}

const SINUS_75: &str = r#""sinus_cycle_ms": 800, "av_block": "none", "av_conduction_ms": 160"#;

#[test]
fn bigeminy_puts_a_pvc_after_every_conducted_beat() {
    let mut sim = sim(
        &format!(r#"{SINUS_75}, "pvc_every": 2, "pvc_coupling_ms": 420"#),
        "VVI",
        "",
        "",
    );
    let events = sim.step(20_000);
    let conducted = v_beat_ticks(&events, VOrigin::Conducted);
    let premature = v_beat_ticks(&events, VOrigin::Premature);
    assert!(premature.len() >= 8, "PVC {}", premature.len());
    assert!(conducted.len().abs_diff(premature.len()) <= 1);
    // 連結期は直前の心室の拍から 420 ms
    for pvc in &premature {
        let before = conducted.iter().rev().find(|&&c| c < *pvc).expect("前の拍");
        assert_eq!(pvc - before, 420);
    }
}

#[test]
fn trigeminy_puts_a_pvc_after_every_second_beat() {
    let mut sim = sim(
        &format!(r#"{SINUS_75}, "pvc_every": 3, "pvc_coupling_ms": 420"#),
        "VVI",
        "",
        "",
    );
    let events = sim.step(30_000);
    let conducted = v_beat_ticks(&events, VOrigin::Conducted).len();
    let premature = v_beat_ticks(&events, VOrigin::Premature).len();
    assert!(premature >= 8);
    assert!(
        (conducted as i64 - 2 * premature as i64).abs() <= 2,
        "{conducted} / {premature}"
    );
}

#[test]
fn random_pvcs_follow_the_percent_and_the_case_not_the_seed() {
    let heart = format!(r#"{SINUS_75}, "pvc_percent": 20, "pvc_coupling_ms": 420"#);
    let count = |seed: u64| {
        let mut sim = Sim::new(&scenario(&heart, "VVI", "", ""), seed).expect("読める");
        v_beat_ticks(&sim.step(60_000), VOrigin::Premature).len()
    };
    let first = count(1);
    // 約 75 拍 × 20 % ≒ 13(PVC の後の休止の分だけ少ない)
    assert!((5..=25).contains(&first), "PVC {first}");
    // 並びは症例ごとに決まり、操作の種(プレイごとに変わる)では変わらない
    assert_eq!(first, count(1));
    assert_eq!(first, count(2));
    let mut none = sim(SINUS_75, "VVI", "", "");
    assert!(v_beat_ticks(&none.step(60_000), VOrigin::Premature).is_empty());
}

#[test]
fn pvc_conceals_into_the_av_node_and_makes_a_compensatory_pause() {
    let mut sim = sim(
        &format!(r#"{SINUS_75}, "pvc_every": 4, "pvc_coupling_ms": 420"#),
        "VVI",
        "",
        "",
    );
    let events = sim.step(20_000);
    let premature = v_beat_ticks(&events, VOrigin::Premature);
    let conducted = v_beat_ticks(&events, VOrigin::Conducted);
    let blocked: Vec<u64> = events
        .iter()
        .filter_map(|event| match event {
            Event::AtrialActivation {
                tick,
                av: AvOutcome::Blocked,
                ..
            } => Some(*tick),
            _ => None,
        })
        .collect();
    assert!(!premature.is_empty());
    for pvc in &premature {
        // PVC の直後の P 波は伝わらない
        assert!(
            blocked.iter().any(|&p| p > *pvc && p < pvc + 400),
            "PVC {pvc}"
        );
        // PVC の前後の拍の間隔は洞の周期の 2 倍(代償性の休止)
        let before = conducted.iter().rev().find(|&&c| c < *pvc).expect("前");
        let after = conducted.iter().find(|&&c| c > *pvc).expect("後");
        assert_eq!(after - before, 1600);
    }
}

#[test]
fn vvi_resets_timing_on_a_sensed_pvc() {
    // 完全房室ブロック・補充調律なしで、VVI 40 /分。PVC を感知したら、次の刺激は PVC から 1500 ms
    let mut sim = sim(
        r#""sinus_cycle_ms": 800, "av_block": "complete", "pvc_every": 3, "pvc_coupling_ms": 500"#,
        "VVI",
        "",
        "",
    );
    let events = sim.step(20_000);
    let premature = v_beat_ticks(&events, VOrigin::Premature);
    let paces = v_pace_ticks(&events);
    assert!(!premature.is_empty());
    for pvc in &premature {
        assert!(v_sense_ticks(&events).contains(pvc), "PVC {pvc} を感知");
        let next = paces.iter().find(|&&p| p > *pvc).expect("次の刺激");
        assert_eq!(next - pvc, 1500);
    }
}

#[test]
fn small_pvc_is_undersensed_and_the_pacer_keeps_its_timing() {
    let mut sim = sim(
        r#""sinus_cycle_ms": 800, "av_block": "complete", "pvc_every": 3, "pvc_coupling_ms": 500"#,
        "VVI",
        "",
        r#", "pvc_r_wave_uv": 1500"#,
    );
    let events = sim.step(20_000);
    let premature = v_beat_ticks(&events, VOrigin::Premature);
    let senses = v_sense_ticks(&events);
    let paces = v_pace_ticks(&events);
    assert!(!premature.is_empty());
    for pvc in &premature {
        assert!(!senses.contains(pvc), "PVC {pvc} は感知しない");
        // 前の刺激から 1500 ms で刺激する(PVC の 1000 ms 後)
        let next = paces.iter().find(|&&p| p > *pvc).expect("次の刺激");
        assert_eq!(next - pvc, 1000);
    }
}

#[test]
fn sensing_margin_uses_the_smaller_pvc_wave_only_when_pvcs_occur() {
    let with_pvc = sim(
        r#""sinus_cycle_ms": 800, "av_block": "none", "av_conduction_ms": 160, "pvc_every": 3"#,
        "VVI",
        "",
        r#", "pvc_r_wave_uv": 1500"#,
    );
    assert_eq!(with_pvc.metrics().v.true_wave_uv, 1500);
    // PVC が出ない症例では、PVC の波高を書いても、ふだんの R 波で見る
    let without_pvc = sim(
        r#""sinus_cycle_ms": 800, "av_block": "none", "av_conduction_ms": 160"#,
        "VVI",
        "",
        r#", "pvc_r_wave_uv": 1500"#,
    );
    assert_eq!(without_pvc.metrics().v.true_wave_uv, 8000);
}

/// PMT の起きる設定: 自己の伝導(220 ms)が PV ディレイ(150 ms)より長く、室房伝導 350 ms・PVARP 250 ms
const PMT_HEART: &str = r#""sinus_cycle_ms": 1100, "av_block": "none", "av_conduction_ms": 220, "va_conduction_ms": 350"#;

#[test]
fn antegrade_conduction_blocks_retrograde_conduction_so_pmt_needs_a_trigger() {
    let mut quiet = sim(PMT_HEART, "DDD", "", "");
    let events = quiet.step(20_000);
    // 心房の興奮が房室結節を通っている途中の VP は、逆行性に伝わらない
    assert_eq!(retrograde(&events), 0);
    assert!(v_pace_ticks(&events).len() <= 21);
}

#[test]
fn a_pvc_starts_pmt_and_pvc_response_prevents_it() {
    let heart = format!(r#"{PMT_HEART}, "pvc_every": 4, "pvc_coupling_ms": 450"#);
    let mut pmt = sim(&heart, "DDD", "", "");
    let events = pmt.step(20_000);
    // 心室の拍ごとに逆行性の P 波が戻り、上限レート(120 /分)近くで回り続ける
    assert!(retrograde(&events) >= 25, "逆行 {}", retrograde(&events));

    let mut protected = sim(&heart, "DDD", r#", "pvc_response": true"#, "");
    let events = protected.step(20_000);
    // 逆行性の P 波は PVC の後だけ(PVARP を延ばした中なので追従しない)
    let pvcs = v_beat_ticks(&events, VOrigin::Premature).len();
    assert!(retrograde(&events) > 0, "PVC の後には逆行性の P 波");
    assert!(
        retrograde(&events) <= pvcs,
        "逆行 {} / PVC {pvcs}",
        retrograde(&events)
    );
}

#[test]
fn pvc_response_cannot_end_a_running_pmt_but_pmt_intervention_can() {
    let heart = format!(r#"{PMT_HEART}, "pvc_every": 4, "pvc_coupling_ms": 380"#);
    // PMT の中の PVC は、逆行性の P 波(AS)の後なので PVC と数えない。PVC 応答では止まらない
    let mut sim = sim(&heart, "DDD", "", "");
    sim.step(8000);
    sim.apply(Command::Program(sim_pacemaker::device::ProgramChange {
        pvc_response: Some(true),
        ..Default::default()
    }))
    .expect("変えられる");
    let after = sim.step(10_000);
    assert!(retrograde(&after) >= 15, "逆行 {}", retrograde(&after));

    // PMT の停止: 上限レートの VP が 8 拍続いたら、9 拍目の後の PVARP を延ばして止める
    // 連結期を PMT の周期より長くして、PMT の中では PVC が出ないようにする
    let late = format!(r#"{PMT_HEART}, "pvc_every": 6, "pvc_coupling_ms": 600"#);
    let mut stopped = sim_with_stop(&late, r#", "pmt_intervention": true"#);
    let events = stopped.step(30_000);
    assert!(
        longest_upper_run(&events) <= 9,
        "続いた {}",
        longest_upper_run(&events)
    );
    assert!(longest_upper_run(&events) >= 8, "PMT は起きる");
}

fn sim_with_stop(heart: &str, device: &str) -> Sim {
    sim(heart, "DDD", device, "")
}

/// 上限レート(120 /分 = 500 ms)の間隔で続いた VP の最も長い数
fn longest_upper_run(events: &[Event]) -> usize {
    let paces = v_pace_ticks(events);
    let mut best = 0;
    let mut run = 0;
    for pair in paces.windows(2) {
        if pair[1] - pair[0] <= 520 {
            run += 1;
            best = best.max(run);
        } else {
            run = 0;
        }
    }
    best
}

#[test]
fn pvcs_can_be_turned_on_and_off_while_running() {
    let mut sim = sim(SINUS_75, "VVI", "", "");
    assert!(v_beat_ticks(&sim.step(5000), VOrigin::Premature).is_empty());
    sim.apply(Command::PatchHeart(HeartPatch {
        pvc_every: Some(2),
        pvc_coupling_ms: Some(420),
        ..HeartPatch::default()
    }))
    .expect("変えられる");
    assert!(v_beat_ticks(&sim.step(10_000), VOrigin::Premature).len() >= 4);
    // N 拍ごととランダムは一緒にできない
    assert!(
        sim.apply(Command::PatchHeart(HeartPatch {
            pvc_percent: Some(10),
            ..HeartPatch::default()
        }))
        .is_err()
    );
    sim.apply(Command::PatchHeart(HeartPatch {
        pvc_every: Some(0),
        ..HeartPatch::default()
    }))
    .expect("消せる");
    sim.step(1000);
    assert!(v_beat_ticks(&sim.step(10_000), VOrigin::Premature).is_empty());
}

#[test]
fn scenario_rejects_both_kinds_and_a_coupling_inside_refractory() {
    let both = scenario(
        &format!(r#"{SINUS_75}, "pvc_every": 2, "pvc_percent": 10"#),
        "VVI",
        "",
        "",
    );
    assert!(Sim::new(&both, 1).is_err());
    let short = scenario(
        &format!(r#"{SINUS_75}, "pvc_every": 2, "pvc_coupling_ms": 240"#),
        "VVI",
        "",
        "",
    );
    assert!(Sim::new(&short, 1).is_err());
}
