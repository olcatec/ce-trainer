//! 肺の圧–量曲線(S 字。Venegas の式)と、その逆関数。
//!
//! ```text
//! s(P)   = 1 / (1 + e^(−(P − c)/d))
//! V(PL)  = b · ( s(PL) − s(PL0) )          (PL0 は力を抜いたときの経肺圧。V(PL0) = 0)
//! PL(V)  = c + d · ln( s / (1 − s) )、 s = V / b + s(PL0)
//! ```
//!
//! `s` が 0.02 より小さい・0.98 より大きい所は、その点の傾きのまま直線で延ばす(対数が発散しないように)。

/// これより外は直線で延ばす
pub const S_LOW: f64 = 0.02;
pub const S_HIGH: f64 = 0.98;

/// 1 つの区画の圧–量曲線。`b_l` には区画の取り分を掛けておく
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Curve {
    /// 上下の漸近線の差(L)
    pub b_l: f64,
    /// コンプライアンスが最大になる経肺圧(cmH2O)
    pub c_cmh2o: f64,
    /// 曲線の幅(cmH2O)
    pub d_cmh2o: f64,
    /// 力を抜いたときの経肺圧(cmH2O)
    pub pl0_cmh2o: f64,
    /// `s(PL0)`
    s0: f64,
    /// `s` が 0.02・0.98 になる経肺圧(cmH2O)
    p_low_cmh2o: f64,
    p_high_cmh2o: f64,
    /// 端(0.02・0.98)での傾き ds/dP(1/cmH2O)。両端で同じ値になる
    edge_slope: f64,
}

impl Curve {
    pub fn new(b_l: f64, c_cmh2o: f64, d_cmh2o: f64, pl0_cmh2o: f64) -> Self {
        let half_width_cmh2o = d_cmh2o * libm::log(S_HIGH / S_LOW);
        let mut curve = Curve {
            b_l,
            c_cmh2o,
            d_cmh2o,
            pl0_cmh2o,
            s0: 0.0,
            p_low_cmh2o: c_cmh2o - half_width_cmh2o,
            p_high_cmh2o: c_cmh2o + half_width_cmh2o,
            edge_slope: S_LOW * S_HIGH / d_cmh2o,
        };
        curve.s0 = curve.s(pl0_cmh2o);
        curve
    }

    /// 経肺圧 → `s`(端の外は直線)
    pub fn s(&self, pl_cmh2o: f64) -> f64 {
        if pl_cmh2o < self.p_low_cmh2o {
            S_LOW + self.edge_slope * (pl_cmh2o - self.p_low_cmh2o)
        } else if pl_cmh2o > self.p_high_cmh2o {
            S_HIGH + self.edge_slope * (pl_cmh2o - self.p_high_cmh2o)
        } else {
            1.0 / (1.0 + libm::exp(-(pl_cmh2o - self.c_cmh2o) / self.d_cmh2o))
        }
    }

    /// 経肺圧 → 量(L。力を抜いたときが 0)
    pub fn volume_l(&self, pl_cmh2o: f64) -> f64 {
        self.b_l * (self.s(pl_cmh2o) - self.s0)
    }

    /// 量 → 経肺圧(cmH2O)。`volume_l` の逆関数
    pub fn pl_cmh2o(&self, volume_l: f64) -> f64 {
        let s = volume_l / self.b_l + self.s0;
        if s < S_LOW {
            self.p_low_cmh2o + (s - S_LOW) / self.edge_slope
        } else if s > S_HIGH {
            self.p_high_cmh2o + (s - S_HIGH) / self.edge_slope
        } else {
            self.c_cmh2o + self.d_cmh2o * libm::log(s / (1.0 - s))
        }
    }

    /// その経肺圧でのコンプライアンス dV/dPL(L/cmH2O)
    pub fn compliance_lpc(&self, pl_cmh2o: f64) -> f64 {
        let slope = if pl_cmh2o < self.p_low_cmh2o || pl_cmh2o > self.p_high_cmh2o {
            self.edge_slope
        } else {
            let s = self.s(pl_cmh2o);
            s * (1.0 - s) / self.d_cmh2o
        };
        self.b_l * slope
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn normal() -> Curve {
        Curve::new(4.0, 8.0, 7.0, 3.0)
    }

    #[test]
    fn relaxed_volume_is_zero() {
        let curve = normal();
        assert!(curve.volume_l(3.0).abs() < 1e-12);
        assert!((curve.pl_cmh2o(0.0) - 3.0).abs() < 1e-9);
    }

    /// 逆関数の往復(端の外の直線の域も含める)
    #[test]
    fn inverse_round_trip() {
        for curve in [normal(), Curve::new(1.6, 14.0, 6.0, 2.0)] {
            let mut pl = -60.0;
            while pl <= 90.0 {
                let volume = curve.volume_l(pl);
                assert!(
                    (curve.pl_cmh2o(volume) - pl).abs() < 1e-8,
                    "PL = {pl} が往復で {} になった",
                    curve.pl_cmh2o(volume)
                );
                pl += 0.37;
            }
        }
    }

    /// 0.02・0.98 で、値と傾きがつながる
    #[test]
    fn joins_at_the_edges() {
        let curve = normal();
        let eps = 1e-6;
        for edge in [curve.p_low_cmh2o, curve.p_high_cmh2o] {
            let below = curve.s(edge - eps);
            let above = curve.s(edge + eps);
            assert!(
                (above - below).abs() < 1e-7,
                "値が飛んでいる: {below} {above}"
            );
            let slope_below = (curve.s(edge - eps) - curve.s(edge - 2.0 * eps)) / eps;
            let slope_above = (curve.s(edge + 2.0 * eps) - curve.s(edge + eps)) / eps;
            assert!(
                (slope_below - slope_above).abs() < 1e-4 * curve.edge_slope.max(1e-3),
                "傾きが飛んでいる: {slope_below} {slope_above}"
            );
            // 逆関数も同じ所でつながる
            let volume = curve.volume_l(edge);
            let d_volume = curve.b_l * 1e-9;
            let p_below = curve.pl_cmh2o(volume - d_volume);
            let p_above = curve.pl_cmh2o(volume + d_volume);
            assert!((p_above - p_below).abs() < 1e-5);
        }
        assert!((curve.s(curve.p_low_cmh2o) - S_LOW).abs() < 1e-12);
        assert!((curve.s(curve.p_high_cmh2o) - S_HIGH).abs() < 1e-12);
    }

    /// 端の外でも発散せず、単調に増える
    #[test]
    fn monotonic_and_finite_everywhere() {
        let curve = normal();
        let mut previous = curve.pl_cmh2o(-20.0);
        let mut volume = -19.9;
        while volume < 20.0 {
            let pl = curve.pl_cmh2o(volume);
            assert!(pl.is_finite());
            assert!(pl > previous);
            previous = pl;
            volume += 0.1;
        }
    }

    /// PL = c でコンプライアンスが最大(b / 4d)
    #[test]
    fn compliance_peaks_at_c() {
        let curve = normal();
        let peak = curve.compliance_lpc(8.0);
        assert!((peak - 4.0 / 28.0).abs() < 1e-12);
        assert!(curve.compliance_lpc(3.0) < peak);
        assert!(curve.compliance_lpc(20.0) < peak);
        // 数値微分と合う
        let numeric = (curve.volume_l(3.001) - curve.volume_l(2.999)) / 0.002;
        assert!((curve.compliance_lpc(3.0) - numeric).abs() < 1e-7);
    }
}
