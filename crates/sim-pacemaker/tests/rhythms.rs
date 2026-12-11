//! 症例を作るための心臓のモデル: 2 度房室ブロック・心房細動・洞停止・逆行性伝導(PMT)・
//! T 波と遠隔 R 波のオーバーセンシング・活動に反応する洞結節。

use sim_pacemaker::heart::{PaceOutcome, VOrigin};
use sim_pacemaker::{Chamber, Command, Event, Sim};

fn scenario(heart: &str, leads: &str, device: &str) -> String {
    format!(
        r#"{{
          "id": "pm-995", "version": 1, "sim": "pacemaker",
          "debrief": {{ "diagnosis": "テスト", "explanation": "テスト" }},
          "heart": {{
            "a_erp_ms": 200, "v_erp_ms": 250, "overdrive_suppression_ms": 1000,
            "fusion_window_ms": 40, "pseudofusion_window_ms": 40, {heart}
          }},
          "leads": {{
            "a": {{ "rheobase_na": 1041666, "chronaxie_us": 300, "capture_band_cv": 0,
                    "p_wave_uv": 2500, "impedance_ohm": 480 {leads_a} }},
            "v": {{ "rheobase_na": 673076, "chronaxie_us": 300, "capture_band_cv": 0,
                    "r_wave_uv": 8000, "impedance_ohm": 520 {leads_v} }}
          }},
          "device": {{
            "v_amplitude_cv": 350, "v_pulse_width_us": 400,
            "v_sensitivity_uv": 2000, "vrp_ms": 300, "v_blank_ms": 30, "upper_rate_bpm": 130,
            {device}
          }},
          "rubric": {{
            "version": 1, "threshold_tolerance_cv": 0, "max_pause_ms": 3000,
            "safety_margin_percent": [200, 300]
          }}
        }}"#,
        leads_a = leads.split('|').next().unwrap_or(""),
        leads_v = leads.split('|').nth(1).unwrap_or(""),
    )
}

fn sim(heart: &str, leads: &str, device: &str) -> Sim {
    Sim::new(&scenario(heart, leads, device), 7).expect("シナリオを読める")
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

fn a_beats(events: &[Event]) -> Vec<u64> {
    events
        .iter()
        .filter_map(|event| match event {
            Event::Beat {
                tick,
                chamber: Chamber::A,
                ..
            } => Some(*tick),
            _ => None,
        })
        .collect()
}

fn v_senses(events: &[Event]) -> Vec<(u64, bool)> {
    events
        .iter()
        .filter_map(|event| match event {
            Event::Sense {
                tick,
                chamber: Chamber::V,
                refractory,
            } => Some((*tick, *refractory)),
            _ => None,
        })
        .collect()
}

/// 2:1 房室ブロック: 心房 2 つに 1 つだけ心室へ伝わる
#[test]
fn two_to_one_av_block() {
    let mut sim = sim(
        r#""sinus_cycle_ms": 600, "av_block": "mobitz2", "block_every": 2, "av_conduction_ms": 200, "escape_cycle_ms": 2000"#,
        "|",
        r#""mode": "VVI", "lower_rate_bpm": 40"#,
    );
    let events = sim.step(6000);
    let conducted: Vec<_> = v_beats(&events)
        .into_iter()
        .filter(|&(_, origin)| origin == VOrigin::Conducted)
        .map(|(tick, _)| tick)
        .collect();
    assert!(conducted.len() >= 4);
    // 伝わる間隔は心房の周期の 2 倍(1200 ms)
    assert!(conducted.windows(2).all(|pair| pair[1] - pair[0] == 1200));
}

/// Wenckebach: 伝導時間が延びていき、4 つ目が伝わらない(4:3)
#[test]
fn wenckebach_prolongs_then_drops() {
    let mut sim = sim(
        r#""sinus_cycle_ms": 800, "av_block": "wenckebach", "block_every": 4, "av_conduction_ms": 200,
           "wenckebach_increment_ms": 80, "escape_cycle_ms": 2500"#,
        "|",
        r#""mode": "VVI", "lower_rate_bpm": 30"#,
    );
    let events = sim.step(6000);
    let atria = a_beats(&events);
    let conducted: Vec<_> = v_beats(&events)
        .into_iter()
        .filter(|&(_, origin)| origin == VOrigin::Conducted)
        .map(|(tick, _)| tick)
        .collect();
    // 心房から心室までの時間: 200 → 280 → 360、そして 1 つ抜ける
    let delays: Vec<_> = conducted
        .iter()
        .filter_map(|&v| atria.iter().rev().find(|&&a| a < v).map(|&a| v - a))
        .collect();
    assert_eq!(delays[..3], [200, 280, 360]);
    assert_eq!(delays[3], 200);
}

/// 心房細動: f 波は速く不規則で、心室への伝導は房室結節の不応期で間引かれ不規則になる
#[test]
fn atrial_fibrillation_gives_irregular_slow_ventricular_rhythm() {
    let mut sim = sim(
        r#""sinus_cycle_ms": 800, "atrial_rhythm": "af", "af_cycle_ms": [140, 220],
           "av_block": "none", "av_conduction_ms": 120, "av_node_erp_ms": 1000"#,
        "|",
        r#""mode": "VVI", "lower_rate_bpm": 40"#,
    );
    let events = sim.step(20_000);
    let atria = a_beats(&events);
    assert!(atria.len() > 80, "f 波は 1 分あたり 300 以上");
    let conducted: Vec<_> = v_beats(&events).into_iter().map(|(tick, _)| tick).collect();
    let intervals: Vec<_> = conducted.windows(2).map(|pair| pair[1] - pair[0]).collect();
    let (min, max) = (intervals.iter().min(), intervals.iter().max());
    assert!(min.is_some_and(|&m| m >= 1000));
    assert!(max > min, "心室の間隔が不規則");
}

/// 洞停止: 洞結節が 5 拍ごとに 3 秒止まり、その間にペースメーカーが刺激する
#[test]
fn sinus_pauses_are_paced() {
    let mut sim = sim(
        r#""sinus_cycle_ms": 800, "sinus_pause_every": 5, "sinus_pause_ms": 3000,
           "av_block": "none", "av_conduction_ms": 160"#,
        "|",
        r#""mode": "AAI", "lower_rate_bpm": 60"#,
    );
    let events = sim.step(12_000);
    let atrial_paces = events
        .iter()
        .filter(|event| {
            matches!(
                event,
                Event::Pace {
                    chamber: Chamber::A,
                    ..
                }
            )
        })
        .count();
    assert!(atrial_paces >= 2);
}

/// 逆行性伝導と PVARP: 心室の刺激の後の逆行性の P 波を追従すると、上限レートで回り続ける(PMT)。
/// PVARP を逆行性伝導より長くすると止まる
#[test]
fn retrograde_conduction_causes_pmt_and_pvarp_stops_it() {
    let heart = r#""sinus_cycle_ms": 1200, "av_block": "complete", "va_conduction_ms": 300, "escape_cycle_ms": 2000"#;
    let mut pmt = sim(
        heart,
        "|",
        r#""mode": "DDD", "lower_rate_bpm": 60, "pvarp_ms": 250, "pv_delay_ms": 150"#,
    );
    let events = pmt.step(10_000);
    let paces: Vec<_> = events
        .iter()
        .filter_map(|event| match event {
            Event::Pace {
                tick,
                chamber: Chamber::V,
                outcome: PaceOutcome::Capture,
                ..
            } => Some(*tick),
            _ => None,
        })
        .collect();
    let late: Vec<_> = paces.into_iter().filter(|&t| t > 5000).collect();
    // 上限レート 130 回/分(461 ms)で回る
    assert!(late.windows(2).all(|pair| pair[1] - pair[0] <= 470));

    let mut fixed = sim(
        heart,
        "|",
        r#""mode": "DDD", "lower_rate_bpm": 60, "pvarp_ms": 350, "pv_delay_ms": 150"#,
    );
    let events = fixed.step(10_000);
    let fast = events
        .iter()
        .filter_map(|event| match event {
            Event::Pace {
                tick,
                chamber: Chamber::V,
                ..
            } => Some(*tick),
            _ => None,
        })
        .collect::<Vec<_>>()
        .windows(2)
        .filter(|pair| pair[1] - pair[0] < 600)
        .count();
    assert_eq!(fast, 0);
}

/// T 波のオーバーセンシング: VRP の後の T 波を感知して、刺激が遅れる。感度を下げる(mV を上げる)と直る
#[test]
fn t_wave_oversensing_delays_pacing() {
    let heart = r#""sinus_cycle_ms": 800, "av_block": "complete""#;
    let mut over = sim(
        heart,
        r#"|, "t_wave_uv": 3000"#,
        r#""mode": "VVI", "lower_rate_bpm": 60"#,
    );
    let events = over.step(6000);
    let senses = v_senses(&events);
    assert!(!senses.is_empty());
    assert!(senses.iter().all(|&(_, refractory)| !refractory));
    over.apply(Command::Program(sim_pacemaker::device::ProgramChange {
        v_sensitivity_uv: Some(4000),
        ..Default::default()
    }))
    .expect("設定を変えられる");
    let events = over.step(6000);
    assert!(v_senses(&events).is_empty());
}

/// 遠隔 R 波を PVAB の後に心房で拾うと、平均の心房のレートが速く数えられ、不適切にモードスイッチする
#[test]
fn far_field_r_wave_causes_inappropriate_mode_switch() {
    let heart = r#""sinus_cycle_ms": 600, "av_block": "complete""#;
    let switches = |events: &[Event]| {
        events
            .iter()
            .any(|event| matches!(event, Event::ModeSwitch { active: true, .. }))
    };
    let mut over = sim(
        heart,
        r#", "far_field_uv": 1500, "far_field_delay_ms": 120|"#,
        r#""mode": "DDD", "lower_rate_bpm": 60, "a_sensitivity_uv": 500, "pvarp_ms": 200"#,
    );
    assert!(switches(&over.step(8000)));
    // 既定の PVAB(100 ms)の中で拾う遠隔 R 波は、何も感知しない
    let mut blanked = sim(
        heart,
        r#", "far_field_uv": 1500|"#,
        r#""mode": "DDD", "lower_rate_bpm": 60, "a_sensitivity_uv": 500, "pvarp_ms": 200"#,
    );
    assert!(!switches(&blanked.step(8000)));
    // PVAB を延ばすと拾わなくなる(実機の第一の対処)
    let mut longer = sim(
        heart,
        r#", "far_field_uv": 1500, "far_field_delay_ms": 120|"#,
        r#""mode": "DDD", "lower_rate_bpm": 60, "a_sensitivity_uv": 500, "pvarp_ms": 200, "pvab_ms": 150"#,
    );
    assert!(!switches(&longer.step(8000)));
    let mut clean = sim(
        heart,
        "|",
        r#""mode": "DDD", "lower_rate_bpm": 60, "a_sensitivity_uv": 500, "pvarp_ms": 200"#,
    );
    let events = clean.step(8000);
    assert!(
        !events
            .iter()
            .any(|event| matches!(event, Event::ModeSwitch { .. }))
    );
}

/// PVAB は 10〜300 ms で、PVARP より長くはできない
#[test]
fn pvab_is_programmable_within_pvarp() {
    let mut sim = sim(
        r#""sinus_cycle_ms": 800, "av_block": "complete""#,
        "|",
        r#""mode": "DDD", "lower_rate_bpm": 60, "pvarp_ms": 250"#,
    );
    let program = |pvab: u32| {
        Command::Program(sim_pacemaker::device::ProgramChange {
            pvab_ms: Some(pvab),
            ..Default::default()
        })
    };
    assert!(sim.apply(program(150)).is_ok());
    assert_eq!(sim.view().permanent.pvab_ms, 150);
    assert!(sim.apply(program(5)).is_err());
    assert!(sim.apply(program(260)).is_err());
}

/// 洞結節が活動に反応する設定なら、速歩で心房のレートが上がる。無ければ上がらない(変時性不全)
#[test]
fn sinus_responds_to_activity_only_when_configured() {
    let rate = |heart: &str| {
        let mut sim = sim(heart, "|", r#""mode": "DDD", "lower_rate_bpm": 60"#);
        sim.apply(Command::SetActivity { level: 2 })
            .expect("活動を変えられる");
        let events = sim.step(10_000);
        a_beats(&events).len()
    };
    let competent = rate(
        r#""sinus_cycle_ms": 900, "sinus_cycle_active_ms": 450, "av_block": "none", "av_conduction_ms": 160"#,
    );
    let incompetent = rate(r#""sinus_cycle_ms": 900, "av_block": "none", "av_conduction_ms": 160"#);
    assert!(competent >= 20);
    assert!(incompetent <= 12);
}
