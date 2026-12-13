//! 速さ: 5 分(300,000 刻み)の早送りの時間を測る。`cargo test --release -- --ignored --nocapture` で表示する。

mod common;

use common::*;
use std::time::Instant;

#[test]
#[ignore = "速さを測って表示する(release で)"]
fn five_minutes_fast_forward() {
    for name in ["normal", "normal-2c", "ards-pcv", "effort-psv"] {
        let scenario = fixture(name).to_string();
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
