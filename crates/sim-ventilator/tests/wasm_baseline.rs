//! 画面(WebAssembly)と同じ結果になることの基準。
//!
//! 症例 vt-001 を決まった操作で流し、状態のハッシュを固定の値と比べる。
//! 画面の側のテスト(`apps/web/src/sim/ventilator/__tests__/engine.test.ts`)が、同じ症例・同じ操作を
//! WebAssembly で流し、同じハッシュになることを確かめる(ネイティブと WebAssembly で計算が食い違わないこと)。
//! コアの計算を変えてハッシュが変わったら、両方の値を一緒に直す。

use serde_json::Value;
use sim_ventilator::Sim;

/// 画面のテストと同じ値でなければならない
const BASELINE_HASH: &str = "1d3e692c5b91be80";

fn scenario_json(id: &str) -> String {
    let path = format!(
        "{}/../../scenarios/ventilator/{id}.yaml",
        env!("CARGO_MANIFEST_DIR")
    );
    let text = std::fs::read_to_string(&path).unwrap_or_else(|e| panic!("{path}: {e}"));
    let scenario: Value = serde_saphyr::from_str(&text).unwrap_or_else(|e| panic!("{path}: {e}"));
    scenario.to_string()
}

/// engine.test.ts の `_play` と同じ操作
fn play(sim: &mut Sim) {
    sim.step(30_000).expect("step");
    sim.apply_json(r#"{"type":"set_settings","vt_ml":400,"peep_ccm":700,"rate_bpm":18}"#)
        .expect("set_settings");
    sim.step(10_000).expect("step");
    sim.apply_json(r#"{"type":"draw_abg"}"#).expect("draw_abg");
    sim.apply_json(r#"{"type":"inspect","site":"water_trap"}"#)
        .expect("inspect");
    sim.step(125_000).expect("step");
}

#[test]
fn vt_001_matches_the_screen_baseline() {
    let mut sim = Sim::new(&scenario_json("vt-001"), 7).expect("症例");
    play(&mut sim);
    let view = serde_json::to_value(sim.view()).expect("view");
    assert_eq!(view["blood_gases"].as_array().map(Vec::len), Some(4));
    assert_eq!(sim.state_hash(), BASELINE_HASH);
}
