//! 量の制御(量規定の吸気の流量の指令)。
//!
//! 流量の指令 = 流量の形(矩形か、終わりが最大の 50 % の漸減)+ 一定の上乗せ。流量の相は時間(吸気時間)で終える。
//!
//! 上乗せは、回路の圧縮に取られる分の補正で、
//! 「前の呼吸の(流量の相の終わりの Y ピースの圧 − PEEP)× 回路のコンプライアンス ÷ 流量の相の時間」。
//! 最初の呼吸は 0。指令の平均(1 回換気量 ÷ 吸気時間)の 30 % まで。
//! その場の圧の傾きから足す形(`Cc × dPy/dt`)にしないのは、弁の遅れと合わさって利得 1 の正帰還になり、
//! 気道抵抗が高いと立ち上がりで行き過ぎるため(チューブがふさがると流量が増え続ける)。

use super::settings::FlowShape;
use super::valve::max_flow_lps;
use crate::units::{div_round, mlpm_to_lps};

/// 上乗せの上限(指令の平均に対する %)
const BOOST_CAP_PCT: i64 = 30;

/// 流量の形だけの指令(L/s)。`elapsed_ms` は吸気の始まりからの時間。
/// 矩形は `VT / Ti`。漸減は、最大から最大の 50 % まで直線で下がり、積分が `VT` になる(最大 = `VT / (0.75 · Ti)`)
pub fn shape_flow_lps(shape: FlowShape, vt_ml: u32, ti_ms: u32, elapsed_ms: u32) -> f64 {
    // mL ÷ ms = L/s
    let mean_lps = f64::from(vt_ml) / f64::from(ti_ms);
    match shape {
        FlowShape::Square => mean_lps,
        FlowShape::Decelerating => {
            let progress = f64::from(elapsed_ms.min(ti_ms)) / f64::from(ti_ms);
            mean_lps / 0.75 * (1.0 - 0.5 * progress)
        }
    }
}

/// 回路の圧縮の分の上乗せ(mL/min)。整数で計算する。
/// `compress_ccm` は、前の呼吸の「流量の相の終わりの Y ピースの圧 − PEEP」(0.01 cmH2O。最初の呼吸は 0)
pub fn boost_mlpm(compress_ccm: i32, cc_ulpc: u32, vt_ml: u32, ti_ms: u32) -> i32 {
    let ti_ms = i64::from(ti_ms.max(1));
    // 0.01 cmH2O × µL/cmH2O ÷ ms = 10⁻⁵ L/s = 0.6 mL/min
    let boost = div_round(
        i64::from(compress_ccm.max(0)) * i64::from(cc_ulpc) * 3,
        5 * ti_ms,
    );
    // 指令の平均 = VT ÷ Ti(mL/ms = 60,000 mL/min)
    let cap = i64::from(vt_ml) * 60_000 * BOOST_CAP_PCT / (100 * ti_ms);
    i32::try_from(boost.min(cap)).unwrap_or(0)
}

/// 流量の相の吸気弁の指令(L/s)。弁が出せる範囲に収める
pub fn command_lps(
    shape: FlowShape,
    vt_ml: u32,
    ti_ms: u32,
    elapsed_ms: u32,
    boost_mlpm: i32,
) -> f64 {
    let command = shape_flow_lps(shape, vt_ml, ti_ms, elapsed_ms) + mlpm_to_lps(boost_mlpm);
    command.clamp(0.0, max_flow_lps())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn square_flow() {
        assert_eq!(shape_flow_lps(FlowShape::Square, 500, 1000, 0), 0.5);
        assert_eq!(shape_flow_lps(FlowShape::Square, 500, 1000, 999), 0.5);
    }

    /// 漸減は終わりが最大の 50 % で、積分が 1 回換気量になる
    #[test]
    fn decelerating_flow_integrates_to_vt() {
        let (vt_ml, ti_ms) = (600, 1200);
        let first = shape_flow_lps(FlowShape::Decelerating, vt_ml, ti_ms, 0);
        let last = shape_flow_lps(FlowShape::Decelerating, vt_ml, ti_ms, ti_ms);
        assert!((last / first - 0.5).abs() < 1e-12);
        // 刻みの中央の値で積分する
        let mut volume_l = 0.0;
        for elapsed in 0..ti_ms {
            let a = shape_flow_lps(FlowShape::Decelerating, vt_ml, ti_ms, elapsed);
            let b = shape_flow_lps(FlowShape::Decelerating, vt_ml, ti_ms, elapsed + 1);
            volume_l += 0.5 * (a + b) * 0.001;
        }
        assert!((volume_l - 0.6).abs() < 1e-9, "{volume_l}");
    }

    /// 上乗せ = (流量の相の終わりの圧 − PEEP)× Cc ÷ 流量の相の時間
    #[test]
    fn boost_from_previous_breath() {
        // 20 cmH2O × 1.5 mL/cmH2O ÷ 1.0 秒 = 30 mL/s = 1800 mL/min
        assert_eq!(boost_mlpm(2000, 1500, 500, 1000), 1800);
        // 最初の呼吸(前の値が無い)は 0。負の差も 0
        assert_eq!(boost_mlpm(0, 1500, 500, 1000), 0);
        assert_eq!(boost_mlpm(-300, 1500, 500, 1000), 0);
        // 指令に足される
        let with = command_lps(FlowShape::Square, 500, 1000, 10, 1800);
        assert!((with - 0.53).abs() < 1e-12);
    }

    /// 上乗せは、指令の平均の 30 % まで
    #[test]
    fn boost_is_capped() {
        // 指令の平均 = 100 mL ÷ 1.0 秒 = 6000 mL/min。30 % = 1800
        assert_eq!(boost_mlpm(6000, 2900, 100, 1000), 1800);
        assert_eq!(boost_mlpm(1000, 2900, 100, 1000), 1740);
    }

    #[test]
    fn command_stays_within_valve_range() {
        let huge = command_lps(FlowShape::Square, 2000, 300, 0, 0);
        assert_eq!(huge, max_flow_lps());
    }
}
