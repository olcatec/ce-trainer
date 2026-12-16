//! 終えたときの先読み(採点の落ち着いた値。オーナー決定 2026-12-13)。
//!
//! 終えると、裏で同じ設定のまま `PROJECTION_TICKS`(15 分)進めた写しから、落ち着いた後の PaCO2・pH・SpO2 を
//! `metrics.gas.settled_*` に入れる。呼吸の駆動が高いまま計算する `steady_*` が、駆動の強い患者で下がりすぎる
//! のを避けるため。

use std::path::Path;
use std::time::Instant;

use serde_json::Value;
use sim_ventilator::{Command, Sim};

fn scenario(id: &str) -> String {
    let path = Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("../../scenarios/ventilator")
        .join(format!("{id}.yaml"));
    let text = std::fs::read_to_string(path).expect("症例を読む");
    let value: Value = serde_saphyr::from_str(&text).expect("YAML");
    value.to_string()
}

fn gas(sim: &Sim) -> Value {
    serde_json::to_value(sim.metrics()).expect("指標")["gas"].clone()
}

/// vt-020(NPPV・COPD 増悪)の模範: IPAP 13 にして 5 分で終える
fn vt020_model() -> Sim {
    let mut sim = Sim::new(&scenario("vt-020"), 2).expect("症例");
    sim.step(30_000).expect("数値");
    sim.apply_json(r#"{ "type": "set_settings", "ipap_ccm": 1300 }"#)
        .expect("設定");
    sim.step(270_000).expect("数値");
    sim
}

#[test]
fn settled_values_after_finish() {
    let mut sim = vt020_model();
    let before = gas(&sim);
    assert!(before["settled_paco2_dmmhg"].is_null(), "終える前は無い");
    assert_eq!(before["settled_failed"], false, "終える前は失敗の印も無い");
    let hash_before = sim.state_hash();
    let started = Instant::now();
    sim.apply(Command::Finish {}).expect("終える");
    let elapsed = started.elapsed();
    let after = gas(&sim);
    let settled = after["settled_paco2_dmmhg"].as_i64().expect("PaCO2");
    assert_eq!(after["settled_failed"], false, "先読みは値を出せた");
    let settled_ph = after["settled_ph_milli"].as_i64().expect("pH");
    let steady = after["steady_paco2_dmmhg"].as_i64().expect("PaCO2");
    let steady_ph = after["steady_ph_milli"].as_i64().expect("pH");
    println!(
        "vt-020 模範: 落ち着いた後(駆動は高いまま) PaCO2 {steady}・pH {steady_ph} / 先読み PaCO2 {settled}・pH {settled_ph}・SpO2 {} / 先読み {elapsed:?}",
        after["settled_spo2_permil"]
    );
    // 駆動が下がるぶん換気が減り、先読みの PaCO2 は高く、pH は低く出る
    assert!(
        settled > steady,
        "先読みの PaCO2 {settled} が駆動の高いままの値 {steady} より高い"
    );
    assert!(settled_ph < steady_ph);
    // 終える前の値(ハッシュ以外の状態)は先読みで変わらない: 先読みの写しは捨てる
    assert_eq!(before["last_paco2_dmmhg"], after["last_paco2_dmmhg"]);
    assert_ne!(
        hash_before,
        sim.state_hash(),
        "終えたことと先読みの結果はハッシュに入る"
    );
}

#[test]
fn projection_is_deterministic() {
    let finish = || {
        let mut sim = vt020_model();
        sim.apply(Command::Finish {}).expect("終える");
        (sim.state_hash(), gas(&sim)["settled_paco2_dmmhg"].clone())
    };
    assert_eq!(finish(), finish());
}

#[test]
fn projection_does_not_start_pending_events() {
    // vt-022 のマスクのずれを 10 分に起こす形にし、ずれる前の 10 秒で終える。先読み(終えてから 15 分)の間に
    // 予定が来ても起こさないので、予定を先読みの外(20 分)にした同じ症例と、先読みの値が同じになる
    let settled = |json: &str| {
        let mut sim = Sim::new(json, 1).expect("症例");
        sim.step(10_000).expect("数値");
        sim.apply(Command::Finish {}).expect("終える");
        serde_json::to_value(sim.metrics()).expect("指標")
    };
    let at = |at_ms: u64| {
        let mut value: Value = serde_json::from_str(&scenario("vt-022")).expect("JSON");
        value["events"][0]["trigger"]["at_ms"] = at_ms.into();
        settled(&value.to_string())
    };
    let with_events = at(600_000);
    let without = at(1_200_000);
    for key in [
        "settled_paco2_dmmhg",
        "settled_ph_milli",
        "settled_spo2_permil",
    ] {
        assert_eq!(
            with_events["gas"][key], without["gas"][key],
            "まだ起きていないずれを先読みで起こさない({key})"
        );
    }
    let started = with_events["incidents"]["incidents"][0]["started_tick"].clone();
    assert!(started.is_null(), "出来事の記録も変わらない: {started}");
}
