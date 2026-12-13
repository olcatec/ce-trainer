//! 気管チューブと人工鼻。
//!
//! ```text
//! Py − Ptr = (Rhme + K1) · q + K2 · q · |q|            (q は Y ピースから気管への流量)
//! K1 = 0.734 × (D / 10 mm)^(−3.6)  [cmH2O/(L/s)]、 K2 = 4 × K1  [cmH2O/(L/s)²]
//! 内腔が狭くなったとき:  K1・K2 とも × (D / Deff)^5
//! ```

/// 内径 10 mm のチューブの線形の項(cmH2O/(L/s))
const K1_AT_10MM_CPLS: f64 = 0.734;
/// 内径への指数
const DIAMETER_EXPONENT: f64 = -3.6;
/// K2 ÷ K1(s/L)
const K2_PER_K1: f64 = 4.0;
/// 内腔が狭くなったときの指数
const NARROWING_EXPONENT: f64 = 5.0;

/// 気管チューブ(と人工鼻)の、圧差と流量の関係
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Tube {
    /// 流量に比例する項 `Rhme + K1`(cmH2O/(L/s))
    pub r1_cpls: f64,
    /// 流量の 2 乗の項 `K2`(cmH2O/(L/s)²)
    pub k2_cpls2: f64,
}

impl Tube {
    /// `id_mm` は内径、`deff_mm` は狭くなった内腔の径(狭くなっていなければ内径と同じ)、
    /// `rhme_cpls` は人工鼻の抵抗(加温加湿器は 0)
    pub fn new(id_mm: f64, deff_mm: f64, rhme_cpls: f64) -> Self {
        let narrowing = libm::pow(id_mm / deff_mm, NARROWING_EXPONENT);
        let k1_cpls = Self::k1_cpls(id_mm) * narrowing;
        Tube {
            r1_cpls: rhme_cpls + k1_cpls,
            k2_cpls2: K2_PER_K1 * k1_cpls,
        }
    }

    /// 狭くなっていないチューブの `K1`(cmH2O/(L/s))
    pub fn k1_cpls(id_mm: f64) -> f64 {
        K1_AT_10MM_CPLS * libm::pow(id_mm / 10.0, DIAMETER_EXPONENT)
    }

    /// 流量 → 圧差 `Py − Ptr`(cmH2O)
    pub fn dp_cmh2o(&self, q_lps: f64) -> f64 {
        self.r1_cpls * q_lps + self.k2_cpls2 * q_lps * q_lps.abs()
    }

    /// 圧差 `Py − Ptr` → 流量(L/s)。`dp_cmh2o` の逆関数。
    /// 2 次方程式の解を、`K2` が 0 でも割り算が壊れない形で書く
    pub fn flow_lps(&self, dp_cmh2o: f64) -> f64 {
        let magnitude = dp_cmh2o.abs();
        let root = (self.r1_cpls * self.r1_cpls + 4.0 * self.k2_cpls2 * magnitude).sqrt();
        let q_lps = 2.0 * magnitude / (self.r1_cpls + root);
        if dp_cmh2o < 0.0 { -q_lps } else { q_lps }
    }

    /// その流量での傾き dq/d(Py − Ptr)(L/s/cmH2O)
    pub fn conductance(&self, q_lps: f64) -> f64 {
        self.conductance_in_series(q_lps, 0.0)
    }

    /// チューブの先に抵抗 `series_cpls`(肺の側の気道抵抗)を直列につないだときの傾き(L/s/cmH2O)。
    /// Y ピースの圧の半陰の積分で使う。チューブだけの傾きを使うと、流量が 0 の近くで傾きを大きく見積もりすぎて、
    /// 回路のコンプライアンスが見かけの上で大きくなる
    pub fn conductance_in_series(&self, q_lps: f64, series_cpls: f64) -> f64 {
        1.0 / (self.r1_cpls + 2.0 * self.k2_cpls2 * q_lps.abs() + series_cpls)
    }

    /// チューブの先で、抵抗 `series_cpls`(肺の側)と、傾き `shunt_lps_per_cmh2o` の漏れ(カフ漏れ)が並列に
    /// つながっているときの傾き(L/s/cmH2O)。漏れの傾きが 0 なら `conductance_in_series` と同じ
    pub fn conductance_with_shunt(
        &self,
        q_lps: f64,
        series_cpls: f64,
        shunt_lps_per_cmh2o: f64,
    ) -> f64 {
        let tube_cpls = self.r1_cpls + 2.0 * self.k2_cpls2 * q_lps.abs();
        // 肺の側の抵抗が 0 のときは、チューブだけの傾き(漏れと並列にしても、気管の圧は肺で決まる)
        if series_cpls <= 0.0 {
            return 1.0 / tube_cpls;
        }
        1.0 / (tube_cpls + 1.0 / (1.0 / series_cpls + shunt_lps_per_cmh2o))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// 検証の表: 内径 7.0 / 7.5 / 8.0 mm の 1 L/s での圧差は 13.3 / 10.3 / 8.2 cmH2O
    #[test]
    fn pressure_drop_table() {
        for (id_mm, expected) in [(7.0, 13.3), (7.5, 10.3), (8.0, 8.2)] {
            let tube = Tube::new(id_mm, id_mm, 0.0);
            let dp = tube.dp_cmh2o(1.0);
            assert!((dp - expected).abs() < 0.06, "{id_mm} mm: {dp}");
        }
    }

    #[test]
    fn flow_is_the_inverse_of_pressure_drop() {
        let tube = Tube::new(7.5, 7.5, 2.0);
        for q in [-2.5, -0.4, -1e-6, 0.0, 1e-6, 0.3, 1.0, 3.3] {
            let dp = tube.dp_cmh2o(q);
            assert!((tube.flow_lps(dp) - q).abs() < 1e-12, "{q}");
        }
        // 向きを変えると符号だけが変わる
        assert_eq!(tube.dp_cmh2o(-0.7), -tube.dp_cmh2o(0.7));
    }

    /// 傾きは数値微分と合う
    #[test]
    fn conductance_matches_numeric_slope() {
        let tube = Tube::new(8.0, 8.0, 0.0);
        for q in [0.0, 0.2, 1.0] {
            let dp = tube.dp_cmh2o(q);
            let numeric = (tube.flow_lps(dp + 1e-6) - tube.flow_lps(dp - 1e-6)) / 2e-6;
            assert!((tube.conductance(q) - numeric).abs() < 1e-5, "{q}");
        }
    }

    /// 直列の抵抗は、傾きの分母に足される
    #[test]
    fn conductance_with_series_resistance() {
        let tube = Tube::new(8.0, 8.0, 0.0);
        let alone = tube.conductance(0.3);
        let with_airway = tube.conductance_in_series(0.3, 10.0);
        assert!((1.0 / with_airway - 1.0 / alone - 10.0).abs() < 1e-12);
        assert_eq!(tube.conductance_in_series(0.3, 0.0), alone);
    }

    /// 人工鼻は線形の項にだけ足される
    #[test]
    fn hme_adds_to_linear_term() {
        let plain = Tube::new(8.0, 8.0, 0.0);
        let with_hme = Tube::new(8.0, 8.0, 2.5);
        assert!((with_hme.r1_cpls - plain.r1_cpls - 2.5).abs() < 1e-12);
        assert_eq!(with_hme.k2_cpls2, plain.k2_cpls2);
    }

    /// 内腔が狭くなると、K1・K2 とも (D / Deff)^5 倍。Deff = D なら元の式と同じ
    #[test]
    fn narrowing_scales_both_terms() {
        let open = Tube::new(8.0, 8.0, 0.0);
        let narrow = Tube::new(8.0, 6.0, 0.0);
        let factor = libm::pow(8.0 / 6.0, 5.0);
        assert!((narrow.r1_cpls / open.r1_cpls - factor).abs() < 1e-9);
        assert!((narrow.k2_cpls2 / open.k2_cpls2 - factor).abs() < 1e-9);
        assert!((open.r1_cpls - Tube::k1_cpls(8.0)).abs() < 1e-12);
    }

    /// 2 乗の項が 0 でも(線形の抵抗だけでも)解ける
    #[test]
    fn linear_only() {
        let tube = Tube {
            r1_cpls: 2.0,
            k2_cpls2: 0.0,
        };
        assert_eq!(tube.flow_lps(3.0), 1.5);
        assert_eq!(tube.flow_lps(-3.0), -1.5);
    }
}
