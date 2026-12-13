//! 循環(簡易。docs/models/ventilator.md「循環(簡易)」)。数値は学習用の近似で、監修で決める。
//!
//! ```text
//! 心拍出量 Q̇ = Q̇0 × clamp( 1 − 0.06 × vol × ΔPpl ,  0.2 , 1.3 )
//! 平均血圧  = 基準の血圧 × (Q̇ / Q̇0)^0.7
//! 心拍数    = min( 160 , 基準の心拍数 × (1 + 0.5 × (1 − Q̇/Q̇0)) + 0.5 × max(0, 90 − SpO2) )
//! ```
//!
//! `ΔPpl` は、胸腔内圧の重み付け平均の 20 秒の遅れから、準備の時間の終わりの値を引いたもの。

/// 胸腔内圧 1 cmH2O あたりの心拍出量の下がり(循環血液量がふつうのとき)
const CO_PER_CMH2O: f64 = 0.06;
const CO_RATIO_MIN: f64 = 0.2;
const CO_RATIO_MAX: f64 = 1.3;
const MAP_EXPONENT: f64 = 0.7;
const HR_MAX_BPM: f64 = 160.0;

/// 症例の循環の値(開始の状態)
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct CirculationParams {
    /// 基準の心拍出量(L/min)
    pub q0_lpm: f64,
    /// 基準の平均血圧(mmHg)
    pub map0_mmhg: f64,
    /// 基準の心拍数(/分)
    pub hr0_bpm: f64,
    /// 循環血液量の状態(1 = ふつう、2 = 少ない、0.5 = 多い)
    pub vol: f64,
}

impl CirculationParams {
    /// 心拍出量の基準に対する割合
    pub fn co_ratio(&self, delta_ppl_cmh2o: f64) -> f64 {
        (1.0 - CO_PER_CMH2O * self.vol * delta_ppl_cmh2o).clamp(CO_RATIO_MIN, CO_RATIO_MAX)
    }

    /// 平均血圧(mmHg)
    pub fn map_mmhg(&self, ratio: f64) -> f64 {
        self.map0_mmhg * libm::pow(ratio, MAP_EXPONENT)
    }

    /// 心拍数(/分)。`spo2_pct` は SpO2(%)
    pub fn hr_bpm(&self, ratio: f64, spo2_pct: f64) -> f64 {
        (self.hr0_bpm * (1.0 + 0.5 * (1.0 - ratio)) + 0.5 * (90.0 - spo2_pct).max(0.0))
            .min(HR_MAX_BPM)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn params(vol: f64) -> CirculationParams {
        CirculationParams {
            q0_lpm: 5.0,
            map0_mmhg: 80.0,
            hr0_bpm: 80.0,
            vol,
        }
    }

    /// 仕様書の確かめ: 心拍出量 0.75 → 平均血圧 0.82、0.85 → 0.89、0.70 → 0.78、下限 0.2 → 0.324
    #[test]
    fn spec_examples() {
        let p = params(1.0);
        assert_eq!(p.co_ratio(0.0), 1.0);
        assert!((p.co_ratio(4.0) - 0.76).abs() < 1e-12);
        assert!((p.co_ratio(2.5) - 0.85).abs() < 1e-12);
        assert!((params(2.0).co_ratio(2.5) - 0.70).abs() < 1e-12);
        assert_eq!(p.co_ratio(50.0), 0.2);
        assert_eq!(p.co_ratio(-20.0), 1.3);
        for (ratio, map) in [(0.75, 0.818), (0.82, 0.870), (0.64, 0.732), (0.2, 0.324)] {
            assert!((p.map_mmhg(ratio) / 80.0 - map).abs() < 0.001, "{ratio}");
        }
        assert!((p.hr_bpm(1.0, 97.0) - 80.0).abs() < 1e-12);
        assert!((p.hr_bpm(0.5, 80.0) - (100.0 + 5.0)).abs() < 1e-12);
        assert!((p.hr_bpm(0.2, 50.0) - (112.0 + 20.0)).abs() < 1e-12);
        assert_eq!(p.hr_bpm(0.2, 0.0), 157.0);
        assert_eq!(p.hr_bpm(0.2, -100.0), 160.0);
    }
}
