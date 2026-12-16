//! 患者の様子と動脈圧の S/D(docs/specs/ventilator-screen.md「コアに足すもの」)。
//! 状態を増やさない表示の値なので、状態のハッシュが変わらないことも確かめる。

mod common;

use common::*;
use serde_json::json;
use sim_ventilator::appearance::{Consciousness, Interface};

/// 吸気努力の無い症例(筋弛緩・深い鎮静)は、努力 0・深い鎮静・気管チューブ
#[test]
fn passive_patient_is_deeply_sedated() {
    let mut sim = sim(&fixture("normal"));
    sim.step(5_000).expect("数値の異常");
    let view = sim.view();
    let patient = view.patient.expect("患者の様子");
    assert_eq!(patient.interface, Interface::Tube);
    assert_eq!(patient.consciousness, Consciousness::Deep);
    assert_eq!(patient.effort, 0);
    assert_eq!(patient.agitation, 0);
    let monitor = view.monitor.expect("モニター");
    assert!(monitor.sbp_mmhg > monitor.map_mmhg && monitor.map_mmhg > monitor.dbp_mmhg);
    // 開始の状態は、既定の脈圧 50 で平均血圧 + 33 / − 17
    assert_eq!(monitor.sbp_mmhg - monitor.map_mmhg, 33);
    assert_eq!(monitor.map_mmhg - monitor.dbp_mmhg, 17);
}

/// 自発呼吸の症例は覚醒・努力ふつう。努力を強めると、呼吸補助筋と発汗が出る
#[test]
fn effort_strength_shows_on_patient() {
    let mut calm = fixture("effort-psv");
    set(&mut calm, "/effort/pmus1_ccm", 600);
    let mut sim = sim(&calm);
    sim.step(10_000).expect("数値の異常");
    let patient = sim.view().patient.expect("患者の様子");
    assert_eq!(patient.consciousness, Consciousness::Awake);
    assert_eq!(patient.effort, 1);
    assert!(!patient.accessory);

    let mut strong = fixture("effort-psv");
    set(&mut strong, "/effort/pmus1_ccm", 2000);
    let mut sim = common::sim(&strong);
    sim.step(10_000).expect("数値の異常");
    let patient = sim.view().patient.expect("患者の様子");
    assert_eq!(patient.effort, 3);
    assert!(patient.accessory);
    assert!(patient.sweating >= 1);
}

/// 浅い鎮静では、駆動が高くても不穏にならない
#[test]
fn sedation_hides_agitation() {
    let mut scenario = fixture("effort-psv");
    set(&mut scenario, "/drive/sigma_pct", 50);
    let mut sim = sim(&scenario);
    sim.step(10_000).expect("数値の異常");
    let patient = sim.view().patient.expect("患者の様子");
    assert_eq!(patient.consciousness, Consciousness::Light);
    assert_eq!(patient.agitation, 0);
}

/// NPPV はマスク。マスクの縁の漏れを大きくすると、漏れの段階が上がる
#[test]
fn nppv_mask_leak() {
    let mut sim = sim(&fixture("nppv"));
    sim.step(70_000).expect("数値の異常");
    let quiet = sim.view().patient.expect("患者の様子");
    assert_eq!(quiet.interface, Interface::Mask);
    let leak_quiet = sim.metrics().nppv_patient_leak_mlpm.expect("患者リーク");

    let mut leaky = fixture("nppv");
    set(&mut leaky, "/mask/leak", json!({ "k_clpm": 2000 }));
    let mut sim = common::sim(&leaky);
    sim.step(70_000).expect("数値の異常");
    let loud = sim.view().patient.expect("患者の様子");
    let leak_loud = sim.metrics().nppv_patient_leak_mlpm.expect("患者リーク");
    println!(
        "患者リーク {leak_quiet} → {leak_loud} mL/min・漏れの段階 {} → {}",
        quiet.mask_leak, loud.mask_leak
    );
    assert!(leak_loud > leak_quiet);
    assert!(loud.mask_leak > quiet.mask_leak);
}

/// 開始の脈圧を症例で変えられる
#[test]
fn pulse_pressure_from_scenario() {
    let mut scenario = fixture("normal");
    set(
        &mut scenario,
        "/circulation",
        json!({ "pulse_pressure_mmhg": 60 }),
    );
    let mut sim = sim(&scenario);
    sim.step(1_000).expect("数値の異常");
    let monitor = sim.view().monitor.expect("モニター");
    assert_eq!(monitor.sbp_mmhg - monitor.dbp_mmhg, 60);
}

/// 表示の値を足しても状態は増えない: 同じ症例を同じだけ進めて view を読んでも、読まなくても、ハッシュは同じ
#[test]
fn reading_appearance_does_not_change_state() {
    let mut a = sim(&fixture("effort-psv"));
    let mut b = sim(&fixture("effort-psv"));
    for _ in 0..20 {
        a.step(500).expect("数値の異常");
        let _ = a.view();
    }
    b.step(10_000).expect("数値の異常");
    assert_eq!(a.state_hash(), b.state_hash());
}
