//! つぶれた肺による呼吸の駆動の上乗せ(docs/models/ventilator.md「呼吸の駆動」。オーナー決定 2026-12-13)。
//! 心原性肺水腫の CPAP: CPAP を上げて肺が開くと、SpO2 が上がり、呼吸回数が下がる。上乗せの無い症例は変わらない。
//! 実測値は `--nocapture` で表示する。

mod common;

use common::*;
use serde_json::{Value, json};

/// 肺水腫のような肺(PEEP で開く分が大きい)で、マスクの CPAP 5・FiO2 60 %
fn edema(collapse_pct: u32) -> Value {
    let mut scenario = fixture("nppv");
    set(
        &mut scenario,
        "/gas",
        json!({ "shunt_fixed_pct": 10, "shunt_recruitable_pct": 55, "popen_ccm": 1500 }),
    );
    set(&mut scenario, "/drive/collapse_pct", collapse_pct);
    // 開始で落ち着いた状態にする(設定点を開始の PaCO2 に合わせる。CO2 の駆動が上限に張り付かないように)
    set(&mut scenario, "/drive/pset_dmmhg", 470);
    set(
        &mut scenario,
        "/machine/settings",
        json!({ "mode": "NPPV", "nppv_type": "CPAP", "epap_ccm": 500, "fio2_pct": 60 }),
    );
    // CPAP を 15 まで上げても上限に当たらないように(既定の上限は CPAP 5 のピーク圧 + 10 で、CPAP 15 では吸気が上限で打ち切られる)
    set(
        &mut scenario,
        "/machine/alarm_limits",
        json!({ "paw_high_ccm": 4000 }),
    );
    scenario
}

/// (呼吸回数, SpO2 の 0.1 %)を 6 分後に読む
fn after_six_minutes(scenario: &Value, epap_ccm: u32) -> (u32, i32) {
    let mut sim = sim_linked(scenario);
    if epap_ccm != 500 {
        set_settings(&mut sim, json!({ "epap_ccm": epap_ccm }));
    }
    sim.step(360_000).expect("数値の異常");
    let view = sim.view();
    let rate = view.trend.expect("回数").rate_total_bpm;
    let spo2 = view.monitor.expect("モニター").spo2_permil;
    (rate, spo2)
}

#[test]
fn cpap_lowers_rate_when_lung_opens() {
    let scenario = edema(600);
    let (at_zero, start) = {
        let mut sim = sim_linked(&scenario);
        let at_zero = sim.view().trend.expect("回数").rate_total_bpm;
        sim.step(60_000).expect("数値の異常");
        (at_zero, sim.view().trend.expect("回数").rate_total_bpm)
    };
    // 準備の時間から上乗せが乗っている(開始の直後に回数が跳ねない。アラームの既定も開始の回数から決まる)
    assert!(
        at_zero.abs_diff(start) <= 3,
        "開始の回数 {at_zero} が 1 分で {start} に跳ねた"
    );
    let (rate5, spo2_5) = after_six_minutes(&scenario, 500);
    let (rate10, spo2_10) = after_six_minutes(&scenario, 1000);
    let (rate15, _) = after_six_minutes(&scenario, 1500);
    println!(
        "上乗せ 600 %: 1 分 {start} /分・CPAP 5 のまま 6 分 {rate5} /分・SpO2 {spo2_5}・CPAP 10 で 6 分 {rate10} /分・SpO2 {spo2_10}"
    );
    assert!(spo2_10 > spo2_5);
    assert!(rate10 + 3 <= rate5, "回数が下がらない: {rate5} → {rate10}");
    assert!(
        rate15 < rate10,
        "CPAP 15 でさらに下がる: {rate10} → {rate15}"
    );
    // 上乗せが無ければ、肺が開いても回数はほとんど変わらない(これまでの動き)
    let plain = edema(0);
    let (plain5, _) = after_six_minutes(&plain, 500);
    let (plain10, _) = after_six_minutes(&plain, 1000);
    println!("上乗せ 0: CPAP 5 で {plain5} /分・CPAP 10 で {plain10} /分");
    assert!(plain5.abs_diff(plain10) <= 2);
    assert!(
        start > plain5 + 3,
        "上乗せで始めの回数が上がる: {start} 対 {plain5}"
    );
}
