//! 酸素の含量と解離曲線(docs/models/ventilator.md「酸素」)。
//!
//! ```text
//! 肺毛細血管の終わり: Cc' = 1.34 · Hb · S(PAO2) + 0.003 · PAO2
//! 混合静脈血:         Cv = max( Cvmin , Ca − V̇O2 / (10 · Q̇) )        Cvmin = 1.34 · Hb · 0.2
//! 動脈血:             Ca = (1 − Qs/Qt) · Cc' + Qs/Qt · Cv
//! 酸素解離曲線:       S(P) = 1 / ( 23400 / (P³ + 150 · P) + 1 )       (Severinghaus)
//! ```
//!
//! PaO2 は、`Ca = 1.34 · Hb · S(P) + 0.003 · P` を P について決まった回数の二分法で解く。

/// ヘモグロビン 1 g が運ぶ酸素(mL)
const HUFNER_ML_PER_G: f64 = 1.34;
/// 溶けた酸素(mL/dL/mmHg)
const DISSOLVED: f64 = 0.003;
/// 混合静脈血の飽和度の下限(Cvmin)
const SVO2_FLOOR: f64 = 0.2;
/// PaO2 の二分法の幅(mmHg)と回数(固定)。幅 800 を 30 回で 1e-6 mmHg
const PAO2_MAX_MMHG: f64 = 800.0;
const BISECTION_STEPS: u32 = 30;
/// シャントの上限
pub const SHUNT_MAX: f64 = 0.95;

/// Severinghaus の解離曲線(0〜1)
pub fn saturation(p_mmhg: f64) -> f64 {
    if p_mmhg <= 0.0 {
        return 0.0;
    }
    1.0 / (23_400.0 / (p_mmhg * p_mmhg * p_mmhg + 150.0 * p_mmhg) + 1.0)
}

/// 分圧 P(mmHg)の血液の酸素含量(mL/dL)
pub fn content_ml_dl(p_mmhg: f64, hb_gdl: f64) -> f64 {
    HUFNER_ML_PER_G * hb_gdl * saturation(p_mmhg) + DISSOLVED * p_mmhg.max(0.0)
}

/// 含量(mL/dL)から分圧(mmHg)を、決まった回数の二分法で解く
pub fn pressure_for_content(content_ml_dl_value: f64, hb_gdl: f64) -> f64 {
    let (mut low, mut high) = (0.0, PAO2_MAX_MMHG);
    for _ in 0..BISECTION_STEPS {
        let mid = 0.5 * (low + high);
        if content_ml_dl(mid, hb_gdl) < content_ml_dl_value {
            low = mid;
        } else {
            high = mid;
        }
    }
    0.5 * (low + high)
}

/// 動脈血の酸素の値
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct ArterialO2 {
    /// 動脈血の含量(mL/dL)
    pub ca_ml_dl: f64,
    /// 混合静脈血の含量(mL/dL)
    pub cv_ml_dl: f64,
    /// PaO2(mmHg)
    pub pao2_mmhg: f64,
    /// SaO2(0〜1)
    pub sao2: f64,
}

/// 動脈血の酸素。`cc_ml_dl` は肺毛細血管の終わりの含量(低い V/Q の分を混ぜた後)、`shunt` は Qs/Qt、
/// `vo2_mlpm` は酸素の消費量(STPD)、`q_lpm` は心拍出量
pub fn arterial(cc_ml_dl: f64, shunt: f64, vo2_mlpm: f64, q_lpm: f64, hb_gdl: f64) -> ArterialO2 {
    let shunt = shunt.clamp(0.0, SHUNT_MAX);
    let delta = vo2_mlpm / (10.0 * q_lpm.max(0.1));
    let cv_floor = HUFNER_ML_PER_G * hb_gdl * SVO2_FLOOR;
    let mut ca = cc_ml_dl - delta * shunt / (1.0 - shunt);
    let mut cv = ca - delta;
    if cv < cv_floor {
        cv = cv_floor;
        ca = (1.0 - shunt) * cc_ml_dl + shunt * cv_floor;
    }
    let pao2_mmhg = pressure_for_content(ca, hb_gdl);
    ArterialO2 {
        ca_ml_dl: ca,
        cv_ml_dl: cv,
        pao2_mmhg,
        sao2: saturation(pao2_mmhg),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// 解離曲線: P50 は約 26.8、40 で約 75 %、100 で約 97.7 %
    #[test]
    fn dissociation_curve() {
        assert!((saturation(26.86) - 0.5).abs() < 0.005);
        assert!((saturation(40.0) - 0.75).abs() < 0.01);
        assert!((saturation(100.0) - 0.977).abs() < 0.003);
        assert_eq!(saturation(0.0), 0.0);
    }

    /// 二分法は含量の式の逆関数
    #[test]
    fn bisection_inverts_content() {
        for p in [5.0, 30.0, 60.0, 99.7, 400.0, 650.0] {
            let c = content_ml_dl(p, 13.0);
            assert!((pressure_for_content(c, 13.0) - p).abs() < 1e-4, "{p}");
        }
    }

    /// 肺胞気式(FiO2 21 %・RQ 0.8): PaCO2 40・60・80 → PAO2 99.7・74.7・49.7。シャント 0 なら PaO2 はその値そのもの
    #[test]
    fn alveolar_gas_equation_without_shunt() {
        for (paco2, expected) in [(40.0_f64, 99.7_f64), (60.0, 74.7), (80.0, 49.7)] {
            let pao2_alv = 0.21 * 713.0 - paco2 / 0.8;
            assert!((pao2_alv - expected).abs() < 0.05, "{paco2}");
            let arterial = arterial(content_ml_dl(pao2_alv, 13.0), 0.0, 250.0, 5.0, 13.0);
            assert!((arterial.pao2_mmhg - pao2_alv).abs() < 1e-4, "{paco2}");
        }
    }

    /// シャント 0 なら PaO2 = PAO2。シャントを与えたとき、手で計算した含量と一致。
    /// 心拍出量が下限でも含量が負にならない
    #[test]
    fn shunt_and_floor() {
        let cc = content_ml_dl(100.0, 13.0);
        let none = arterial(cc, 0.0, 250.0, 5.0, 13.0);
        assert!((none.pao2_mmhg - 100.0).abs() < 1e-4);
        // Δ = 250 / 50 = 5、Ca = Cc' − 5 × 0.2 / 0.8
        let some = arterial(cc, 0.2, 250.0, 5.0, 13.0);
        assert!((some.ca_ml_dl - (cc - 1.25)).abs() < 1e-12);
        assert!((some.cv_ml_dl - (cc - 6.25)).abs() < 1e-12);
        let low = arterial(cc, 0.5, 250.0, 1.0, 13.0);
        let floor = 1.34 * 13.0 * 0.2;
        assert!((low.cv_ml_dl - floor).abs() < 1e-12);
        assert!(low.ca_ml_dl > 0.0 && low.pao2_mmhg > 0.0);
    }
}
