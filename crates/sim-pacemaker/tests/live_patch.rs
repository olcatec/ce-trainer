//! 走らせたまま心臓とリードを変える(エンジン 0.11.0。バーチャルペースメーカプログラマの心臓のパネル)。

use sim_pacemaker::heart::{AtrialSource, AvOutcome, PaceOutcome, VOrigin};
use sim_pacemaker::scenario::{AvBlock, HeartPatch, LeadPatch};
use sim_pacemaker::{Chamber, Command, Event, Sim};

/// 心室の閾値は 0.4 ms で 0.62 V(基電流 673,076 nA・時値 300・520 Ω)
fn scenario(heart: &str, mode: &str, lower_rate: u32, with_a_lead: bool) -> String {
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
            "overdrive_suppression_ms": 0, "fusion_window_ms": 40, "pseudofusion_window_ms": 40
          }},
          "leads": {{
            {a_lead}
            "v": {{ "rheobase_na": 673076, "chronaxie_us": 300, "capture_band_cv": 0,
                    "r_wave_uv": 8000, "impedance_ohm": 520 }}
          }},
          "device": {{
            "mode": "{mode}", "lower_rate_bpm": {lower_rate}, "v_amplitude_cv": 350,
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

fn sim(heart: &str, mode: &str, lower_rate: u32) -> Sim {
    Sim::new(&scenario(heart, mode, lower_rate, true), 1).expect("シナリオを読める")
}

fn v_beats(events: &[Event], origin: VOrigin) -> usize {
    events
        .iter()
        .filter(|event| {
            matches!(event, Event::Beat { chamber: Chamber::V, origin: Some(o), .. } if *o == origin)
        })
        .count()
}

fn a_beats(events: &[Event]) -> usize {
    events
        .iter()
        .filter(|event| {
            matches!(
                event,
                Event::Beat {
                    chamber: Chamber::A,
                    ..
                }
            )
        })
        .count()
}

fn v_paces(events: &[Event]) -> Vec<PaceOutcome> {
    events
        .iter()
        .filter_map(|event| match event {
            Event::Pace {
                chamber: Chamber::V,
                outcome,
                ..
            } => Some(*outcome),
            _ => None,
        })
        .collect()
}

fn v_senses(events: &[Event]) -> usize {
    events
        .iter()
        .filter(|event| {
            matches!(
                event,
                Event::Sense {
                    chamber: Chamber::V,
                    ..
                }
            )
        })
        .count()
}

fn patch_heart(patch: HeartPatch) -> Command {
    Command::PatchHeart(patch)
}

fn patch_v(patch: LeadPatch) -> Command {
    Command::PatchLead(patch)
}

fn lead(chamber: Chamber) -> LeadPatch {
    LeadPatch {
        chamber,
        rheobase_na: None,
        chronaxie_us: None,
        impedance_ohm: None,
        p_wave_uv: None,
        r_wave_uv: None,
        t_wave_uv: None,
        far_field_uv: None,
        far_field_delay_ms: None,
        crosstalk_uv: None,
        intermittent_failure_percent: None,
        pvc_r_wave_uv: None,
    }
}

#[test]
fn complete_block_to_normal_conduction_conducts_from_next_p_wave() {
    let mut sim = sim(
        r#""sinus_cycle_ms": 800, "av_block": "complete", "escape_cycle_ms": 1500"#,
        "VVI",
        30,
    );
    let before = sim.step(8000);
    assert_eq!(v_beats(&before, VOrigin::Conducted), 0);
    assert!(v_beats(&before, VOrigin::Escape) >= 4);
    sim.apply(patch_heart(HeartPatch {
        av_block: Some(AvBlock::None),
        av_conduction_ms: Some(160),
        ..HeartPatch::default()
    }))
    .expect("変えられる");
    let after = sim.step(8000);
    // 洞結節 75 /分がそのまま伝わる(8 秒で 9〜10 拍)
    assert!(v_beats(&after, VOrigin::Conducted) >= 9);
    assert_eq!(v_beats(&after, VOrigin::Escape), 0);
}

#[test]
fn second_degree_block_switches_between_2to1_and_wenckebach() {
    let mut sim = sim(
        r#""sinus_cycle_ms": 800, "av_block": "mobitz2", "block_every": 2, "av_conduction_ms": 160"#,
        "VVI",
        30,
    );
    let two_to_one = sim.step(16_000);
    let atrial = a_beats(&two_to_one);
    let conducted = v_beats(&two_to_one, VOrigin::Conducted);
    assert!(atrial >= 19, "心房 {atrial}");
    assert!(
        conducted.abs_diff(atrial / 2) <= 1,
        "2:1 {conducted}/{atrial}"
    );

    sim.apply(patch_heart(HeartPatch {
        av_block: Some(AvBlock::Wenckebach),
        block_every: Some(4),
        wenckebach_increment_ms: Some(60),
        ..HeartPatch::default()
    }))
    .expect("変えられる");
    let wenckebach = sim.step(16_000);
    let atrial = a_beats(&wenckebach);
    let conducted = v_beats(&wenckebach, VOrigin::Conducted);
    // 4 拍に 1 拍が抜ける
    assert!(
        conducted.abs_diff(atrial * 3 / 4) <= 1,
        "4:3 {conducted}/{atrial}"
    );
}

#[test]
fn raising_threshold_above_output_loses_capture_and_lowering_restores_it() {
    let mut sim = sim(
        r#""sinus_cycle_ms": 800, "av_block": "complete""#,
        "VVI",
        60,
    );
    assert!(
        v_paces(&sim.step(5000))
            .iter()
            .all(|o| *o == PaceOutcome::Capture)
    );
    // 基電流を 10 倍にすると、閾値は約 6.2 V で出力 3.5 V を超える
    sim.apply(patch_v(LeadPatch {
        rheobase_na: Some(6_730_760),
        ..lead(Chamber::V)
    }))
    .expect("変えられる");
    let lost = v_paces(&sim.step(5000));
    assert!(!lost.is_empty());
    assert!(
        lost.iter()
            .all(|o| *o == PaceOutcome::NoCaptureSubthreshold)
    );
    sim.apply(patch_v(LeadPatch {
        rheobase_na: Some(673_076),
        ..lead(Chamber::V)
    }))
    .expect("戻せる");
    assert!(
        v_paces(&sim.step(5000))
            .iter()
            .all(|o| *o == PaceOutcome::Capture)
    );
}

#[test]
fn t_wave_oversensing_appears_and_disappears() {
    let mut sim = sim(
        r#""sinus_cycle_ms": 800, "av_block": "complete""#,
        "VVI",
        60,
    );
    let clean = sim.step(5000);
    assert_eq!(v_senses(&clean), 0);
    sim.apply(patch_v(LeadPatch {
        t_wave_uv: Some(3000),
        ..lead(Chamber::V)
    }))
    .expect("変えられる");
    assert!(v_senses(&sim.step(5000)) > 0);
    sim.apply(patch_v(LeadPatch {
        t_wave_uv: Some(0),
        ..lead(Chamber::V)
    }))
    .expect("消せる");
    let _ = sim.step(1000);
    assert_eq!(v_senses(&sim.step(5000)), 0);
}

#[test]
fn escape_rhythm_can_be_removed_with_zero() {
    let mut sim = sim(
        r#""sinus_cycle_ms": 800, "av_block": "complete", "escape_cycle_ms": 1500"#,
        "VVI",
        30,
    );
    assert!(v_beats(&sim.step(6000), VOrigin::Escape) >= 3);
    sim.apply(patch_heart(HeartPatch {
        escape_cycle_ms: Some(0),
        va_conduction_ms: Some(0),
        ..HeartPatch::default()
    }))
    .expect("0 はなし");
    let after = sim.step(6000);
    assert_eq!(v_beats(&after, VOrigin::Escape), 0);
}

#[test]
fn longer_ventricular_refractory_period_blocks_early_pacing_capture() {
    // 心室の不応期を延ばすと、自己の拍の直後の刺激は不応期で捕捉しない
    let mut sim = sim(
        r#""sinus_cycle_ms": 800, "av_block": "none", "av_conduction_ms": 160"#,
        "VOO",
        70,
    );
    let short = v_paces(&sim.step(10_000));
    sim.apply(patch_heart(HeartPatch {
        v_erp_ms: Some(500),
        ..HeartPatch::default()
    }))
    .expect("変えられる");
    let long = v_paces(&sim.step(10_000));
    let refractory = |paces: &[PaceOutcome]| {
        paces
            .iter()
            .filter(|o| **o == PaceOutcome::NoCaptureRefractory)
            .count()
    };
    assert!(refractory(&long) > refractory(&short));
}

#[test]
fn patch_lead_rejects_missing_atrial_lead_and_out_of_range_values() {
    let mut sim = Sim::new(
        &scenario(
            r#""sinus_cycle_ms": 800, "av_block": "complete""#,
            "VVI",
            60,
            false,
        ),
        1,
    )
    .expect("シナリオを読める");
    assert!(
        sim.apply(patch_v(LeadPatch {
            p_wave_uv: Some(1000),
            ..lead(Chamber::A)
        }))
        .is_err()
    );
    assert!(
        sim.apply(patch_v(LeadPatch {
            impedance_ohm: Some(10),
            ..lead(Chamber::V)
        }))
        .is_err()
    );
    assert!(
        sim.apply(patch_heart(HeartPatch {
            block_every: Some(1),
            ..HeartPatch::default()
        }))
        .is_err()
    );
}

#[test]
fn patch_commands_parse_from_json() {
    let mut sim = sim(
        r#""sinus_cycle_ms": 800, "av_block": "complete""#,
        "DDD",
        60,
    );
    sim.apply_json(
        r#"{"type":"patch_heart","av_block":"wenckebach","block_every":3,"av_conduction_ms":200}"#,
    )
    .expect("patch_heart");
    sim.apply_json(r#"{"type":"patch_lead","chamber":"a","p_wave_uv":400,"far_field_uv":0}"#)
        .expect("patch_lead");
    assert!(
        sim.apply_json(r#"{"type":"patch_lead","chamber":"v","unknown":1}"#)
            .is_err()
    );
}

/// 心房の興奮の行方(エンジン 0.11.0): 伝わるときは心室へ着く刻み、完全房室ブロックでは止まる
#[test]
fn atrial_activation_reports_av_outcome() {
    let mut sim = sim(
        r#""sinus_cycle_ms": 800, "av_block": "none", "av_conduction_ms": 160, "escape_cycle_ms": 1500"#,
        "VVI",
        30,
    );
    let activations = |events: &[Event]| -> Vec<(u64, AtrialSource, AvOutcome, Option<u64>)> {
        events
            .iter()
            .filter_map(|event| match event {
                Event::AtrialActivation {
                    tick,
                    source,
                    av,
                    av_due,
                } => Some((*tick, *source, *av, *av_due)),
                _ => None,
            })
            .collect()
    };
    let before = sim.step(8000);
    let conducted = activations(&before);
    assert_eq!(conducted.len(), a_beats(&before));
    for (tick, source, av, due) in conducted {
        assert_eq!(source, AtrialSource::Sinus);
        assert_eq!(av, AvOutcome::Conducted);
        assert_eq!(due.map(|due| due - tick), Some(160));
    }
    sim.apply(patch_heart(HeartPatch {
        av_block: Some(AvBlock::Complete),
        ..HeartPatch::default()
    }))
    .expect("変えられる");
    let after = activations(&sim.step(8000));
    assert!(after.len() >= 8);
    assert!(
        after
            .iter()
            .all(|&(_, _, av, due)| av == AvOutcome::Blocked && due.is_none())
    );
}

/// 変えた後の組み合わせも、シナリオを読むときと同じ決まりで確かめる(レビューの直し)
#[test]
fn patch_heart_rejects_invalid_combinations() {
    // 伝導時間の無い完全房室ブロックから、伝導時間を書かずに伝導ありにはできない
    let mut sim = sim(
        r#""sinus_cycle_ms": 800, "av_block": "complete", "escape_cycle_ms": 1500"#,
        "DDD",
        60,
    );
    assert!(
        sim.apply(patch_heart(HeartPatch {
            av_block: Some(AvBlock::None),
            ..HeartPatch::default()
        }))
        .is_err()
    );
    assert!(
        sim.apply(patch_heart(HeartPatch {
            av_block: Some(AvBlock::None),
            av_conduction_ms: Some(160),
            ..HeartPatch::default()
        }))
        .is_ok()
    );
    // 2 度房室ブロックには数えが要る
    assert!(
        sim.apply(patch_heart(HeartPatch {
            av_block: Some(AvBlock::Mobitz2),
            ..HeartPatch::default()
        }))
        .is_err()
    );
    // 補充調律の周期は、心室の不応期より長くなければならない(不応期を延ばす側でも)
    assert!(
        sim.apply(patch_heart(HeartPatch {
            v_erp_ms: Some(500),
            escape_cycle_ms: Some(400),
            ..HeartPatch::default()
        }))
        .is_err()
    );
    assert!(
        sim.apply(patch_heart(HeartPatch {
            escape_cycle_ms: Some(0),
            v_erp_ms: Some(500),
            ..HeartPatch::default()
        }))
        .is_ok()
    );
}

/// その部屋のリードが拾わない信号は受け付けない
#[test]
fn patch_lead_rejects_signals_of_the_other_chamber() {
    let mut sim = sim(
        r#""sinus_cycle_ms": 800, "av_block": "complete""#,
        "DDD",
        60,
    );
    for patch in [
        LeadPatch {
            t_wave_uv: Some(1000),
            ..lead(Chamber::A)
        },
        LeadPatch {
            crosstalk_uv: Some(1000),
            ..lead(Chamber::A)
        },
        LeadPatch {
            r_wave_uv: Some(1000),
            ..lead(Chamber::A)
        },
        LeadPatch {
            far_field_uv: Some(1000),
            ..lead(Chamber::V)
        },
        LeadPatch {
            p_wave_uv: Some(1000),
            ..lead(Chamber::V)
        },
    ] {
        assert!(sim.apply(patch_v(patch)).is_err(), "{patch:?}");
    }
    assert!(
        sim.apply(patch_v(LeadPatch {
            t_wave_uv: Some(1000),
            crosstalk_uv: Some(0),
            ..lead(Chamber::V)
        }))
        .is_ok()
    );
}
