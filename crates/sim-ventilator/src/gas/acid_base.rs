//! pH・HCO3・BE(docs/models/ventilator.md「pH と BE」)。
//!
//! ```text
//! HCO3 = HCO3_40 + 0.1 × (PaCO2 − 40)   (PaCO2 が 40 より上)
//! HCO3 = HCO3_40 + 0.2 × (PaCO2 − 40)   (PaCO2 が 40 より下)【近似】
//! pH   = 6.1 + log10( HCO3 / (0.03 × PaCO2) )
//! BE   = 0.93 × ( HCO3 − 24.4 + 14.8 × (pH − 7.40) )【近似】
//! ```

/// PaCO2(mmHg)と、PaCO2 40 のときの HCO3(mmol/L)から、HCO3(mmol/L)
pub fn hco3_mmol(paco2_mmhg: f64, hco3_40_mmol: f64) -> f64 {
    let slope = if paco2_mmhg > 40.0 { 0.1 } else { 0.2 };
    (hco3_40_mmol + slope * (paco2_mmhg - 40.0)).max(1.0)
}

/// Henderson–Hasselbalch の式
pub fn ph(paco2_mmhg: f64, hco3_mmol: f64) -> f64 {
    6.1 + libm::log10(hco3_mmol / (0.03 * paco2_mmhg.max(1.0)))
}

/// 細胞外液の BE の近似式(mmol/L)
pub fn base_excess_mmol(hco3_mmol: f64, ph: f64) -> f64 {
    0.93 * (hco3_mmol - 24.4 + 14.8 * (ph - 7.40))
}

/// 代謝性アシドーシスの症例の CO2 の設定点(mmHg)= 1.5 × HCO3_40 + 8(症例 AT)
pub fn winters_pset_mmhg(hco3_40_mmol: f64) -> f64 {
    1.5 * hco3_40_mmol + 8.0
}

#[cfg(test)]
mod tests {
    use super::*;

    /// 検証の表: PaCO2 40・HCO3 24 で 7.40、PaCO2 60 で 7.26・BE −0.4
    #[test]
    fn verification_values() {
        let h = hco3_mmol(40.0, 24.0);
        assert!((ph(40.0, h) - 7.401).abs() < 0.001);
        let h60 = hco3_mmol(60.0, 24.0);
        assert!((h60 - 26.0).abs() < 1e-12);
        let ph60 = ph(60.0, h60);
        assert!((ph60 - 7.26).abs() < 0.005, "{ph60}");
        let be = base_excess_mmol(h60, ph60);
        assert!((be + 0.4).abs() < 0.05, "{be}");
        // 下がる側は 10 mmHg ごとに −2
        assert!((hco3_mmol(30.0, 24.0) - 22.0).abs() < 1e-12);
        assert!((winters_pset_mmhg(12.0) - 26.0).abs() < 1e-12);
    }
}
