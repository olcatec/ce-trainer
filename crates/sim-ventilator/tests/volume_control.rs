//! 量規定(VCV)の検証(docs/models/ventilator.md「検証の表」)。
//! ほぼ線形の肺(`common::linear`)・努力なしで、式と突き合わせる。実測値は `--nocapture` で表示する。

mod common;

use common::*;
use serde_json::json;
use sim_ventilator::circuit::tube::Tube;
use sim_ventilator::machine::CycledBy;

/// PEEP 5・1 回換気量 500 mL・吸気時間 1.0 秒(流量 0.5 L/s)・内径 8.0 mm。
/// 回数 6(呼気 9 秒)にして、吐ききれずに残る量を小さくする。気道内圧の上限は 80 に上げる
fn vcv(compliance_ml: f64, resistance: f64, cc_ulpc: u32, pause_ms: u32) -> serde_json::Value {
    let mut scenario = linear(compliance_ml, resistance, resistance);
    set(&mut scenario, "/circuit/cc_ulpc", cc_ulpc);
    set(
        &mut scenario,
        "/machine/settings",
        json!({ "mode": "VCV", "vt_ml": 500, "rate_bpm": 6, "ti_ms": 1000, "pause_ms": pause_ms }),
    );
    set(
        &mut scenario,
        "/machine/alarm_limits",
        json!({ "paw_high_ccm": 8000 }),
    );
    scenario
}

/// 流量の相の長さ(ms)
const FLOW_MS: usize = 1000;
/// 気道抵抗(cmH2O/(L/s))とコンプライアンス(mL/cmH2O)の組
const LUNGS: [(f64, f64); 3] = [(10.0, 50.0), (30.0, 100.0), (50.0, 50.0)];
const CIRCUITS: [u32; 3] = [500, 1500, 2900];
const PAUSES: [u32; 3] = [0, 300, 500];

/// 流量の相の終わりの、式の値と実測
struct Peak {
    /// 流量の相の終わりに Y ピースを通っていた流量(L/min)
    end_flow_lpm: f64,
    /// 流量の相の間に Y ピースを通った量(mL)
    volume_ml: f64,
    /// 吸気の始まりに、呼気の終わりの回路の圧との釣り合いより多く肺に残っていた量 ÷ コンプライアンス(cmH2O)
    trapped_cmh2o: f64,
    /// `PEEP + 流量 × 抵抗(チューブは 2 乗の項つき)+ 量 ÷ コンプライアンス`。
    /// PEEP は、呼気の終わりの回路の圧(設定の PEEP + 基礎流が呼気弁を通る分 0.13 cmH2O)
    ideal_cmh2o: f64,
    /// 実測のピーク圧 − 式(cmH2O)
    diff_cmh2o: f64,
    /// 実測のピーク圧 − 設定の PEEP をそのまま使った式(cmH2O。表示するだけ)
    diff_set_peep_cmh2o: f64,
}

fn peak_against_equation(sim: &sim_ventilator::Sim, breath: &Breath, lung: (f64, f64)) -> Peak {
    let (resistance, compliance_ml) = lung;
    let tube = Tube::new(8.0, 8.0, 0.0);
    let end_flow_lps = f64::from(breath.sensed[FLOW_MS - 1].q_y_mlpm) / 60_000.0;
    let volume_ml: f64 = breath.sensed[..FLOW_MS]
        .iter()
        .map(|s| f64::from(s.q_y_mlpm) / 60_000.0)
        .sum();
    // 呼気の終わりの回路の圧: 設定の PEEP 5 + 基礎流(4 L/min)が呼気弁(2.0 cmH2O/(L/s))を通る分
    let peep_cmh2o = 5.0 + base_flow_cmh2o(2.0);
    let above_peep_cmh2o =
        resistance * end_flow_lps + tube.dp_cmh2o(end_flow_lps) + volume_ml / compliance_ml;
    let ideal_cmh2o = peep_cmh2o + above_peep_cmh2o;
    let relaxed_l = sim.debug_plant().lung.compartments[0].static_volume_l(peep_cmh2o);
    Peak {
        end_flow_lpm: end_flow_lps * 60.0,
        volume_ml,
        trapped_cmh2o: (breath.lung_start_l - relaxed_l) * 1000.0 / compliance_ml,
        ideal_cmh2o,
        diff_cmh2o: breath.peak_cmh2o() - ideal_cmh2o,
        diff_set_peep_cmh2o: breath.peak_cmh2o() - 5.0 - above_peep_cmh2o,
    }
}

/// ピークは流量の相の終わりに来る。
/// ポーズが無ければ、流量の相の最後の刻みの圧がそのままピーク。
/// ポーズがあるときは、吸気弁が閉じるまでの遅れ(時定数 15 ms)の間に、回路の圧が 0.01 cmH2O(測定値の 1 目盛り)だけ
/// 上がることがあるので、「ポーズの最初の刻みまでに来て、流量の相の最後の刻みとの差が 1 目盛り以内」で確かめる
fn assert_peak_at_flow_end(breath: &Breath, pause_ms: u32, name: &str) {
    let end_ccm = breath.sensed[FLOW_MS - 1].py_ccm;
    let peak_ccm = breath.measure.peak_ccm;
    if pause_ms == 0 {
        assert_eq!(end_ccm, peak_ccm, "{name}: ピークが流量の相の終わりにない");
        return;
    }
    let first_at = breath.sensed.iter().position(|s| s.py_ccm == peak_ccm);
    assert!(
        first_at.is_some_and(|at| at <= FLOW_MS) && peak_ccm - end_ccm <= 1,
        "{name}: ピーク {peak_ccm} が {first_at:?} 刻み目(流量の相の終わりの圧 {end_ccm})"
    );
}

/// 量規定のピーク圧が `PEEP + 流量 × 抵抗 + 量 ÷ コンプライアンス` と ± 0.5 cmH2O で合う。
/// 流量は、流量の相の終わりに Y ピースを通っていた流量の実測(回路の補正の上乗せで、設定より少し多い)。
/// 量は、Y ピースを通った量。ピークは流量の相の終わりに来る。
/// 式の PEEP は、呼気の終わりの回路の圧(設定の PEEP + 基礎流が呼気弁を通る分 0.13 cmH2O)。
/// 設定の PEEP をそのまま使った式との差も表示する
#[test]
fn peak_pressure_matches_equation() {
    let mut worst: f64 = 0.0;
    let mut worst_set_peep: f64 = 0.0;
    for lung in LUNGS {
        for cc_ulpc in CIRCUITS {
            for pause_ms in PAUSES {
                let mut sim = sim(&vcv(lung.1, lung.0, cc_ulpc, pause_ms));
                let breath = settled_breath(&mut sim, 0);
                let peak = peak_against_equation(&sim, &breath, lung);
                let name = format!("R {} C {} Cc {cc_ulpc} ポーズ {pause_ms}", lung.0, lung.1);
                println!(
                    "ピーク圧 {name}: 実測 {:.2} 式 {:.2}(差 {:+.2}・設定の PEEP での差 {:+.2})終わりの流量 {:.1} L/min・量 {:.1} mL・残っていた量の分 {:.2} cmH2O",
                    breath.peak_cmh2o(),
                    peak.ideal_cmh2o,
                    peak.diff_cmh2o,
                    peak.diff_set_peep_cmh2o,
                    peak.end_flow_lpm,
                    peak.volume_ml,
                    peak.trapped_cmh2o
                );
                assert!(
                    peak.diff_cmh2o.abs() < 0.5,
                    "{name}: 差 {:+.2}",
                    peak.diff_cmh2o
                );
                assert_peak_at_flow_end(&breath, pause_ms, &name);
                worst = worst.max(peak.diff_cmh2o.abs());
                worst_set_peep = worst_set_peep.max(peak.diff_set_peep_cmh2o.abs());
            }
        }
    }
    println!(
        "ピーク圧と式の差の最大: {worst:.2} cmH2O(27 組)。設定の PEEP をそのまま使った式では {worst_set_peep:.2} cmH2O"
    );
}

/// 気道抵抗が高くても、立ち上がりに尖りが出ない: 圧は流量の相の終わりまで上がり続け、ピークは終わりにある
#[test]
fn no_spike_at_the_rise_with_high_resistance() {
    for (resistance, compliance_ml) in [(30.0, 100.0), (50.0, 50.0)] {
        for cc_ulpc in CIRCUITS {
            for pause_ms in PAUSES {
                let mut sim = sim(&vcv(compliance_ml, resistance, cc_ulpc, pause_ms));
                let breath = settled_breath(&mut sim, 0);
                let name =
                    format!("R {resistance} C {compliance_ml} Cc {cc_ulpc} ポーズ {pause_ms}");
                let early = (0..300)
                    .map(|ms| breath.sensed[ms].py_ccm)
                    .max()
                    .unwrap_or(0);
                assert_peak_at_flow_end(&breath, pause_ms, &name);
                assert!(early < breath.measure.peak_ccm);
                // 立ち上がりの後(0.3 秒から)は、下がらずに上がり続ける
                for ms in 300..FLOW_MS - 1 {
                    assert!(
                        breath.sensed[ms + 1].py_ccm >= breath.sensed[ms].py_ccm - 1,
                        "{name}: {ms} ms で圧が下がった"
                    );
                }
            }
        }
    }
}

/// 回路のコンプライアンス 0.5 / 1.5 / 2.9・ポーズ 0 / 0.3 / 0.5 秒・気道抵抗 10〜50 のどの組でも、
/// Y ピースを通った量が設定の ± 5 %(準備の時間の後 = 2 呼吸目から後)
#[test]
fn delivered_volume_within_5_percent() {
    let (mut least, mut most) = (i32::MAX, i32::MIN);
    for (resistance, compliance_ml) in LUNGS {
        for cc_ulpc in CIRCUITS {
            for pause_ms in PAUSES {
                let mut sim = sim(&vcv(compliance_ml, resistance, cc_ulpc, pause_ms));
                for _ in 0..3 {
                    let breath = settled_breath(&mut sim, 0);
                    let lung_ml = breath.lung_gain_l(breath.insp_ms()) * 1000.0;
                    println!(
                        "量 R {resistance} C {compliance_ml} Cc {cc_ulpc} ポーズ {pause_ms}: 吸気量 {} mL・呼気量 {} mL・肺に入った量 {lung_ml:.1} mL(設定 500)",
                        breath.measure.vti_ml, breath.measure.vte_ml
                    );
                    assert!((475..=525).contains(&breath.measure.vti_ml));
                    assert!((475..=525).contains(&breath.measure.vte_ml));
                    // リークが無いので、Y ピースを通った量 = 肺に入った量
                    assert!((lung_ml - f64::from(breath.measure.vti_ml)).abs() < 1.0);
                    least = least.min(breath.measure.vti_ml);
                    most = most.max(breath.measure.vti_ml);
                }
            }
        }
    }
    println!("量の範囲: {least}〜{most} mL(27 組 × 3 呼吸。設定 500)");
}

/// 漸減の流量: 吸気弁の流量が、最大(VT ÷ (0.75 · Ti) = 40 L/min)から最大の 50 % へ直線で下がる。量は矩形と同じ。
/// (Y ピースの流量は、回路の圧縮と戻りのぶん形が変わるので、形は吸気弁の流量で確かめる)
#[test]
fn decelerating_flow_shape() {
    let mut scenario = vcv(50.0, 10.0, 1500, 0);
    set(
        &mut scenario,
        "/machine/settings/flow_shape",
        "decelerating",
    );
    let mut sim = sim(&scenario);
    let breath = settled_breath(&mut sim, 0);
    // 弁の遅れが落ち着いた 100 ms と、終わりの手前。一定の上乗せは、差を取ると消える
    let early = f64::from(breath.sensed[100].q_in_mlpm);
    let late = f64::from(breath.sensed[995].q_in_mlpm);
    let expected_drop = 40_000.0 * 0.5 * 0.895;
    println!(
        "漸減: 吸気弁の流量 100 ms {early} mL/min・995 ms {late} mL/min・下がり {}(式 {expected_drop})・吸気量 {} mL",
        early - late,
        breath.measure.vti_ml
    );
    assert!((early - late - expected_drop).abs() < 300.0);
    // 上乗せを引くと、始めは最大の近く・終わりは最大の半分の近く
    assert!((36_000.0..41_000.0).contains(&early));
    assert!((20_000.0..23_500.0).contains(&late));
    assert!((475..=525).contains(&breath.measure.vti_ml));
}

/// 気道内圧が上限に達したら、その場で吸気を打ち切る
#[test]
fn pressure_limit_cuts_inspiration() {
    let mut scenario = vcv(50.0, 50.0, 1500, 0);
    set(
        &mut scenario,
        "/machine/alarm_limits",
        json!({ "paw_high_ccm": 3000 }),
    );
    let mut sim = sim(&scenario);
    let breath = settled_breath(&mut sim, 0);
    println!(
        "上限 30: ピーク {:.2}・吸気 {} ms・吸気量 {} mL",
        breath.peak_cmh2o(),
        breath.measure.insp_ms,
        breath.measure.vti_ml
    );
    assert_eq!(breath.cycled_by, CycledBy::PressureLimit);
    assert!(breath.measure.insp_ms < 1000);
    assert!(breath.measure.vti_ml < 400);
    // 上限に達した刻みで終わるので、行き過ぎは 1 刻みぶんだけ
    assert!((3000..3050).contains(&breath.measure.peak_ccm));
    assert!(sim.metrics().pressure_limit_breaths >= 1);
    // 打ち切っても、次の吸気は周期どおり
    assert_eq!(breath.measure.insp_ms + breath.measure.exp_ms, 10_000);
}
