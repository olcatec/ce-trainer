//! 2 区画: 左右が同じ状態なら、1 区画と同じ波形になる(1 区画は解の公式、2 区画は二分法で気管の圧を解く)。

mod common;

use common::*;
use serde_json::json;

fn compare(settings: serde_json::Value) {
    let mut one = fixture("normal");
    let mut two = fixture("normal-2c");
    set(&mut one, "/machine/settings", settings.clone());
    set(&mut two, "/machine/settings", settings);
    let mut sim_one = sim(&one);
    let mut sim_two = sim(&two);
    let a = settled_breath(&mut sim_one, 0);
    let b = settled_breath(&mut sim_two, 0);
    assert_eq!(a.sensed.len(), b.sensed.len());
    let mut worst_py = 0;
    let mut worst_flow = 0;
    let mut worst_volume_ml: f64 = 0.0;
    for (ms, (x, y)) in a.sensed.iter().zip(&b.sensed).enumerate() {
        worst_py = worst_py.max((x.py_ccm - y.py_ccm).abs());
        worst_flow = worst_flow.max((x.q_y_mlpm - y.q_y_mlpm).abs());
        worst_volume_ml = worst_volume_ml.max((a.lung_l[ms] - b.lung_l[ms]).abs() * 1000.0);
    }
    println!(
        "1 区画と 2 区画の差の最大: 圧 {worst_py}(0.01 cmH2O)・流量 {worst_flow} mL/min・肺の量 {worst_volume_ml:.4} mL。測定値 {:?} と {:?}",
        a.measure, b.measure
    );
    // 許容幅: 圧 0.02 cmH2O・流量 0.05 L/min・量 0.05 mL
    assert!(worst_py <= 2);
    assert!(worst_flow <= 50);
    assert!(worst_volume_ml < 0.05);
    assert_eq!(a.measure.vti_ml, b.measure.vti_ml);
    assert_eq!(a.measure.vte_ml, b.measure.vte_ml);

    // 量は取り分(右 55 %・左 45 %)で分かれる
    let state = sim_two.debug_state();
    let (right, left) = (state.v_l[0], state.v_l[1]);
    assert!(
        (right / (right + left) - 0.55).abs() < 1e-6,
        "{right} {left}"
    );
}

#[test]
fn two_equal_compartments_match_one_in_vcv() {
    compare(json!({ "mode": "VCV", "vt_ml": 460, "rate_bpm": 14, "pause_ms": 200 }));
}

#[test]
fn two_equal_compartments_match_one_in_pcv() {
    compare(json!({ "mode": "PCV", "pinsp_ccm": 1200, "rate_bpm": 16, "peep_ccm": 800 }));
}
