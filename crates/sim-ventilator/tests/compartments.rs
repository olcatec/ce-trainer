//! 2 区画: 左右が同じ状態なら、1 区画と同じ波形になる(1 区画は解の公式、2 区画は二分法で気管の圧を解く)。
//! 左右で違う病変は、症例が区画ごとに上書きする(気道抵抗の倍率と、圧–量曲線の係数)。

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

/// 左の気道抵抗だけを 3 倍にすると、量の分かれ方が変わる。
/// 線形の肺に一定の流量 `Q` を流し続けると、左右の肺胞内圧の差は `Q × R × (倍率 − 1)` に落ち着く
/// (`Ptr = Palv_右 + R_右 q_右 = Palv_左 + R_左 q_左`、`q_i = w_i Q`、`R_i = R × 倍率_i / w_i` から)。
/// 流量が止まれば(呼気の終わり)、差は無くなる
#[test]
fn raising_one_airway_resistance_changes_the_split() {
    let (resistance, vt_l, ti_s) = (4.0, 0.5, 3.0);
    let run = |left_pct: u32| {
        let mut scenario = linear(50.0, resistance, resistance);
        set(
            &mut scenario,
            "/lung/compartments",
            json!([{ "w_pct": 55 }, { "w_pct": 45, "resistance_pct": left_pct }]),
        );
        set(
            &mut scenario,
            "/machine/settings",
            json!({ "mode": "VCV", "vt_ml": 500, "rate_bpm": 6, "ti_ms": 3000, "peep_ccm": 500 }),
        );
        let mut sim = sim(&scenario);
        run_to_breath_start(&mut sim);
        let start = sim.debug_state().v_l;
        // 吸気の終わり(3 秒)
        sim.step(3000).expect("数値の異常");
        let end = sim.debug_state().v_l;
        let lung = &sim.debug_plant().lung;
        let palv_right = lung.compartments[0].palv_cmh2o(end[0], 0.0);
        let palv_left = lung.compartments[1].palv_cmh2o(end[1], 0.0);
        let (gain_right, gain_left) = (end[0] - start[0], end[1] - start[1]);
        // 呼気の終わり(次の吸気の始まり)
        run_to_breath_start(&mut sim);
        let rest = sim.debug_state().v_l;
        (
            gain_right / (gain_right + gain_left),
            palv_right - palv_left,
            rest[0] / (rest[0] + rest[1]),
        )
    };
    let (share_equal, diff_equal, rest_equal) = run(100);
    let (share_raised, diff_raised, rest_raised) = run(300);
    let expected = vt_l / ti_s * resistance * (3.0 - 1.0);
    println!(
        "左の気道抵抗 100 %: 吸気の量の右の取り分 {share_equal:.4}・肺胞内圧の差(右 − 左){diff_equal:.4} cmH2O・呼気の終わりの右の取り分 {rest_equal:.4}"
    );
    println!(
        "左の気道抵抗 300 %: 吸気の量の右の取り分 {share_raised:.4}・肺胞内圧の差 {diff_raised:.4} cmH2O(見込み {expected:.4})・呼気の終わりの右の取り分 {rest_raised:.4}"
    );
    assert!((share_equal - 0.55).abs() < 1e-4, "{share_equal}");
    assert!(diff_equal.abs() < 1e-3, "{diff_equal}");
    assert!(share_raised > 0.56, "{share_raised}");
    // 見込みの 2 % 以内(落ち着くまでの残り e^(−3 / 0.6) = 0.7 % と、肺の曲線のわずかな曲がり)
    assert!(
        (diff_raised - expected).abs() < 0.02 * expected,
        "{diff_raised} {expected}"
    );
    // 流量が止まれば、取り分どおりに戻る
    assert!((rest_raised - 0.55).abs() < 1e-3, "{rest_raised}");
}

/// 区画ごとの圧–量曲線の係数: 1 区画にまとめたときの値で書き、取り分で分ける。胸壁も区画ごと(`Ecw_i = Ecw / w_i`、
/// `Ppl0_i = −PL0_i`)なので、静かな状態(呼気の終わり)では、区画の量 ÷ 取り分 が、その係数の 1 区画の肺の量と同じになる
#[test]
fn per_compartment_curve_follows_the_split_rule() {
    let settings =
        json!({ "mode": "PCV", "pinsp_ccm": 1000, "rate_bpm": 6, "ti_ms": 1500, "peep_ccm": 800 });
    // 左だけ硬い(b が半分・c と PL0 も違う)
    let left = json!({ "w_pct": 45, "b_ml": 2000, "c_ccm": 1200, "d_ccm": 600, "pl0_ccm": 400 });
    let mut two = fixture("normal-2c");
    set(
        &mut two,
        "/lung/compartments",
        json!([{ "w_pct": 55 }, left.clone()]),
    );
    set(&mut two, "/machine/settings", settings.clone());
    let mut sim_two = sim(&two);
    run_to_breath_start(&mut sim_two);
    let volumes = sim_two.debug_state().v_l;

    // 1 区画の症例を、右の係数・左の係数で作る(同じ気道内圧 8 cmH2O での静かな量)
    let right_one = fixture("normal");
    let mut left_one = fixture("normal");
    for key in ["b_ml", "c_ccm", "d_ccm", "pl0_ccm"] {
        set(&mut left_one, &format!("/lung/{key}"), left[key].clone());
    }
    let static_l = |scenario: &serde_json::Value| {
        let mut scenario = scenario.clone();
        set(&mut scenario, "/machine/settings", settings.clone());
        let mut one = sim(&scenario);
        run_to_breath_start(&mut one);
        one.debug_state().lung_volume_l()
    };
    let (right_l, left_l) = (static_l(&right_one), static_l(&left_one));
    println!(
        "区画ごとの係数(PEEP 8 の呼気の終わり): 右 {:.2} mL ÷ 0.55 = {:.2}(1 区画 {:.2})・左 {:.2} mL ÷ 0.45 = {:.2}(1 区画 {:.2})",
        volumes[0] * 1000.0,
        volumes[0] / 0.55 * 1000.0,
        right_l * 1000.0,
        volumes[1] * 1000.0,
        volumes[1] / 0.45 * 1000.0,
        left_l * 1000.0
    );
    // 許容幅 0.5 mL(呼気 8.5 秒の残り)
    assert!((volumes[0] / 0.55 - right_l).abs() < 0.0005);
    assert!((volumes[1] / 0.45 - left_l).abs() < 0.0005);
    assert!(
        left_l < 0.8 * right_l,
        "左は硬いので量が少ない: {left_l} {right_l}"
    );

    // 全体と同じ値を区画に書いても、書かないときと同じ(1 刻みごとの測定値が一致)
    let mut same = fixture("normal-2c");
    let all =
        json!({ "b_ml": 4000, "c_ccm": 800, "d_ccm": 700, "pl0_ccm": 300, "resistance_pct": 100 });
    let with = |w_pct: u32| {
        let mut compartment = all.clone();
        set(&mut compartment, "/w_pct", w_pct);
        compartment
    };
    set(&mut same, "/lung/compartments", json!([with(55), with(45)]));
    let mut plain = sim(&fixture("normal-2c"));
    let mut written = sim(&same);
    for _ in 0..6000 {
        plain.step(1).expect("数値の異常");
        written.step(1).expect("数値の異常");
        assert_eq!(plain.debug_sensed(), written.debug_sensed());
    }
    assert_eq!(plain.state_hash(), written.state_hash());
}
