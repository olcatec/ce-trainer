//! 受動の呼気・量の保存・線形の内因性 PEEP・回路の安定(docs/models/ventilator.md「検証の表」)。
//! 実測値は `--nocapture` で表示する。

mod common;

use common::*;
use serde_json::json;
use sim_ventilator::circuit::tube::Tube;

/// 受動の呼気は、時定数 `R · C` の指数(1 時定数で 37 % が残る)。
/// R = 呼気の気道抵抗 + チューブ + 呼気の枝と呼気弁。チューブの 2 乗の項を小さくした条件(内径 12 mm・流量が小さい)
#[test]
fn passive_expiration_time_constant() {
    let (compliance_ml, resistance) = (50.0, 20.0);
    let mut scenario = linear(compliance_ml, resistance, resistance);
    set(&mut scenario, "/tube/id_dmm", 120);
    set(
        &mut scenario,
        "/machine/settings",
        json!({ "mode": "PCV", "pinsp_ccm": 500, "rate_bpm": 4, "ti_ms": 2000, "rise_ms": 50 }),
    );
    let mut sim = sim(&scenario);
    let breath = settled_breath(&mut sim, 0);
    let tau_s = (resistance + Tube::new(12.0, 12.0, 0.0).r1_cpls + 2.0) * compliance_ml / 1000.0;
    let tau_ms = (tau_s * 1000.0).round() as usize;
    let insp_ms = breath.insp_ms();
    let start_l = breath.lung_gain_l(insp_ms);
    let remaining = |ms: usize| breath.lung_gain_l(insp_ms + ms) / start_l;
    println!(
        "受動の呼気: 時定数 {tau_s:.3} 秒。残り 1 時定数 {:.4}(式 0.3679)・2 時定数 {:.4}(0.1353)・3 時定数 {:.4}(0.0498)",
        remaining(tau_ms),
        remaining(2 * tau_ms),
        remaining(3 * tau_ms)
    );
    assert!((remaining(tau_ms) - 0.3679).abs() < 0.01);
    assert!((remaining(2 * tau_ms) - 0.1353).abs() < 0.01);
    assert!((remaining(3 * tau_ms) - 0.0498).abs() < 0.01);
}

/// 実物の太さのチューブ(内径 7.5 mm)でも、呼気の流量は「線形の抵抗 + 流量の 2 乗の項」の式に従う。
/// `V/C = R·q + K2·q²` から、流量が q0 → q1 に下がるまでの時間は `C·(R·ln(q0/q1) + 2·K2·(q0 − q1))`
#[test]
fn passive_expiration_with_real_tube() {
    let (compliance_ml, resistance) = (60.0, 8.0);
    let mut scenario = linear(compliance_ml, resistance, resistance);
    set(&mut scenario, "/tube/id_dmm", 75);
    set(
        &mut scenario,
        "/machine/settings",
        json!({ "mode": "PCV", "pinsp_ccm": 2000, "rate_bpm": 6, "ti_ms": 2000 }),
    );
    let mut sim = sim(&scenario);
    let breath = settled_breath(&mut sim, 0);
    let tube = Tube::new(7.5, 7.5, 0.0);
    let r_linear = resistance + tube.r1_cpls + 2.0;
    let flow_lps = |ms: usize| -f64::from(breath.sensed[ms].q_lung_mlpm) / 60_000.0;
    // 呼気の始めの回路の圧の抜けと、基礎流の始まり(呼気の始めから 150 ms。弁の遅れは時定数 15 ms)が済んだ所から。
    // 基礎流が一定になった後は、呼気弁の所の圧が一定だけ上がるだけなので、流量の下がり方の式は変わらない
    let from = breath.insp_ms() + 300;
    for span_ms in [300, 800, 1500] {
        let (q0, q1) = (flow_lps(from), flow_lps(from + span_ms));
        let expected_s =
            compliance_ml / 1000.0 * (r_linear * (q0 / q1).ln() + 2.0 * tube.k2_cpls2 * (q0 - q1));
        println!(
            "実物のチューブの呼気: {q0:.3} → {q1:.3} L/s に {span_ms} ms(式 {:.1} ms)",
            expected_s * 1000.0
        );
        assert!((expected_s * 1000.0 - span_ms as f64).abs() < 0.02 * span_ms as f64 + 3.0);
    }
}

/// 量の保存: リークが無ければ、吸気量 = 呼気量 + 肺に残った量の増え。
/// 回数を上げた直後(吐ききれない量が増えていく呼吸)で確かめる
#[test]
fn volume_is_conserved() {
    let mut scenario = linear(60.0, 25.0, 25.0);
    set(
        &mut scenario,
        "/machine/settings",
        json!({ "mode": "VCV", "vt_ml": 450, "rate_bpm": 10, "ti_ms": 1000 }),
    );
    set(
        &mut scenario,
        "/machine/alarm_limits",
        json!({ "paw_high_ccm": 6000 }),
    );
    let mut sim = sim(&scenario);
    run_to_breath_start(&mut sim);
    set_settings(&mut sim, json!({ "rate_bpm": 24 }));
    run_to_breath_start(&mut sim);
    let mut total_gain_ml = 0.0;
    for n in 0..4 {
        let breath = record_breath(&mut sim);
        let through_y_ml: f64 = breath
            .sensed
            .iter()
            .map(|s| f64::from(s.q_y_mlpm) / 60_000.0)
            .sum();
        let gain_ml = (breath.lung_l[breath.lung_l.len() - 1] - breath.lung_start_l) * 1000.0;
        println!(
            "量の保存 {n}: 吸気量 {} − 呼気量 {} = {}・Y ピースの流量の合計 {through_y_ml:.3} mL・肺の量の増え {gain_ml:.3} mL",
            breath.measure.vti_ml,
            breath.measure.vte_ml,
            breath.measure.vti_ml - breath.measure.vte_ml
        );
        assert!((through_y_ml - gain_ml).abs() < 0.05);
        // 整数の測定値(mL に丸めた吸気量と呼気量)でも、丸めの分しか違わない
        let measured = f64::from(breath.measure.vti_ml - breath.measure.vte_ml);
        assert!((measured - gain_ml).abs() <= 1.01);
        total_gain_ml += gain_ml;
    }
    // 回数を上げたので、残る量が増えている(確かめたい呼吸になっている)
    assert!(total_gain_ml > 50.0, "{total_gain_ml}");
}

/// 線形の内因性 PEEP: 残る量は `VT · x / (1 − x)`(x = `e^(−Te/τ)`)で、内因性 PEEP はそれ ÷ C。
/// 入力にはせず、吐ききれずに残った量の結果として出る
#[test]
fn linear_auto_peep() {
    for (compliance_ml, resistance, vt_ml, rate_bpm) in [
        (50.0, 30.0, 300, 20),
        (50.0, 30.0, 300, 15),
        (80.0, 20.0, 350, 20),
    ] {
        let mut scenario = linear(compliance_ml, resistance, resistance);
        set(&mut scenario, "/tube/id_dmm", 120);
        set(
            &mut scenario,
            "/machine/settings",
            json!({ "mode": "VCV", "vt_ml": vt_ml, "rate_bpm": rate_bpm, "ti_ms": 1000 }),
        );
        set(
            &mut scenario,
            "/machine/alarm_limits",
            json!({ "paw_high_ccm": 6000 }),
        );
        let mut sim = sim(&scenario);
        let breath = settled_breath(&mut sim, 0);
        let tau_s =
            (resistance + Tube::new(12.0, 12.0, 0.0).r1_cpls + 2.0) * compliance_ml / 1000.0;
        let te_s = f64::from(breath.measure.exp_ms) / 1000.0;
        let x = (-te_s / tau_s).exp();
        let expected = f64::from(breath.measure.vte_ml) * x / (1.0 - x) / compliance_ml;
        // 吸気の始まりの直前の肺胞内圧 − 呼気の終わりの回路の圧(PEEP + 基礎流が呼気弁を通る分)
        let lung = &sim.debug_plant().lung;
        let got = lung.mean_palv_cmh2o(&[breath.lung_start_l], 0.0) - 5.0 - base_flow_cmh2o(2.0);
        println!(
            "内因性 PEEP C {compliance_ml} R {resistance} VT {vt_ml} 回数 {rate_bpm}: 実測 {got:.3} cmH2O・式 {expected:.3}({:+.2} %)・呼気量 {} mL・測定値の PEEP {}",
            (got / expected - 1.0) * 100.0,
            breath.measure.vte_ml,
            breath.measure.peep_ccm
        );
        assert!((got / expected - 1.0).abs() < 0.03);
        assert!(got > 0.3);
    }
}

/// 向きの変わった回数(`threshold` より大きい振れだけを数える)
fn reversals(values: &[i32], threshold: i32) -> usize {
    let mut count = 0;
    let mut direction = 0;
    let mut extreme = values[0];
    for &value in values {
        match direction {
            0 => {
                if (value - extreme).abs() > threshold {
                    direction = (value - extreme).signum();
                    extreme = value;
                }
            }
            d => {
                if (value - extreme) * d > 0 {
                    extreme = value;
                } else if (extreme - value) * d > threshold {
                    count += 1;
                    direction = -d;
                    extreme = value;
                }
            }
        }
    }
    count
}

/// 回路の安定: 回路のコンプライアンス 0.5 mL/cmH2O(回路の時定数が刻みに近い)でも、Y ピースの圧が振動しない。
/// 量規定の吸気(圧は上がり続ける)と受動の呼気(圧は下がり続ける)で、向きが変わらないことを確かめる
#[test]
fn circuit_is_stable_with_small_compliance() {
    let cases = [
        ("正常肺", fixture("normal")),
        ("抵抗 2・C 20", linear(20.0, 2.0, 2.0)),
        ("抵抗 50・C 50", linear(50.0, 50.0, 50.0)),
    ];
    for (name, mut scenario) in cases {
        set(&mut scenario, "/circuit/cc_ulpc", 500);
        set(&mut scenario, "/circuit/rexv_cres", 150);
        set(
            &mut scenario,
            "/machine/alarm_limits",
            json!({ "paw_high_ccm": 8000 }),
        );
        let mut sim = sim(&scenario);
        let breath = settled_breath(&mut sim, 0);
        // 吸気弁から来て呼気弁を通る流量(吸気の終わりの残りと、呼気の始めから 150 ms 後に始まる基礎流)の分の圧
        // (流量 × 呼気弁の抵抗 1.5)を引いて見る。基礎流の始まりで圧が 0.1 cmH2O 上がるのは、振動ではないため
        let insp_ms = breath.insp_ms();
        let py: Vec<i32> = breath
            .sensed
            .iter()
            .enumerate()
            .map(|(ms, s)| {
                if ms < insp_ms {
                    s.py_ccm
                } else {
                    s.py_ccm - (f64::from(s.q_in_mlpm) * 1.5 / 600.0).round() as i32
                }
            })
            .collect();
        let in_insp = reversals(&py[..insp_ms], 3);
        let in_exp = reversals(&py[insp_ms..], 3);
        // 呼気の終わりの 1 秒は、PEEP に落ち着いている
        let tail = &py[py.len() - 1000..];
        let spread = tail.iter().max().unwrap_or(&0) - tail.iter().min().unwrap_or(&0);
        println!(
            "回路の安定 {name}: 向きの変わり 吸気 {in_insp}・呼気 {in_exp}・呼気の終わり 1 秒の幅 {spread}(0.01 cmH2O)"
        );
        assert_eq!(in_insp, 0, "{name}: 吸気で振動している");
        assert_eq!(in_exp, 0, "{name}: 呼気で振動している");
        // 1 刻みの圧の動きが、回路から呼気弁へ抜ける速さを越えない(符号が毎刻み入れ替わるような発散が無い)
        for window in py.windows(3) {
            let (a, b) = (window[1] - window[0], window[2] - window[1]);
            assert!(
                !(a.abs() > 20 && b.abs() > 20 && a.signum() != b.signum()),
                "{name}: {window:?}"
            );
        }
    }
}

/// 圧規定でも、立ち上がりの後は目標に落ち着く(回路のコンプライアンス 0.5)
#[test]
fn pressure_plateau_is_steady_with_small_compliance() {
    let mut scenario = fixture("normal");
    set(&mut scenario, "/circuit/cc_ulpc", 500);
    set(
        &mut scenario,
        "/machine/settings",
        json!({ "mode": "PCV", "pinsp_ccm": 1500, "ti_ms": 1500 }),
    );
    let mut sim = sim(&scenario);
    let breath = settled_breath(&mut sim, 0);
    let plateau = &breath.sensed[300..1500];
    let max = plateau.iter().map(|s| s.py_ccm).max().unwrap_or(0);
    let min = plateau.iter().map(|s| s.py_ccm).min().unwrap_or(0);
    println!("圧規定の平らな所(0.3〜1.5 秒): {min}〜{max}(目標 2000)");
    assert!(min >= 1980 && max <= 2020);
}
