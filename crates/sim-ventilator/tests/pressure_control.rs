//! 圧規定(PCV)と圧の制御の検証(docs/models/ventilator.md「検証の表」)。実測値は `--nocapture` で表示する。

mod common;

use common::*;
use serde_json::json;
use sim_ventilator::circuit::tube::Tube;

/// 圧規定の量が `C · ΔP · (1 − e^(−t/RC))` と合う。
/// 線形の域・チューブの 2 乗の項を小さくした条件(内径 12 mm・気道抵抗 20 で流量を小さく)
#[test]
fn volume_matches_exponential() {
    for (compliance_ml, pinsp_ccm, ti_ms) in
        [(50.0, 1000, 2000), (50.0, 500, 2000), (30.0, 1000, 1000)]
    {
        let resistance = 20.0;
        let mut scenario = linear(compliance_ml, resistance, resistance);
        set(&mut scenario, "/tube/id_dmm", 120);
        set(
            &mut scenario,
            "/machine/settings",
            json!({ "mode": "PCV", "pinsp_ccm": pinsp_ccm, "rate_bpm": 4, "ti_ms": ti_ms, "rise_ms": 50 }),
        );
        let mut sim = sim(&scenario);
        let breath = settled_breath(&mut sim, 0);
        let got_ml = breath.lung_gain_l(ti_ms) * 1000.0;

        let r_total = resistance + Tube::new(12.0, 12.0, 0.0).r1_cpls;
        let tau_s = r_total * compliance_ml / 1000.0;
        let t_s = ti_ms as f64 / 1000.0;
        let dp = f64::from(pinsp_ccm) / 100.0;
        // 吸気の始まりの肺は、PEEP ではなく「PEEP + 基礎流が呼気弁を通る分」と釣り合っている。その分だけ、入る量が減る
        let offset_ml = compliance_ml * base_flow_cmh2o(2.0) * (1.0 - (-t_s / tau_s).exp());
        let ideal_ml = compliance_ml * dp * (1.0 - (-t_s / tau_s).exp()) - offset_ml;
        // 目標が立ち上がり時間 tr で直線に上がる分を入れた式(t ≥ tr)
        let tr_s = 0.05;
        let ramp_ml = compliance_ml
            * dp
            * (1.0 - tau_s / tr_s * ((tr_s / tau_s).exp() - 1.0) * (-t_s / tau_s).exp())
            - offset_ml;
        println!(
            "圧規定の量 C {compliance_ml} ΔP {dp} Ti {t_s}: 実測 {got_ml:.1} mL・式 {ideal_ml:.1}({:+.2} %)・立ち上がりを入れた式 {ramp_ml:.1}({:+.2} %)",
            (got_ml / ideal_ml - 1.0) * 100.0,
            (got_ml / ramp_ml - 1.0) * 100.0
        );
        assert!((got_ml / ideal_ml - 1.0).abs() < 0.02);
        assert!((got_ml / ramp_ml - 1.0).abs() < 0.01);
        assert!((f64::from(breath.measure.vti_ml) - got_ml).abs() < 1.0);
    }
}

/// 圧の制御の 1 つの組の結果
struct Step {
    /// 行き過ぎ(ピーク圧 − 目標。cmH2O)
    overshoot: f64,
    /// 目標の 95 %(PEEP + 0.95 × 吸気圧)に届いた時刻(ms)
    t95_ms: Option<usize>,
    /// 立ち上がり時間 + 150 ms から後の、目標からのずれの最大(cmH2O)
    settled_error: f64,
}

fn pressure_step(
    cc_ulpc: u32,
    resistance: f64,
    compliance_ml: f64,
    rise_ms: u32,
    gains: Option<(f64, f64)>,
) -> Step {
    let mut scenario = linear(compliance_ml, resistance, resistance);
    set(&mut scenario, "/circuit/cc_ulpc", cc_ulpc);
    set(&mut scenario, "/tube/id_dmm", 75);
    set(
        &mut scenario,
        "/machine/settings",
        json!({ "mode": "PCV", "pinsp_ccm": 1500, "peep_ccm": 500, "rise_ms": rise_ms, "ti_ms": 1500, "rate_bpm": 10 }),
    );
    let mut sim = sim(&scenario);
    if let Some((kp, ki)) = gains {
        sim.debug_set_gains(kp, ki);
        // 数値を変えた後の呼吸が落ち着くまで流す
        run_to_breath_start(&mut sim);
        run_to_breath_start(&mut sim);
    }
    let breath = settled_breath(&mut sim, 0);
    let target = 20.0;
    let reach = 5.0 + 0.95 * 15.0;
    let settle_from = rise_ms as usize + 150;
    Step {
        overshoot: breath.peak_cmh2o() - target,
        t95_ms: (0..breath.insp_ms())
            .find(|&ms| breath.py_cmh2o(ms) >= reach)
            .map(|ms| ms + 1),
        settled_error: (settle_from..breath.insp_ms())
            .map(|ms| (breath.py_cmh2o(ms) - target).abs())
            .fold(0.0, f64::max),
    }
}

const RESISTANCES: [f64; 4] = [5.0, 10.0, 20.0, 50.0];
const COMPLIANCES: [f64; 3] = [20.0, 50.0, 100.0];
const RISES: [u32; 4] = [50, 100, 200, 400];
const CIRCUITS: [u32; 3] = [500, 1500, 2900];

/// 圧の制御: 抵抗 5〜50・コンプライアンス 20〜100・立ち上がり 0.05〜0.4 秒・回路のコンプライアンス 0.5〜2.9 の
/// 144 組すべてで、行き過ぎが目標 + 2 cmH2O 以内、立ち上がり時間 + 150 ms までに目標の 95 %(内径 7.5 mm・PEEP 5・吸気圧 15)
#[test]
fn pressure_control_grid() {
    let mut worst_overshoot = f64::MIN;
    let mut worst_delay = i64::MIN;
    let mut worst_settled: f64 = 0.0;
    for cc_ulpc in CIRCUITS {
        for resistance in RESISTANCES {
            for compliance_ml in COMPLIANCES {
                for rise_ms in RISES {
                    let step = pressure_step(cc_ulpc, resistance, compliance_ml, rise_ms, None);
                    let name = format!(
                        "Cc {cc_ulpc} R {resistance} C {compliance_ml} 立ち上がり {rise_ms}"
                    );
                    assert!(
                        step.overshoot <= 2.0,
                        "{name}: 行き過ぎ {:.2}",
                        step.overshoot
                    );
                    let t95_ms = step
                        .t95_ms
                        .unwrap_or_else(|| panic!("{name}: 95 % に届かない"));
                    assert!(
                        t95_ms <= rise_ms as usize + 150,
                        "{name}: 95 % まで {t95_ms} ms"
                    );
                    assert!(
                        step.settled_error < 0.5,
                        "{name}: 落ち着いた後のずれ {:.2}",
                        step.settled_error
                    );
                    worst_overshoot = worst_overshoot.max(step.overshoot);
                    worst_delay = worst_delay.max(t95_ms as i64 - i64::from(rise_ms));
                    worst_settled = worst_settled.max(step.settled_error);
                }
            }
        }
    }
    println!(
        "圧の制御(Kp 1.0・Ki 10)144 組: 行き過ぎの最大 {worst_overshoot:.2} cmH2O・95 % に届くのは立ち上がり時間 {worst_delay:+} ms まで・落ち着いた後のずれの最大 {worst_settled:.2}"
    );
}

/// 圧の制御の数値を変えて、どの値なら 144 組が通るかを表示する(数値を決め直すための試し)
#[test]
#[ignore = "圧の制御の数値の試し。結果を表示する"]
fn pressure_gain_sweep() {
    let gains = [
        (0.1, 10.0),
        (0.2, 10.0),
        (0.3, 10.0),
        (0.5, 5.0),
        (0.5, 10.0),
        (0.7, 10.0),
        (1.0, 5.0),
        (1.0, 10.0),
        (1.0, 20.0),
        (1.0, 40.0),
        (1.5, 10.0),
        (2.0, 10.0),
        (2.0, 20.0),
        (3.0, 10.0),
    ];
    for (kp, ki) in gains {
        let mut worst_overshoot = f64::MIN;
        let mut worst_delay = i64::MIN;
        let mut worst_settled: f64 = 0.0;
        let mut failed = Vec::new();
        for cc_ulpc in CIRCUITS {
            for resistance in RESISTANCES {
                for compliance_ml in COMPLIANCES {
                    for rise_ms in RISES {
                        let step = pressure_step(
                            cc_ulpc,
                            resistance,
                            compliance_ml,
                            rise_ms,
                            Some((kp, ki)),
                        );
                        let late = step.t95_ms.is_none_or(|t| t > rise_ms as usize + 150);
                        if step.overshoot > 2.0 || late {
                            failed.push(format!(
                                "Cc{cc_ulpc}/R{resistance}/C{compliance_ml}/{rise_ms}ms(+{:.2})",
                                step.overshoot
                            ));
                        }
                        worst_overshoot = worst_overshoot.max(step.overshoot);
                        if let Some(t95_ms) = step.t95_ms {
                            worst_delay = worst_delay.max(t95_ms as i64 - i64::from(rise_ms));
                        }
                        worst_settled = worst_settled.max(step.settled_error);
                    }
                }
            }
        }
        println!(
            "Kp {kp} Ki {ki}: 行き過ぎ {worst_overshoot:.2}・95 % は立ち上がり {worst_delay:+} ms・落ち着いた後 {worst_settled:.2}・通らない組 {}/144 {}",
            failed.len(),
            failed.iter().take(6).cloned().collect::<Vec<_>>().join(" ")
        );
    }
}

/// 症例の例(ARDS・PCV・人工鼻・内径 7.0 mm)が動き、値がもっともらしい
#[test]
fn ards_pcv_fixture_runs() {
    let mut sim = sim(&fixture("ards-pcv"));
    let breath = settled_breath(&mut sim, 0);
    println!("ARDS PCV: {:?}", breath.measure);
    // 目標は PEEP 10 + 吸気圧 15
    assert!((2450..=2650).contains(&breath.measure.peak_ccm));
    assert!((980..=1060).contains(&breath.measure.peep_ccm));
    assert!((250..=550).contains(&breath.measure.vti_ml));
    assert_eq!((breath.measure.insp_ms, breath.measure.exp_ms), (900, 2100));
    let view = sim.view();
    assert_eq!(view.pbw_g, 50_596);
    let trend = view.trend.expect("分時換気量が出ていない");
    assert_eq!(trend.rate_total_bpm, 20);
    assert_eq!(trend.rate_spont_bpm, 0);
}
