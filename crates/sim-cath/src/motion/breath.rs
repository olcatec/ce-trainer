//! 呼吸: 横隔膜の下がり(mm。尾側が正)を時刻から決める。状態を持たない。
//!
//! 値は文献からの目安(docs/research/cath-respiration.md)。監修の前。
//! - 息止め: 今の姿勢のまま(2026-12-12 オーナー決定)。2026-12-17 から症例と「冠動脈を作って学ぶ」は安静の呼吸(オーナー決定)。息止めの間に横隔膜がゆっくり頭側へ漂う(0.15 mm/秒: Holland 1998)
//! - 安静の呼吸: 12 回/分(1 回 5 秒。文献の目安は約 13.5 回/分だが、造影の 10 秒の繰り返し(LOOP_SECONDS)にちょうど 2 回入れ、
//!   繰り返しの戻りで横隔膜と心臓が跳ばないようにした。2026-12-17。安静の呼吸の 12〜20 回/分の中)。横隔膜のドームの動きは 15 mm(あおむけの超音波 23 mm・立った X 線 11〜15 mm の間)。
//!   形は sin⁴(呼気の終わりに静止がある: Lujan 1999・Shechter 2005)。吸気は 1 回の 44 %(Ti/Ttot)

use libm::sin;

use core::f64::consts::PI;

use crate::case::Breath;

/// 安静の呼吸の 1 回の長さ(ms)。12 回/分。造影の繰り返し(10 秒)を割り切る長さにする
pub const QUIET_PERIOD_MS: f64 = 5_000.0;
/// 安静の呼吸の、横隔膜のドームの動き(mm)
pub const QUIET_DIAPHRAGM_MM: f64 = 15.0;
/// 吸気の割合(Ti/Ttot)
const INSPIRATION_SHARE: f64 = 0.44;
/// 息止めの間に横隔膜が頭側へ漂う速さ(mm/ms)
const HOLD_DRIFT_MM_PER_MS: f64 = 0.15 / 1000.0;

/// 呼吸の動き
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Breathing {
    /// 呼吸の仕方。None は呼吸の動きなし(拍動だけを確かめるとき)
    pub mode: Option<Breath>,
    /// 安静の呼吸の始まりの位相(0〜1。動画の始まりがどこから始まるか)
    pub phase: f64,
}

impl Breathing {
    pub fn hold() -> Self {
        Breathing {
            mode: Some(Breath::Hold),
            phase: 0.0,
        }
    }

    /// 呼吸の動きなし
    pub fn still() -> Self {
        Breathing {
            mode: None,
            phase: 0.0,
        }
    }

    /// 吸気の深さ(0: 呼気の終わり 〜 1: 吸気の終わり)。息止めでは 0
    pub fn inspiration(&self, t_ms: f64) -> f64 {
        match self.mode {
            None | Some(Breath::Hold) => 0.0,
            Some(Breath::Quiet) => {
                let u = (t_ms / QUIET_PERIOD_MS + self.phase).rem_euclid(1.0);
                // 吸気(0〜INSPIRATION_SHARE)で山まで、残りで下がる
                let x = if u < INSPIRATION_SHARE {
                    0.5 * u / INSPIRATION_SHARE
                } else {
                    0.5 + 0.5 * (u - INSPIRATION_SHARE) / (1.0 - INSPIRATION_SHARE)
                };
                let s = sin(PI * x);
                s * s * s * s
            }
        }
    }

    /// 横隔膜のドームの下がり(mm。尾側が正。呼気の終わり・息止めの始まりが 0)
    pub fn diaphragm_mm(&self, t_ms: f64) -> f64 {
        match self.mode {
            None => 0.0,
            Some(Breath::Hold) => -HOLD_DRIFT_MM_PER_MS * t_ms.max(0.0),
            Some(Breath::Quiet) => QUIET_DIAPHRAGM_MM * self.inspiration(t_ms),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn quiet_breathing_rises_faster_than_it_falls_and_rests_at_end_expiration() {
        let b = Breathing {
            mode: Some(Breath::Quiet),
            phase: 0.0,
        };
        assert_eq!(b.diaphragm_mm(0.0), 0.0);
        let peak = QUIET_PERIOD_MS * INSPIRATION_SHARE;
        assert!((b.diaphragm_mm(peak) - QUIET_DIAPHRAGM_MM).abs() < 1e-9);
        // 呼気の終わりの前後は、ほとんど動かない(1 回の 2 割の間、山の 5 % 未満)
        let rest = QUIET_PERIOD_MS * 0.1;
        assert!(b.diaphragm_mm(QUIET_PERIOD_MS - rest) < QUIET_DIAPHRAGM_MM * 0.05);
        assert!(b.diaphragm_mm(rest) < QUIET_DIAPHRAGM_MM * 0.05);
        // 繰り返す
        assert!(
            (b.diaphragm_mm(1234.0) - b.diaphragm_mm(1234.0 + 3.0 * QUIET_PERIOD_MS)).abs() < 1e-9
        );
    }

    #[test]
    fn breath_hold_only_drifts_slowly_toward_the_head() {
        let b = Breathing::hold();
        assert_eq!(b.diaphragm_mm(0.0), 0.0);
        let after = b.diaphragm_mm(10_000.0);
        assert!(after < 0.0 && after > -2.0);
        assert_eq!(b.inspiration(5_000.0), 0.0);
    }

    #[test]
    fn loop_restart_does_not_jump() {
        // 画面は 10 秒(LOOP_SECONDS)ごとに時刻を 0 に戻す。呼吸がその長さで割り切れていること
        let loop_ms = 10_000.0;
        assert_eq!((loop_ms / QUIET_PERIOD_MS).fract(), 0.0);
        let b = Breathing {
            mode: Some(Breath::Quiet),
            phase: 0.19,
        };
        assert!((b.diaphragm_mm(0.0) - b.diaphragm_mm(loop_ms)).abs() < 1e-9);
    }
}
