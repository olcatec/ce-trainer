//! 呼気の流量の頭打ち(docs/models/ventilator.md「気道」): 重い COPD の動的過膨張と内因性 PEEP。
//!
//! 症例は、仕様書の導出の値(`g = 0.1 /s`・`q0 = 0.04 L/s`・コンプライアンス 58 mL/cmH2O・吸気終末 1.03 L から 3.6 秒)に
//! 合わせる。設定の刻みに合わせて、1 回換気量は 440 mL(導出は 438)、回数 13 /分・吸気時間 1.0 秒(呼気 3.615 秒)。

mod common;

use common::*;
use serde_json::{Value, json};
use sim_ventilator::{Event, Sim};

/// 重い COPD(線形の肺 58 mL/cmH2O・気道抵抗 15・頭打ち `q0` 0.04 L/s・`g` 0.1 /s・尖り 0.4 L/s)
fn copd(peep_ccm: i32, rate_bpm: u32, vt_ml: u32) -> Value {
    let mut scenario = linear(58.0, 15.0, 15.0);
    set(
        &mut scenario,
        "/airway/flow_limit",
        json!({ "q0_mlps": 40, "g_mlps_per_l": 100 }),
    );
    set(
        &mut scenario,
        "/machine/settings",
        json!({ "mode": "VCV", "vt_ml": vt_ml, "rate_bpm": rate_bpm, "ti_ms": 1000, "peep_ccm": peep_ccm }),
    );
    // 気道内圧の上限で打ち切られないように(外から PEEP を足した確かめで、ピーク圧が 40 を越える)
    set(
        &mut scenario,
        "/machine/alarm_limits",
        json!({ "paw_high_ccm": 8000 }),
    );
    scenario
}

/// 呼気の終わりの肺胞内圧(cmH2O。力を抜いた値)
fn palv_cmh2o(sim: &Sim) -> f64 {
    sim.debug_plant()
        .lung
        .mean_palv_cmh2o(sim.debug_state().volumes_l(), 0.0)
}

/// 落ち着いた 1 呼吸と、その始まり(= 前の呼気の終わり)の肺胞内圧
fn settled(scenario: &Value) -> (Sim, Breath, f64) {
    let mut sim = sim(scenario);
    // 準備の 60 秒の後、さらに 10 呼吸
    for _ in 0..10 {
        run_to_breath_start(&mut sim);
    }
    let total_peep = palv_cmh2o(&sim);
    let breath = record_breath(&mut sim);
    (sim, breath, total_peep)
}

/// 重い COPD で、内因性 PEEP が 7〜12 cmH2O(実測 9 ± 3)。呼気の流量は「始めの尖り + 低い平ら」
#[test]
fn severe_copd_traps_gas() {
    let (_, breath, total_peep) = settled(&copd(0, 13, 440));
    let insp_ms = breath.insp_ms();
    let end_insp_l = breath.lung_l[insp_ms - 1];
    let end_exp_l = *breath.lung_l.last().expect("呼吸の記録");
    // 呼気の流量(肺から出る向きを正。L/s)
    let out_lps = |ms: usize| -f64::from(breath.sensed[insp_ms + ms].q_lung_mlpm) / 60_000.0;
    let peak_lps = (0..500).map(out_lps).fold(0.0, f64::max);
    let peak_ms = (0..500)
        .max_by(|&a, &b| out_lps(a).total_cmp(&out_lps(b)))
        .expect("呼気の記録");
    let (at_1s, at_2s, at_3s) = (out_lps(1000), out_lps(2000), out_lps(3000));
    // 1 秒後の頭打ち(尖りは e^(−12.5) で消えている): q0 + g × V
    let qlim_1s = 0.04 + 0.1 * breath.lung_l[insp_ms + 1000];
    // 呼気の終わりの量の見込み(式を解いた値)。頭打ちのまま T 秒吐くと
    //   V(T) = (V0 + q0/g) · e^(−gT) − q0/g − qs · e^(−gT) · (1 − e^(−T(1/τ − g))) / (1/τ − g)
    // 落ち着いた呼吸では V0 = V(T) + 1 回の量 なので、V(T) について解く。尖り(qs)を 0 にすると、仕様書の導出の 0.60 L
    let expected_l = |qs: f64| {
        let (q0, g, tau) = (0.04, 0.1, 0.08);
        let t_s = f64::from(breath.measure.exp_ms) / 1000.0;
        let k = f64::exp(-g * t_s);
        let spike_l = qs * k * (1.0 - f64::exp(-t_s * (1.0 / tau - g))) / (1.0 / tau - g);
        let tidal_l = end_insp_l - end_exp_l;
        ((tidal_l + q0 / g) * k - q0 / g - spike_l) / (1.0 - k)
    };
    let (with_spike_l, without_spike_l) = (expected_l(0.4), expected_l(0.0));
    println!(
        "重い COPD(PEEP 0・回数 13・VT 440・呼気 {} ms): 内因性 PEEP {total_peep:.2} cmH2O(見込み 約 10・実測 9 ± 3)・\
         吸気終末の量 {end_insp_l:.3} L(導出 1.03)・呼気終末の量 {end_exp_l:.3} L(式の値: 尖りあり {with_spike_l:.3}・尖りなし {without_spike_l:.3}。導出 0.60)・\
         呼気の流量 最大 {peak_lps:.3} L/s({peak_ms} ms 後)・1 秒後 {at_1s:.4} L/s(頭打ちの式 {qlim_1s:.4})・\
         2 秒後 {at_2s:.4}・3 秒後 {at_3s:.4}・ピーク圧 {:.2}・測定の PEEP {}・呼気の時定数 {:?} ms",
        breath.measure.exp_ms,
        breath.peak_cmh2o(),
        breath.measure.peep_ccm,
        breath.measure.exp_tau_ms
    );
    assert!((7.0..=12.0).contains(&total_peep), "{total_peep}");
    // 尖り: 始めの最大は、1 秒後の 3 倍より大きい。平ら: 1 秒後から 3 秒後までに 30 % も下がらない
    assert!(peak_lps > 3.0 * at_1s, "{peak_lps} {at_1s}");
    assert!(at_3s > 0.7 * at_1s, "{at_1s} {at_3s}");
    // 1 秒後は、頭打ちの式の値そのもの(1 % 以内)
    assert!(
        (at_1s - qlim_1s).abs() < 0.01 * qlim_1s,
        "{at_1s} {qlim_1s}"
    );
    // 式を解いた値(尖りあり)と 5 mL 以内。尖りなしの式の値は、仕様書の導出の 0.60 L と 5 mL 以内
    assert!(
        (end_exp_l - with_spike_l).abs() < 0.005,
        "{end_exp_l} {with_spike_l}"
    );
    assert!((without_spike_l - 0.60).abs() < 0.005, "{without_spike_l}");
}

/// 外から足した PEEP が内因性 PEEP の 80 % までなら、総 PEEP はほとんど上がらない(頭打ちの間は、下流の圧で流量が変わらない)
#[test]
fn external_peep_below_intrinsic_does_not_raise_total_peep() {
    let (_, _, base) = settled(&copd(0, 13, 440));
    let (mut rise_at_77pct, mut rise_at_88pct) = (f64::NAN, f64::NAN);
    for peep_ccm in [200, 400, 600, 700, 800, 1000, 1200, 1400] {
        let (_, breath, total) = settled(&copd(peep_ccm, 13, 440));
        let rise = total - base;
        println!(
            "外から足す PEEP {:.0} cmH2O(内因性 PEEP {base:.2} の {:.0} %): 総 PEEP {total:.2}(上がり {rise:+.2})・ピーク圧 {:.2}・測定の PEEP {}",
            f64::from(peep_ccm) / 100.0,
            f64::from(peep_ccm) / base,
            breath.peak_cmh2o(),
            breath.measure.peep_ccm
        );
        match peep_ccm {
            700 => rise_at_77pct = rise,
            800 => rise_at_88pct = rise,
            _ => {}
        }
    }
    // PEEP の刻みは 1 cmH2O なので、80 % をはさむ 7(77 %)と 8(88 %)で確かめる。
    // 7 まで: 上がりは 0.2 cmH2O 未満。8: 呼気の終わりに頭打ちが外れ始めるが、まだ 0.5 cmH2O 未満
    assert!((8.0..=10.0).contains(&base), "{base}");
    assert!(rise_at_77pct.abs() < 0.2, "{rise_at_77pct}");
    assert!(rise_at_88pct.abs() < 0.5, "{rise_at_88pct}");
    // 内因性 PEEP を越えて足せば、総 PEEP は足した PEEP より下にはならない
    let (_, _, over) = settled(&copd(1400, 13, 440));
    assert!(over >= 14.0, "{over}");
}

/// 回数を下げる(呼気の時間が延びる)・1 回換気量を下げると、内因性 PEEP が下がる
#[test]
fn lower_rate_or_volume_lowers_intrinsic_peep() {
    let (_, _, base) = settled(&copd(0, 13, 440));
    let (_, slow_breath, slow) = settled(&copd(0, 10, 440));
    let (_, _, small) = settled(&copd(0, 13, 330));
    println!(
        "内因性 PEEP: 回数 13・VT 440 → {base:.2} cmH2O、回数 10(呼気 {} ms)→ {slow:.2}、VT 330 → {small:.2}",
        slow_breath.measure.exp_ms
    );
    assert!(slow < base - 1.0, "{slow} {base}");
    assert!(small < base - 1.0, "{small} {base}");
}

/// 呼気ホールドで測った内因性 PEEP が、肺胞内圧と合う
#[test]
fn expiratory_hold_measures_the_alveolar_pressure() {
    for peep_ccm in [0, 500] {
        let mut sim = sim(&copd(peep_ccm, 13, 440));
        for _ in 0..10 {
            run_to_breath_start(&mut sim);
        }
        sim.apply_json(r#"{"type":"exp_hold","pressed":true}"#)
            .expect("呼気ホールド");
        // 次の吸気が始まるはずの刻みで弁が閉じる。その直前(呼気弁がまだ流れている最後の刻み)の肺胞内圧を覚える
        let mut before = f64::NAN;
        let mut held = 0;
        let mut result = None;
        for _ in 0..20_000 {
            if sim.debug_sensed().q_ex_mlpm > 0 {
                before = palv_cmh2o(&sim);
            }
            let events = sim.step(1).expect("数値の異常");
            let exp = sim.view().phase == sim_ventilator::machine::Phase::Exp;
            if exp && sim.debug_sensed().q_ex_mlpm == 0 {
                held += 1;
            }
            // 弁が閉じてから 2 秒で離す
            if held == 2000 {
                sim.apply_json(r#"{"type":"exp_hold","pressed":false}"#)
                    .expect("離す");
            }
            for event in events {
                if let Event::ExpHoldResult { tick, result: r } = event {
                    result = Some((tick, r, palv_cmh2o(&sim)));
                }
            }
            if result.is_some() {
                break;
            }
        }
        let (tick, result, after) = result.expect("呼気ホールドの結果");
        let total = f64::from(result.total_peep_ccm) / 100.0;
        let intrinsic = f64::from(result.intrinsic_peep_ccm) / 100.0;
        println!(
            "呼気ホールド(PEEP {:.0}): 総 PEEP {total:.2}・内因性 PEEP {intrinsic:.2}(刻み {tick}・{} ms・努力 {})・\
             肺胞内圧 弁を閉じる直前 {before:.2}・ホールドの終わり {after:.2}",
            f64::from(peep_ccm) / 100.0,
            result.hold_ms,
            result.unstable
        );
        assert!(!result.unstable);
        // ホールドの終わりの肺胞内圧と 0.05 cmH2O 以内
        assert!((total - after).abs() < 0.05, "{total} {after}");
        // 弁を閉じる直前の値からは、回路(1.5 mL/cmH2O)を肺の気体で満たす分だけ下がる:
        // (総 PEEP − 設定の PEEP) × 1.5 ÷ 58。0.05 cmH2O 以内
        let drop = (total - f64::from(peep_ccm) / 100.0) * 1.5 / 58.0;
        println!(
            "  回路を満たす分の下がり: 見込み {drop:.3}・実際 {:.3}",
            before - total
        );
        assert!(
            (before - total - drop).abs() < 0.05,
            "{before} {total} {drop}"
        );
        assert_eq!(result.intrinsic_peep_ccm, result.total_peep_ccm - peep_ccm);
        // 結果は、画面と指標にも残る
        assert_eq!(
            sim.view().measured.total_peep_ccm,
            Some(result.total_peep_ccm)
        );
        assert_eq!(
            sim.view().measured.intrinsic_peep_ccm,
            Some(result.intrinsic_peep_ccm)
        );
        assert_eq!(sim.metrics().measured.exp_hold_ticks, vec![tick]);
    }
}
