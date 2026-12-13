//! 速さ: 5 分(300,000 刻み)の早送りの時間を測る。`cargo test --release -- --ignored --nocapture` で表示する。

mod common;

use common::*;
use std::time::Instant;

#[test]
#[ignore = "速さを測って表示する(release で)"]
fn five_minutes_fast_forward() {
    // 手順 4a で足した道: 流量の頭打ち(1 区画は式・2 区画は二分法)・カフ漏れ(二分法)・回路のリーク
    let with = |name: &str, pointer: &str, value: serde_json::Value| {
        let mut scenario = fixture(name);
        set(&mut scenario, pointer, value);
        scenario
    };
    let limit = serde_json::json!({ "q0_mlps": 40, "g_mlps_per_l": 100 });
    let leak = serde_json::json!({ "k_clpm": 150 });
    let aprv = serde_json::json!({
        "mode": "APRV", "aprv_high_ccm": 2800, "aprv_low_ccm": 0,
        "aprv_high_ms": 4000, "aprv_low_ms": 600
    });
    let cases = [
        ("normal(1 区画)", fixture("normal")),
        ("normal-2c(2 区画)", fixture("normal-2c")),
        ("ards-pcv", fixture("ards-pcv")),
        ("effort-psv", fixture("effort-psv")),
        (
            "1 区画 + 流量の頭打ち",
            with("normal", "/airway/flow_limit", limit.clone()),
        ),
        (
            "2 区画 + 流量の頭打ち",
            with("normal-2c", "/airway/flow_limit", limit),
        ),
        (
            "1 区画 + カフ漏れ",
            with("normal", "/tube/cuff_leak", leak.clone()),
        ),
        (
            "2 区画 + カフ漏れ",
            with("normal-2c", "/tube/cuff_leak", leak.clone()),
        ),
        (
            "1 区画 + 回路のリーク",
            with("normal", "/circuit/leak", leak),
        ),
        (
            "APRV(ards-pcv)",
            with("ards-pcv", "/machine/settings", aprv.clone()),
        ),
        (
            "APRV + 吸気努力(effort-psv)",
            with("effort-psv", "/machine/settings", aprv),
        ),
        ("NPPV S/T(nppv)", fixture("nppv")),
        (
            "NPPV + マスクのリーク 15 L/min",
            with("nppv", "/mask/leak", serde_json::json!({ "k_clpm": 1500 })),
        ),
    ];
    for (name, scenario) in cases {
        let scenario = scenario.to_string();
        let started = Instant::now();
        let mut sim = sim_ventilator::Sim::new(&scenario, 1).expect("症例が読めない");
        let warmup = started.elapsed();
        let started = Instant::now();
        let events = sim.step(300_000).expect("数値の異常");
        let elapsed = started.elapsed();
        let samples = sim.take_samples().len();
        println!(
            "速さ {name}: 300,000 刻み {:.1} ms({:.0} ns/刻み)・準備の時間(60,000 刻み + 症例の読み込み){:.1} ms・出来事 {}・波形 {} 値・ハッシュ {}",
            elapsed.as_secs_f64() * 1000.0,
            elapsed.as_secs_f64() * 1e9 / 300_000.0,
            warmup.as_secs_f64() * 1000.0,
            events.len(),
            samples,
            sim.state_hash()
        );
        assert_eq!(sim.tick(), 300_000);
    }
    let _ = fixture("linear");
}
