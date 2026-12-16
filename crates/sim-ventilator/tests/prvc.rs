//! PRVC(目標の 1 回換気量に合わせて吸気圧を自動で加減する圧規定)と ATC(気管チューブの抵抗の補正)の検証
//! (2026-12-16 オーナー決定)。実測値は `--nocapture` で表示する。

mod common;

use common::*;
use serde_json::{Value, json};
use sim_ventilator::machine::prvc_next_ccm;

/// 調整圧の決め方: 換気量の差をコンプライアンスで圧に直し、1 呼吸 ±3 cmH2O まで。上限に張り付いて届かなければ印
#[test]
fn next_pressure_steps_toward_the_target() {
    // 300 mL を 10 cmH2O で → 500 mL には 16.7 cmH2O 要るが、1 呼吸は +3 まで
    assert_eq!(prvc_next_ccm(1000, 300, 500, 3000), (1300, false));
    // 多すぎる → 下げる(−3 まで)
    assert_eq!(prvc_next_ccm(1500, 700, 500, 3000), (1200, false));
    // 近ければ少しだけ
    assert_eq!(prvc_next_ccm(1000, 490, 500, 3000), (1020, false));
    // 上限に張り付いて目標の 9 割に届かない
    assert_eq!(prvc_next_ccm(2900, 300, 500, 3000), (3000, true));
    // 上限でも 9 割に届けば印は出ない
    assert_eq!(prvc_next_ccm(3000, 460, 500, 3000), (3000, false));
    // 下限は PEEP の上 5 cmH2O
    assert_eq!(prvc_next_ccm(600, 900, 500, 3000), (500, false));
}

fn prvc_case(compliance_ml: f64) -> Value {
    let mut scenario = linear(compliance_ml, 10.0, 10.0);
    set(
        &mut scenario,
        "/machine/settings",
        json!({ "mode": "PRVC", "vt_ml": 500, "rate_bpm": 12, "ti_ms": 1000, "peep_ccm": 500 }),
    );
    scenario
}

fn regulated_ccm(sim: &sim_ventilator::Sim) -> i64 {
    serde_json::to_value(sim.view()).expect("view")["regulated_ccm"]
        .as_i64()
        .expect("PRVC の調整圧")
}

/// 何呼吸かで目標の 1 回換気量に届き、調整圧は「目標 ÷ コンプライアンス」の近く。硬い肺ほど高い
#[test]
fn reaches_the_target_volume() {
    let mut pressures = Vec::new();
    for compliance_ml in [50.0, 25.0] {
        let mut sim = sim(&prvc_case(compliance_ml));
        let breath = settled_breath(&mut sim, 15);
        let vti = breath.measure.vti_ml;
        let regulated = regulated_ccm(&sim);
        println!("PRVC C {compliance_ml}: 吸気の 1 回換気量 {vti} mL・調整圧 {regulated}");
        assert!((475..=525).contains(&vti), "C {compliance_ml}: {vti} mL");
        pressures.push(regulated);
    }
    assert!(pressures[1] > pressures[0] + 600, "{pressures:?}");
}

/// 気道内圧の上限が低いと、調整圧が上限に張り付き、アラームが鳴る
#[test]
fn limited_pressure_alarms() {
    let mut scenario = prvc_case(25.0);
    set(
        &mut scenario,
        "/machine/alarm_limits",
        json!({ "paw_high_ccm": 2000 }),
    );
    let mut sim = sim(&scenario);
    settled_breath(&mut sim, 12);
    let view = serde_json::to_value(sim.view()).expect("view");
    let alarms: Vec<&str> = view["alarms"]
        .as_array()
        .expect("alarms")
        .iter()
        .filter_map(Value::as_str)
        .collect();
    // 上限 20 − 余白 5 − PEEP 5 = PEEP の上 10 cmH2O までしか上げられない
    assert_eq!(regulated_ccm(&sim), 1000);
    assert!(alarms.contains(&"regulation_limited"), "{alarms:?}");
}

/// ATC: PS の吸気で、チューブの圧の低下を足す → 同じ PS でも 1 回換気量が増える
#[test]
fn atc_adds_tube_pressure() {
    let mut volumes = Vec::new();
    for atc_pct in [0, 100] {
        let mut scenario = effort_steady();
        set(&mut scenario, "/tube/id_dmm", 65);
        // 上乗せで気道内圧が上がるので、上限は現場の値に(テストの症例の仮の上限は低い)
        set(
            &mut scenario,
            "/machine/alarm_limits",
            json!({ "paw_high_ccm": 4000 }),
        );
        let mut sim = sim(&scenario);
        set_settings(&mut sim, json!({ "atc_pct": atc_pct }));
        let breath = settled_breath(&mut sim, 6);
        println!(
            "ATC {atc_pct} %: 吸気の 1 回換気量 {} mL",
            breath.measure.vti_ml
        );
        volumes.push(breath.measure.vti_ml);
    }
    assert!(volumes[1] > volumes[0] + 20, "{volumes:?}");
}
