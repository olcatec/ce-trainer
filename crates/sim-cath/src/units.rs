//! 整数の単位と、計算に使う値への変換。
//!
//! 症例に書く値は整数(0.1 mm・0.1 度・ms・%)。計算(形・投影)は f64 の mm とラジアンで行う。

/// 0.1 mm → mm
pub fn dmm_to_mm(value: i32) -> f64 {
    f64::from(value) / 10.0
}

/// 0.1 度 → ラジアン
pub fn ddeg_to_rad(value: i32) -> f64 {
    f64::from(value) / 10.0 * core::f64::consts::PI / 180.0
}

/// % → 割合(0〜1)
pub fn pct_to_ratio(value: u32) -> f64 {
    f64::from(value) / 100.0
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn conversions() {
        assert_eq!(dmm_to_mm(125), 12.5);
        assert!((ddeg_to_rad(900) - core::f64::consts::FRAC_PI_2).abs() < 1e-12);
        assert_eq!(pct_to_ratio(75), 0.75);
    }
}
