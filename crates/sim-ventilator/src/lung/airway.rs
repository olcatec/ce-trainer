//! 気道の抵抗(区画と気管の間)。吸気と呼気で違う抵抗を持つ。
//!
//! ```text
//! 吸気(q ≥ 0):  Ptr − Palv = Rin · q
//! 呼気(q < 0):  |q| = min( (Palv − Ptr) / Rex ,  Qlim )
//! ```
//!
//! 抵抗は、気管チューブの分を含まない値。

/// 1 つの区画の気道
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Airway {
    /// 吸気の抵抗(cmH2O/(L/s))。全体の値を取り分で割ったもの
    pub rin_cpls: f64,
    /// 呼気の抵抗(cmH2O/(L/s))
    pub rex_cpls: f64,
}

impl Airway {
    /// `rin_total_cpls`・`rex_total_cpls` は 1 区画にまとめたときの値、`w` は区画の取り分(0〜1)
    pub fn new(rin_total_cpls: f64, rex_total_cpls: f64, w: f64) -> Self {
        Airway {
            rin_cpls: rin_total_cpls / w,
            rex_cpls: rex_total_cpls / w,
        }
    }

    /// 気管から区画への流量(L/s。吸気で正)。
    /// `qlim_lps` は呼気の流量の頭打ち(`None` は頭打ちなし。流量制限の無い症例)
    pub fn flow_lps(&self, ptr_cmh2o: f64, palv_cmh2o: f64, qlim_lps: Option<f64>) -> f64 {
        let dp_cmh2o = ptr_cmh2o - palv_cmh2o;
        if dp_cmh2o >= 0.0 {
            return dp_cmh2o / self.rin_cpls;
        }
        let out_lps = -dp_cmh2o / self.rex_cpls;
        match qlim_lps {
            Some(limit_lps) => -out_lps.min(limit_lps),
            None => -out_lps,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn inspiration_and_expiration_use_their_own_resistance() {
        let airway = Airway::new(4.0, 8.0, 1.0);
        assert_eq!(airway.flow_lps(12.0, 10.0, None), 0.5);
        assert_eq!(airway.flow_lps(10.0, 12.0, None), -0.25);
        assert_eq!(airway.flow_lps(10.0, 10.0, None), 0.0);
    }

    /// 頭打ちは呼気だけにかかる。かかっている間は、気管の圧を下げても流量が変わらない
    #[test]
    fn expiratory_flow_limit() {
        let airway = Airway::new(4.0, 8.0, 1.0);
        assert_eq!(airway.flow_lps(0.0, 12.0, Some(0.5)), -0.5);
        assert_eq!(airway.flow_lps(-5.0, 12.0, Some(0.5)), -0.5);
        assert_eq!(airway.flow_lps(11.0, 12.0, Some(0.5)), -0.125);
        assert_eq!(airway.flow_lps(20.0, 12.0, Some(0.5)), 2.0);
    }

    /// 区画に分けても、合わせた流量は 1 区画と同じ
    #[test]
    fn split_adds_up_to_whole() {
        let whole = Airway::new(4.0, 8.0, 1.0);
        let right = Airway::new(4.0, 8.0, 0.55);
        let left = Airway::new(4.0, 8.0, 0.45);
        for (ptr, palv) in [(12.0, 10.0), (3.0, 9.0)] {
            let sum = right.flow_lps(ptr, palv, None) + left.flow_lps(ptr, palv, None);
            assert!((sum - whole.flow_lps(ptr, palv, None)).abs() < 1e-12);
        }
    }
}
