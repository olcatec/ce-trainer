//! 整数の単位と、力学に使う値(f64)との変換(docs/models/ventilator.md「単位」)。
//!
//! 設定・判定・指標・シナリオの数値は整数で持ち、単位を名前の末尾に書く。
//! 力学は f64 で、L・L/s・cmH2O・秒で計算する。f64 の名前の末尾は次のとおり。
//!
//! | 末尾     | 単位                          |
//! | -------- | ----------------------------- |
//! | `_l`     | L                             |
//! | `_lps`   | L/s                           |
//! | `_cmh2o` | cmH2O                         |
//! | `_s`     | 秒                            |
//! | `_lpc`   | L/cmH2O(コンプライアンス)     |
//! | `_cpl`   | cmH2O/L(エラスタンス)         |
//! | `_cpls`  | cmH2O/(L/s)(抵抗)             |
//! | `_cpls2` | cmH2O/(L/s)²(流量の 2 乗の項) |
//!
//! 丸めは `libm::round`(0.5 は 0 から遠い側)。native と WebAssembly で同じ結果にするため。

use crate::error::SimError;

/// いちばん近い整数へ丸める。有限でない値を渡さないこと(`check_finite` を先に通す)
pub fn round_i64(value: f64) -> i64 {
    libm::round(value) as i64
}

/// 有限(NaN・無限大でない)なら、そのまま返す
pub fn check_finite(name: &str, value: f64) -> Result<f64, SimError> {
    if value.is_finite() {
        Ok(value)
    } else {
        Err(SimError::Numeric(format!("{name} が有限ではありません")))
    }
}

/// 有限で `i32` に収まるなら、丸めて返す
pub fn round_i32(name: &str, value: f64) -> Result<i32, SimError> {
    let rounded = round_i64(check_finite(name, value)?);
    i32::try_from(rounded).map_err(|_| SimError::Numeric(format!("{name} が大きすぎます")))
}

/// 整数どうしの割り算を、いちばん近い整数へ丸める(`divisor` は正。0.5 は大きい側)
pub fn div_round(value: i64, divisor: i64) -> i64 {
    (2 * value + divisor).div_euclid(2 * divisor)
}

/// 整数の単位 1 つにつき、f64 への変換と、f64 からの丸めを作る
macro_rules! unit {
    ($(#[$doc:meta])* $to_f64:ident, $to_int:ident, $per_unit:expr) => {
        $(#[$doc])*
        pub fn $to_f64(value: i32) -> f64 {
            f64::from(value) / $per_unit
        }

        $(#[$doc])*
        pub fn $to_int(value: f64) -> i64 {
            round_i64(value * $per_unit)
        }
    };
}

unit!(
    /// 時間: 1 ms ⇄ 秒
    ms_to_s,
    s_to_ms,
    1000.0
);
unit!(
    /// 検査の記録の時刻: 1 分 ⇄ 秒
    min_to_s,
    s_to_min,
    1.0 / 60.0
);
unit!(
    /// 圧: 0.01 cmH2O ⇄ cmH2O
    ccm_to_cmh2o,
    cmh2o_to_ccm,
    100.0
);
unit!(
    /// 流量: 1 mL/min ⇄ L/s
    mlpm_to_lps,
    lps_to_mlpm,
    60_000.0
);
unit!(
    /// 量: 1 mL ⇄ L
    ml_to_l,
    l_to_ml,
    1000.0
);
unit!(
    /// コンプライアンス: 1 µL/cmH2O ⇄ L/cmH2O
    ulpc_to_lpc,
    lpc_to_ulpc,
    1_000_000.0
);
unit!(
    /// 抵抗: 0.01 cmH2O/(L/s) ⇄ cmH2O/(L/s)
    cres_to_cpls,
    cpls_to_cres,
    100.0
);
unit!(
    /// 酸素濃度・割合: 1 % ⇄ 0〜1
    pct_to_ratio,
    ratio_to_pct,
    100.0
);
unit!(
    /// ガスの分圧: 0.1 mmHg ⇄ mmHg
    dmmhg_to_mmhg,
    mmhg_to_dmmhg,
    10.0
);
unit!(
    /// pH: 0.001 ⇄ pH
    milli_to_ph,
    ph_to_milli,
    1000.0
);
unit!(
    /// HCO3・BE: 0.1 mmol/L ⇄ mmol/L
    dmmol_to_mmol,
    mmol_to_dmmol,
    10.0
);
unit!(
    /// 酸素飽和度: 0.1 % ⇄ 0〜1
    permil_to_ratio,
    ratio_to_permil,
    1000.0
);
unit!(
    /// 血圧: 1 mmHg ⇄ mmHg
    mmhg_to_f64,
    f64_to_mmhg,
    1.0
);
unit!(
    /// 気管チューブの内径: 0.1 mm ⇄ mm
    dmm_to_mm,
    mm_to_dmm,
    10.0
);

#[cfg(test)]
mod tests {
    use super::*;

    /// 仕様書の「単位」の表の例
    #[test]
    fn table_examples() {
        assert_eq!(s_to_ms(1.0), 1000);
        assert_eq!(s_to_min(-7200.0), -120);
        assert_eq!(cmh2o_to_ccm(5.0), 500);
        assert_eq!(lps_to_mlpm(2.0 / 60.0), 2000);
        assert_eq!(l_to_ml(0.42), 420);
        assert_eq!(lpc_to_ulpc(0.057), 57_000);
        assert_eq!(cpls_to_cres(12.0), 1200);
        assert_eq!(ratio_to_pct(0.4), 40);
        assert_eq!(mmhg_to_dmmhg(45.0), 450);
        assert_eq!(ph_to_milli(7.32), 7320);
        assert_eq!(mmol_to_dmmol(24.0), 240);
        assert_eq!(mmol_to_dmmol(-3.0), -30);
        assert_eq!(ratio_to_permil(0.945), 945);
        assert_eq!(f64_to_mmhg(75.0), 75);
        assert_eq!(mm_to_dmm(7.5), 75);
    }

    #[test]
    fn integer_round_trip() {
        for value in [-4000, -1, 0, 1, 37, 500, 123_456] {
            assert_eq!(cmh2o_to_ccm(ccm_to_cmh2o(value)), i64::from(value));
            assert_eq!(lps_to_mlpm(mlpm_to_lps(value)), i64::from(value));
            assert_eq!(l_to_ml(ml_to_l(value)), i64::from(value));
            assert_eq!(lpc_to_ulpc(ulpc_to_lpc(value)), i64::from(value));
            assert_eq!(cpls_to_cres(cres_to_cpls(value)), i64::from(value));
            assert_eq!(s_to_ms(ms_to_s(value)), i64::from(value));
            assert_eq!(mm_to_dmm(dmm_to_mm(value)), i64::from(value));
        }
    }

    #[test]
    fn rounds_half_away_from_zero() {
        assert_eq!(round_i64(0.5), 1);
        assert_eq!(round_i64(-0.5), -1);
        assert_eq!(round_i64(2.4), 2);
        assert_eq!(div_round(7, 2), 4);
        assert_eq!(div_round(-7, 2), -3);
        assert_eq!(div_round(6, 4), 2);
        assert_eq!(div_round(-9, 3), -3);
    }

    #[test]
    fn non_finite_is_an_error() {
        assert!(check_finite("x", 1.0).is_ok());
        assert!(matches!(
            check_finite("x", f64::NAN),
            Err(SimError::Numeric(_))
        ));
        assert!(matches!(
            round_i32("x", f64::INFINITY),
            Err(SimError::Numeric(_))
        ));
        assert!(matches!(round_i32("x", 1e12), Err(SimError::Numeric(_))));
        assert_eq!(round_i32("x", -12.5), Ok(-13));
    }
}
