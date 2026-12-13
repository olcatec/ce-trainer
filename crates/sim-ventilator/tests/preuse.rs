//! 始業点検の課題(docs/models/ventilator.md「始業点検の課題」): テスト肺をつなぎ、Y ピースをふさいでリークテスト、
//! 回路を外して低圧のアラーム、テスト肺での換気を確かめる。仕込んだ不具合(回路のリーク)を点検で見つけて直す。

mod common;

use common::*;
use serde_json::{Value, json};
use sim_ventilator::bedside::{BedsideResult, Status};
use sim_ventilator::machine::alarm::AlarmKind;
use sim_ventilator::machine::maneuver::InspHoldResult;
use sim_ventilator::{Event, Sim, SimError};

/// テスト肺(20 mL/cmH2O・20 cmH2O/(L/s))。`leak` を書くと、吸気の枝の接続がゆるい(回路のリーク)
fn test_lung(settings: Value, leak: Option<u32>) -> Value {
    let mut circuit = json!({ "cc_ulpc": 1500, "rexv_cres": 200 });
    if let Some(k_clpm) = leak {
        set(&mut circuit, "/leak", json!({ "k_clpm": k_clpm }));
        set(&mut circuit, "/leak_site", "insp_limb");
    }
    json!({
        "id": "vd-903", "version": 1, "sim": "ventilator", "kind": "drill",
        "debrief": { "diagnosis": "テスト用", "explanation": "テスト用", "exam_note": "テスト用" },
        "exam_topics": ["rt3-abg"],
        "patient": { "kind": "test_lung", "compliance_ulpc": 20000, "resistance_cres": 2000 },
        "circuit": circuit,
        "machine": { "settings": settings, "alarm_limits": { "paw_high_ccm": 4000 } }
    })
}

/// Y ピースをふさいで、圧規定(20 cmH2O)で吸気ホールドを 3 秒。圧の下がり(揺れの幅)・入れた量・プラトー圧
fn leak_test(sim: &mut Sim) -> InspHoldResult {
    command(sim, r#"{"type":"occlude_y","occluded":true}"#);
    run_to_breath_start(sim);
    run_to_breath_start(sim);
    command(sim, r#"{"type":"insp_hold","pressed":true}"#);
    let mut events = sim.step(4000).expect("数値の異常");
    command(sim, r#"{"type":"insp_hold","pressed":false}"#);
    events.extend(sim.step(20).expect("数値の異常"));
    command(sim, r#"{"type":"occlude_y","occluded":false}"#);
    events
        .into_iter()
        .find_map(|event| match event {
            Event::InspHoldResult { result, .. } => Some(result),
            _ => None,
        })
        .expect("吸気ホールドの結果")
}

const PCV: &str =
    r#"{ "mode": "PCV", "pinsp_ccm": 2000, "rate_bpm": 12, "ti_ms": 1000, "peep_ccm": 500 }"#;

/// リークテスト: リークが無ければ圧が保たれ、回路のコンプライアンス(入れた量 ÷ 圧の上がり)が症例の値に合う。
/// 回路のリークを仕込むと圧が下がって落ちる。点検で吸気の枝のゆるみを見つけ、直すと通る
#[test]
fn leak_test_finds_the_planted_leak() {
    let settings: Value = serde_json::from_str(PCV).expect("JSON");
    let mut good = sim(&test_lung(settings.clone(), None));
    let tight = leak_test(&mut good);
    let mut bad = sim(&test_lung(settings, Some(100)));
    let leaky = leak_test(&mut bad);
    let cc =
        |r: &InspHoldResult| f64::from(r.delivered_ml) / (f64::from(r.pplat_ccm - 500) / 100.0);
    println!(
        "リークテスト: リークなし 圧の下がり {:.2} cmH2O・プラトー圧 {:.2}・入れた量 {} mL・回路のコンプライアンス {:.2} mL/cmH2O・印 {}\
         / リーク k 1 L/min 圧の下がり {:.2}・プラトー圧 {:.2}・印 {}",
        f64::from(tight.swing_ccm) / 100.0,
        f64::from(tight.pplat_ccm) / 100.0,
        tight.delivered_ml,
        cc(&tight),
        tight.unstable,
        f64::from(leaky.swing_ccm) / 100.0,
        f64::from(leaky.pplat_ccm) / 100.0,
        leaky.unstable
    );
    assert!(tight.swing_ccm < 20 && !tight.unstable);
    assert!((cc(&tight) - 1.5).abs() < 0.2, "{}", cc(&tight));
    assert!(leaky.swing_ccm >= 300 && leaky.unstable);

    // 点検: 吸気の枝がゆるい。ほかは異常なし。患者の側の箇所は、テスト肺には無い
    let inspect = |sim: &mut Sim, site: &str| {
        command(sim, &format!(r#"{{"type":"inspect","site":"{site}"}}"#));
        loop {
            for event in sim.step(1000).expect("数値の異常") {
                if let Event::BedsideResult {
                    result: BedsideResult::Inspect { status, .. },
                    ..
                } = event
                {
                    return status;
                }
            }
        }
    };
    assert_eq!(inspect(&mut bad, "exp_limb"), Status::Normal);
    assert_eq!(inspect(&mut bad, "insp_limb"), Status::Loose);
    assert!(matches!(
        bad.apply_json(r#"{"type":"inspect","site":"cuff_pilot"}"#),
        Err(SimError::Command(_))
    ));
    assert!(matches!(
        bad.apply_json(r#"{"type":"suction"}"#),
        Err(SimError::Command(_))
    ));
    command(&mut bad, r#"{"type":"fix","site":"insp_limb"}"#);
    bad.step(11_000).expect("数値の異常");
    assert_eq!(inspect(&mut bad, "insp_limb"), Status::Normal);
    let fixed = leak_test(&mut bad);
    println!(
        "直した後: 圧の下がり {:.2} cmH2O",
        f64::from(fixed.swing_ccm) / 100.0
    );
    assert!(fixed.swing_ccm < 20 && !fixed.unstable);
}

/// アラームの作動: ふさぐと気道内圧の上限(量規定)、外すと気道内圧の下限と分時換気量の下限が鳴る。
/// テスト肺での換気: 設定の 1 回換気量・回数・PEEP と実測が合う
#[test]
fn alarms_and_ventilation_on_the_test_lung() {
    let settings =
        json!({ "mode": "VCV", "vt_ml": 500, "rate_bpm": 12, "ti_ms": 1000, "peep_ccm": 500 });
    let mut sim = sim(&test_lung(settings, None));
    let breath = last_breath_measure(&mut sim);
    let trend = sim.view().trend.expect("トレンド");
    println!(
        "テスト肺(VCV 500 mL・12 /分・PEEP 5): 吸気の量 {}・呼気の量 {}・ピーク圧 {:.1}・PEEP {:.2}・回数 {}・分時換気量 {}",
        breath.vti_ml,
        breath.vte_ml,
        f64::from(breath.peak_ccm) / 100.0,
        f64::from(breath.peep_ccm) / 100.0,
        trend.rate_total_bpm,
        trend.minute_volume_mlpm
    );
    assert!((480..=520).contains(&breath.vte_ml), "{}", breath.vte_ml);
    assert!((breath.peep_ccm - 500).abs() <= 20);
    assert_eq!(trend.rate_total_bpm, 12);
    // ピーク圧 ≈ PEEP + 1 回換気量 ÷ 20 + 抵抗 20 × 流量 0.5 L/s = 5 + 25 + 10
    assert!(
        (3800..=4200).contains(&breath.peak_ccm),
        "{}",
        breath.peak_ccm
    );

    command(&mut sim, r#"{"type":"occlude_y","occluded":true}"#);
    let events = sim.step(15_000).expect("数値の異常");
    let started: Vec<AlarmKind> = alarm_log(&events)
        .into_iter()
        .filter(|(_, _, on)| *on)
        .map(|(_, kind, _)| kind)
        .collect();
    println!("ふさいだ 15 秒: 鳴り始めたアラーム {started:?}");
    assert!(started.contains(&AlarmKind::PawHigh));
    command(&mut sim, r#"{"type":"occlude_y","occluded":false}"#);
    sim.step(30_000).expect("数値の異常");

    command(&mut sim, r#"{"type":"set_circuit","connected":false}"#);
    assert!(!sim.view().circuit_connected);
    let events = sim.step(40_000).expect("数値の異常");
    let started: Vec<AlarmKind> = alarm_log(&events)
        .into_iter()
        .filter(|(_, _, on)| *on)
        .map(|(_, kind, _)| kind)
        .collect();
    println!("外した 40 秒: 鳴り始めたアラーム {started:?}");
    assert!(started.contains(&AlarmKind::PawLow));
    assert!(started.contains(&AlarmKind::MvLow));
    command(&mut sim, r#"{"type":"set_circuit","connected":true}"#);
    let metrics = sim.metrics();
    let actions: Vec<_> = metrics.bedside.actions.iter().map(|a| a.action).collect();
    println!("行った操作: {actions:?}");
    assert_eq!(actions.len(), 4);
}

/// 始業点検の操作は、テスト肺の症例だけ。テスト肺の症例には、患者の側の項目と出来事を書けない
#[test]
fn preuse_commands_and_scenario_checks() {
    let mut patient = sim(&fixture("normal"));
    for json in [
        r#"{"type":"occlude_y","occluded":true}"#,
        r#"{"type":"set_circuit","connected":false}"#,
    ] {
        assert!(matches!(
            patient.apply_json(json),
            Err(SimError::Command(_))
        ));
    }
    let settings: Value = serde_json::from_str(PCV).expect("JSON");
    let mut broken = test_lung(settings.clone(), None);
    set(&mut broken, "/patient/height_cm", 170);
    assert!(sim_ventilator::Sim::new(&broken.to_string(), 1).is_err());
    let mut broken = test_lung(settings.clone(), None);
    set(
        &mut broken,
        "/airway",
        json!({ "rin_cres": 100, "rex_cres": 100 }),
    );
    assert!(sim_ventilator::Sim::new(&broken.to_string(), 1).is_err());
    let mut broken = test_lung(settings, None);
    broken = with_events(
        broken,
        json!([{ "id": "s", "trigger": { "type": "initial" }, "change": { "type": "secretions", "deff_dmm": 60 } }]),
    );
    assert!(sim_ventilator::Sim::new(&broken.to_string(), 1).is_err());
}

fn last_breath_measure(sim: &mut Sim) -> sim_ventilator::machine::measure::BreathMeasure {
    let mut last = None;
    for _ in 0..3 {
        for (_, _, measure) in breath_ends(&run_to_breath_start(sim)) {
            last = Some(measure);
        }
    }
    last.expect("呼吸")
}
