//! APRV(docs/models/ventilator.md「モード」「設定項目」「記録する指標」)。
//! 相の切り替えの時刻・低圧相の長さと肺のつぶれ・高圧相の長さと PaCO2・高圧相の自発呼吸。実測値は `--nocapture` で表示する。

mod common;

use common::*;
use serde_json::{Value, json};
use sim_ventilator::machine::{BreathKind, CycledBy, Trigger};
use sim_ventilator::{Event, Sim};

/// APRV の設定を書いた症例
fn with_aprv(mut scenario: Value, high: u32, low: u32, high_ms: u32, low_ms: u32) -> Value {
    set(
        &mut scenario,
        "/machine/settings",
        json!({
            "mode": "APRV", "aprv_high_ccm": high, "aprv_low_ccm": low,
            "aprv_high_ms": high_ms, "aprv_low_ms": low_ms, "fio2_pct": 60
        }),
    );
    scenario
}

/// 開けば減るシャントのある ARDS の肺(`ards-pcv` に、固定 15 %・開けば減る分 30 %・Popen = c を足す)
fn ards() -> Value {
    let mut scenario = fixture("ards-pcv");
    set(
        &mut scenario,
        "/gas",
        json!({ "shunt_fixed_pct": 15, "shunt_recruitable_pct": 30, "popen_ccm": 1400 }),
    );
    scenario
}

fn step_ms(sim: &mut Sim, ms: u32) -> Vec<Event> {
    sim.step(ms).expect("数値の異常")
}

/// 相の切り替えの時刻が設定どおり(± 1 刻み)。高圧相は時間で始まる強制換気で、時間で終わる。
/// 設定を変えると、次の高圧相の始まりから効く
#[test]
fn phase_switch_times_follow_the_settings() {
    let mut sim = sim(&with_aprv(fixture("normal"), 2500, 0, 4000, 500));
    let events = step_ms(&mut sim, 30_000);
    let starts: Vec<u64> = breath_starts(&events).iter().map(|s| s.0).collect();
    for start in breath_starts(&events) {
        assert_eq!((start.1, start.2), (BreathKind::Mandatory, Trigger::Time));
    }
    let gaps: Vec<u64> = starts.windows(2).map(|w| w[1] - w[0]).collect();
    let ends: Vec<(u32, u32, CycledBy)> = events
        .iter()
        .filter_map(|e| match e {
            Event::BreathEnd {
                measure, cycled_by, ..
            } => Some((measure.insp_ms, measure.exp_ms, *cycled_by)),
            _ => None,
        })
        .collect();
    println!("APRV 4.0/0.5 秒: 高圧相の始まりの間隔 {gaps:?}・(高圧相, 低圧相) {ends:?}");
    assert!(gaps.len() >= 5);
    for gap in &gaps {
        assert!(gap.abs_diff(4500) <= 1, "間隔 {gap}");
    }
    for (insp_ms, exp_ms, cycled_by) in &ends {
        assert!(insp_ms.abs_diff(4000) <= 1 && exp_ms.abs_diff(500) <= 1);
        assert_eq!(*cycled_by, CycledBy::Time);
    }
    // 2.0/0.8 秒に変える: 次の高圧相の始まりから
    set_settings(
        &mut sim,
        json!({ "aprv_high_ms": 2000, "aprv_low_ms": 800 }),
    );
    run_to_breath_start(&mut sim);
    let events = step_ms(&mut sim, 20_000);
    let starts: Vec<u64> = breath_starts(&events).iter().map(|s| s.0).collect();
    let gaps: Vec<u64> = starts.windows(2).map(|w| w[1] - w[0]).collect();
    println!("APRV 2.0/0.8 秒: 間隔 {gaps:?}");
    for gap in &gaps {
        assert!(gap.abs_diff(2800) <= 1, "間隔 {gap}");
    }
    // 低圧相は、低圧を PEEP として保つ(呼気の終わりの圧)。高圧相のピークは高圧 + 1 まで(呼気弁が逃がす)
    let measure = sim.view().last_breath.expect("呼吸");
    println!(
        "低圧相の終わりの圧 {}・ピーク {}(0.01 cmH2O)",
        measure.peep_ccm, measure.peak_ccm
    );
    assert!(measure.peak_ccm <= 2500 + 150);
}

/// 範囲・刻み・高圧 ≥ 低圧 + 5
#[test]
fn aprv_settings_are_checked() {
    let mut sim = sim(&with_aprv(fixture("normal"), 2500, 500, 4000, 500));
    for bad in [
        json!({ "aprv_high_ccm": 900 }),
        json!({ "aprv_high_ccm": 4600 }),
        json!({ "aprv_low_ccm": 2100 }),
        json!({ "aprv_high_ms": 450 }),
        json!({ "aprv_high_ms": 4050 }),
        json!({ "aprv_low_ms": 2050 }),
        json!({ "aprv_low_ms": 525 }),
        json!({ "aprv_low_ccm": 2100, "aprv_high_ccm": 2500 }),
        json!({ "aprv_low_ccm": 2000, "aprv_high_ccm": 2400 }),
    ] {
        let mut command = bad.clone();
        set(&mut command, "/type", "set_settings");
        let before = sim.state_hash();
        assert!(sim.apply_json(&command.to_string()).is_err(), "{bad}");
        assert_eq!(sim.state_hash(), before);
    }
    set_settings(
        &mut sim,
        json!({ "aprv_low_ccm": 2000, "aprv_high_ccm": 2500, "aprv_high_ms": 15000, "aprv_low_ms": 200 }),
    );
}

/// 低圧相を延ばすと、低圧相の終わりの流量 ÷ ピークが下がり、肺がつぶれる向き(シャントが増える)
#[test]
fn longer_release_lowers_the_end_flow_ratio_and_derecruits() {
    let mut results = Vec::new();
    for low_ms in [400, 600, 1000] {
        let mut sim = sim(&with_aprv(ards(), 2800, 0, 4000, low_ms));
        step_ms(&mut sim, 240_000);
        let reading = sim.debug_gas_reading().expect("ガス");
        let pct = sim.metrics().aprv_release_end_pct.expect("APRV の指標");
        let peep = sim.view().last_breath.expect("呼吸").peep_ccm;
        println!(
            "低圧の時間 {low_ms} ms: 終わりの流量 ÷ ピーク {pct} %・低圧相の終わりの圧 {peep}(0.01 cmH2O)・\
             シャント {:.1} %・PaO2 {:.0} mmHg",
            reading.shunt * 100.0,
            reading.pao2_mmhg
        );
        results.push((pct, reading.shunt));
    }
    for pair in results.windows(2) {
        assert!(pair[1].0 < pair[0].0, "割合が下がらない {results:?}");
        assert!(pair[1].1 > pair[0].1, "シャントが増えない {results:?}");
    }
}

/// 高圧相を短くして回数を増やすと、PaCO2(最後の 60 秒の換気から落ち着いた値)が下がる
#[test]
fn shorter_high_phase_lowers_paco2() {
    let mut steady = Vec::new();
    for high_ms in [6000, 4000, 2000] {
        let mut sim = sim(&with_aprv(ards(), 2800, 0, high_ms, 500));
        step_ms(&mut sim, 120_000);
        let gas = sim.metrics().gas.expect("ガス");
        let paco2 = gas.steady_paco2_dmmhg.expect("落ち着いた PaCO2");
        println!(
            "高圧の時間 {high_ms} ms(回数 {:.1} /分): 肺胞換気量 {} mL/min・落ち着いた PaCO2 {:.1} mmHg",
            60_000.0 / f64::from(high_ms + 500),
            gas.alveolar_ventilation_mlpm,
            f64::from(paco2) / 10.0
        );
        steady.push(paco2);
    }
    assert!(steady[0] > steady[1] && steady[1] > steady[2], "{steady:?}");
}

/// 高圧相の自発呼吸は、肺の流量としてガス交換に数えられる(努力ありは、努力なしより肺胞換気量が多く PaCO2 が低い)
#[test]
fn spontaneous_breathing_in_the_high_phase_counts_for_gas_exchange() {
    let mut values = Vec::new();
    for sigma in [100, 0] {
        let mut scenario = with_aprv(fixture("effort-psv"), 2000, 500, 4000, 600);
        set(&mut scenario, "/drive/sigma_pct", sigma);
        let mut sim = sim(&scenario);
        let events = step_ms(&mut sim, 120_000);
        let gas = sim.metrics().gas.expect("ガス");
        let breaths = breath_starts(&events).len();
        println!(
            "鎮静 σ {sigma} %: 高圧相 {breaths} 回・肺胞換気量 {} mL/min・落ち着いた PaCO2 {:.1} mmHg・非同調 {:?}",
            gas.alveolar_ventilation_mlpm,
            f64::from(gas.steady_paco2_dmmhg.unwrap_or(0)) / 10.0,
            sim.metrics().sync.index_permil
        );
        values.push((
            gas.alveolar_ventilation_mlpm,
            gas.steady_paco2_dmmhg.unwrap_or(0),
            sim.metrics().sync,
        ));
    }
    assert!(
        values[0].0 > values[1].0 + 500,
        "{:?}",
        (values[0].0, values[1].0)
    );
    assert!(values[0].1 < values[1].1);
    // APRV の自発呼吸は、無効な吸気努力に数えない
    assert_eq!(values[0].2.ineffective_efforts, 0);
}

/// 記録の設定欄: APRV は高圧・低圧(PEEP・回数は出さない)
#[test]
fn blood_gas_record_lists_aprv_pressures() {
    let mut sim = sim(&with_aprv(fixture("normal"), 2500, 300, 4000, 500));
    sim.apply_json(r#"{ "type": "draw_abg" }"#)
        .expect("採血できない");
    step_ms(&mut sim, 121_000);
    let record = sim.view().blood_gases.last().cloned().expect("記録");
    let settings = record.settings;
    println!("記録の設定欄 {settings:?}");
    assert_eq!(settings.aprv_high_ccm, Some(2500));
    assert_eq!(settings.aprv_low_ccm, Some(300));
    assert_eq!(settings.peep_ccm, None);
    assert_eq!(settings.rate_bpm, None);
}

/// 決定性: 刻みの単位を変えても、ハッシュ・出来事・指標が同じ。`replay()` を `run_replay` に通すと一致する
#[test]
fn aprv_is_deterministic_and_replays() {
    let scenario = with_aprv(ards(), 2800, 0, 4000, 600);
    let text = scenario.to_string();
    let mut runs = Vec::new();
    for chunk in [1_u32, 7, 4096, 1_000_000] {
        let mut sim = Sim::new(&text, 20261213).expect("症例が読めない");
        let mut events = Vec::new();
        let mut hashes = Vec::new();
        let mut advance = |sim: &mut Sim, ticks: u32| {
            let mut left = ticks;
            while left > 0 {
                let n = left.min(chunk);
                events.extend(sim.step(n).expect("数値の異常"));
                sim.take_samples();
                left -= n;
            }
            hashes.push(sim.state_hash());
        };
        advance(&mut sim, 13_001);
        set_settings(
            &mut sim,
            json!({ "aprv_low_ms": 800, "aprv_high_ccm": 3000 }),
        );
        advance(&mut sim, 20_000);
        set_settings(&mut sim, json!({ "aprv_high_ms": 2500 }));
        advance(&mut sim, 27_000);
        finish(&mut sim);
        runs.push((hashes, format!("{events:?}"), sim.metrics(), sim));
    }
    for run in &runs[1..] {
        assert_eq!(run.0, runs[0].0);
        assert_eq!(run.1, runs[0].1);
        assert_eq!(run.2, runs[0].2);
    }
    let sim = &runs[0].3;
    let outcome = sim_ventilator::run_replay(&text, &sim.replay()).expect("リプレイを流せない");
    assert!(outcome.checkpoints_match);
    assert_eq!(outcome.state_hash, sim.state_hash());
    assert_eq!(outcome.metrics, sim.metrics());
    println!(
        "APRV の決定性: 最後のハッシュ {}・指標の割合 {:?}",
        sim.state_hash(),
        sim.metrics().aprv_release_end_pct
    );
}
