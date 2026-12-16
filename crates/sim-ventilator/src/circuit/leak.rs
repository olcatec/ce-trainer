//! リーク(回路・マスクの縁・カフ漏れ・NPPV の呼気ポート)。
//!
//! ```text
//! |P| ≥ 1 cmH2O:  q_leak = sign(P) · k · |P|^n
//! |P| < 1 cmH2O:  q_leak = k · P                        (0 の近くは直線でつなぐ。傾きが発散しない)
//! (P は cmH2O、q は L/min。ここで L/s に直して返す)
//! ```
//!
//! 圧が負のときは、外から吸い込む(流量が負)。

/// 1 か所のリーク
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Leak {
    /// 係数 `k`(1 cmH2O での流量。L/min)
    k_lpm: f64,
    /// 指数 `n`
    n: f64,
    /// 指数がちょうど 0.5 のとき(平方根で計算する)。整数の指定から決めるので、浮動小数の比較にならない
    n_is_half: bool,
}

impl Leak {
    /// `k_centi` は係数 `k` の 100 倍(7.3 = 730)、`n_centi` は指数 `n` の 100 倍(0.5 = 50)
    pub fn new(k_centi: u32, n_centi: u32) -> Self {
        Leak {
            k_lpm: f64::from(k_centi) / 100.0,
            n: f64::from(n_centi) / 100.0,
            n_is_half: n_centi == 50,
        }
    }

    fn power(&self, magnitude_cmh2o: f64) -> f64 {
        if self.n_is_half {
            magnitude_cmh2o.sqrt()
        } else {
            libm::pow(magnitude_cmh2o, self.n)
        }
    }

    /// 圧 `p_cmh2o` で外へ漏れる流量(L/s。圧が負なら負 = 吸い込み)
    pub fn flow_lps(&self, p_cmh2o: f64) -> f64 {
        let magnitude = p_cmh2o.abs();
        let lpm = if magnitude < 1.0 {
            self.k_lpm * p_cmh2o
        } else if p_cmh2o < 0.0 {
            -self.k_lpm * self.power(magnitude)
        } else {
            self.k_lpm * self.power(magnitude)
        };
        lpm / 60.0
    }

    /// その圧での傾き dq/dP(L/s/cmH2O)。Y ピースの圧の半陰の積分で使う
    pub fn slope_lps_per_cmh2o(&self, p_cmh2o: f64) -> f64 {
        let magnitude = p_cmh2o.abs();
        let lpm = if magnitude < 1.0 {
            self.k_lpm
        } else {
            self.k_lpm * self.n * self.power(magnitude) / magnitude
        };
        lpm / 60.0
    }

    /// 流量と傾きを一緒に出す(べき乗を 1 回だけ計算する。値は `flow_lps`・`slope_lps_per_cmh2o` と同じ)
    pub fn flow_and_slope_lps(&self, p_cmh2o: f64) -> (f64, f64) {
        let magnitude = p_cmh2o.abs();
        if magnitude < 1.0 {
            return (self.k_lpm * p_cmh2o / 60.0, self.k_lpm / 60.0);
        }
        let power = self.power(magnitude);
        let flow_lpm = if p_cmh2o < 0.0 {
            -self.k_lpm * power
        } else {
            self.k_lpm * power
        };
        (
            flow_lpm / 60.0,
            self.k_lpm * self.n * power / magnitude / 60.0,
        )
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// 流量と傾きを一緒に出しても、別々に出した値と同じ(ビットまで)
    #[test]
    fn combined_matches_separate() {
        for leak in [Leak::new(730, 56), Leak::new(1500, 50)] {
            for p in [-12.0, -0.5, 0.0, 0.3, 1.0, 4.0, 10.7, 25.0] {
                let (flow, slope) = leak.flow_and_slope_lps(p);
                assert_eq!(flow.to_bits(), leak.flow_lps(p).to_bits());
                assert_eq!(slope.to_bits(), leak.slope_lps_per_cmh2o(p).to_bits());
            }
        }
    }

    /// NPPV の呼気ポート(k 7.3・n 0.56)は 10 cmH2O で 約 27 L/min
    #[test]
    fn exhalation_port_example() {
        let port = Leak::new(730, 56);
        let lpm = port.flow_lps(10.0) * 60.0;
        assert!((lpm - 26.5).abs() < 0.5, "{lpm}");
    }

    /// 1 cmH2O で、直線とべき乗がつながる
    #[test]
    fn continuous_at_one() {
        for leak in [Leak::new(730, 56), Leak::new(3000, 50)] {
            let below = leak.flow_lps(1.0 - 1e-9);
            let above = leak.flow_lps(1.0 + 1e-9);
            assert!((below - above).abs() < 1e-8);
            let below = leak.flow_lps(-1.0 + 1e-9);
            let above = leak.flow_lps(-1.0 - 1e-9);
            assert!((below - above).abs() < 1e-8);
        }
    }

    /// 0 の近くは直線(傾きが発散しない)。負の圧では吸い込む
    #[test]
    fn linear_near_zero_and_odd() {
        let leak = Leak::new(3000, 50);
        assert_eq!(leak.flow_lps(0.0), 0.0);
        assert!((leak.flow_lps(0.5) * 60.0 - 15.0).abs() < 1e-12);
        assert!((leak.slope_lps_per_cmh2o(0.0) * 60.0 - 30.0).abs() < 1e-12);
        for p in [0.2, 0.9, 1.0, 4.0, 25.0] {
            assert_eq!(leak.flow_lps(-p), -leak.flow_lps(p));
            assert!(leak.flow_lps(p) > 0.0);
        }
        // n = 0.5: 4 cmH2O で k × 2
        assert!((leak.flow_lps(4.0) * 60.0 - 60.0).abs() < 1e-12);
    }

    /// 傾きは数値微分と合う(1 cmH2O より上)
    #[test]
    fn slope_matches_numeric() {
        for leak in [Leak::new(730, 56), Leak::new(3000, 50)] {
            for p in [2.0, 10.0, -6.0] {
                let numeric = (leak.flow_lps(p + 1e-6) - leak.flow_lps(p - 1e-6)) / 2e-6;
                assert!((leak.slope_lps_per_cmh2o(p) - numeric).abs() < 1e-7);
            }
        }
    }

    /// 係数 0 は漏れない
    #[test]
    fn zero_coefficient() {
        let leak = Leak::new(0, 50);
        assert_eq!(leak.flow_lps(20.0), 0.0);
        assert_eq!(leak.slope_lps_per_cmh2o(20.0), 0.0);
    }
}
