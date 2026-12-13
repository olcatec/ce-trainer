//! 圧の制御(圧規定の吸気の流量の指令)。
//!
//! 目標の圧は、立ち上がり時間で PEEP から直線に上がる。
//! 流量の指令 = `Kp × (目標 − Py + 積分)`。積分は圧の単位(cmH2O)で持ち、`d積分/dt = (Ki / Kp) × (目標 − Py)`
//! (`Kp × (目標 − Py) + ∫ Ki × (目標 − Py) dt` と同じ式)。
//! 指令が下限(ふつうは 0。NPPV の送気は逆流できるので −60 L/min)か最大流量で頭打ちの間は、積分を止める。
//! 相の始まりで、積分をその時の弁の流量に合わせる。

use crate::units::ccm_to_cmh2o;

/// 圧の制御の数値
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Gains {
    /// 比例の利得 `Kp`(L/s/cmH2O)
    pub kp: f64,
    /// 積分の利得 `Ki`(L/s/cmH2O/秒)
    pub ki: f64,
}

/// 実装のテスト(tests/pressure_control.rs)で決めた値
pub const GAINS: Gains = Gains { kp: 1.0, ki: 10.0 };

/// 制御の周期(秒)。1 刻みに 1 回
const CONTROL_DT_S: f64 = 0.001;

/// 目標の圧(cmH2O)。`elapsed_ms` は吸気の始まりからの時間。
/// 立ち上がり時間の間は、PEEP から `PEEP + above_ccm` へ直線に上がる(割合は整数の時刻から決める)
pub fn target_cmh2o(peep_ccm: i32, above_ccm: i32, rise_ms: u32, elapsed_ms: u32) -> f64 {
    let rise_ms = rise_ms.max(1);
    let reached_ms = (elapsed_ms + 1).min(rise_ms);
    ccm_to_cmh2o(peep_ccm) + ccm_to_cmh2o(above_ccm) * f64::from(reached_ms) / f64::from(rise_ms)
}

/// 相の始まりの積分(cmH2O)。指令が、その時の弁の流量から始まるようにする
pub fn initial_integral_cmh2o(gains: Gains, valve_flow_lps: f64) -> f64 {
    valve_flow_lps / gains.kp
}

/// 吸気弁(NPPV は送気)の指令(L/s)を出し、積分を 1 刻み進める。指令は `min_lps`〜`max_lps` に収める
pub fn command_lps(
    gains: Gains,
    integral_cmh2o: &mut f64,
    target_cmh2o: f64,
    py_cmh2o: f64,
    min_lps: f64,
    max_lps: f64,
) -> f64 {
    let error_cmh2o = target_cmh2o - py_cmh2o;
    let raw_lps = gains.kp * (error_cmh2o + *integral_cmh2o);
    // 頭打ちの間は積分を止める(ためこむと、頭打ちが解けた後に行き過ぎる)
    if raw_lps > min_lps && raw_lps < max_lps {
        *integral_cmh2o += gains.ki / gains.kp * error_cmh2o * CONTROL_DT_S;
    }
    raw_lps.clamp(min_lps, max_lps)
}

#[cfg(test)]
mod tests {
    use super::*;

    /// 立ち上がり時間で直線に上がり、その後は一定
    #[test]
    fn target_ramps_linearly() {
        assert!((target_cmh2o(500, 1500, 100, 0) - 5.15).abs() < 1e-12);
        assert!((target_cmh2o(500, 1500, 100, 49) - 12.5).abs() < 1e-12);
        assert!((target_cmh2o(500, 1500, 100, 99) - 20.0).abs() < 1e-12);
        assert!((target_cmh2o(500, 1500, 100, 500) - 20.0).abs() < 1e-12);
    }

    #[test]
    fn proportional_and_integral() {
        let gains = Gains { kp: 1.0, ki: 10.0 };
        let mut integral = 0.0;
        let command = command_lps(gains, &mut integral, 20.0, 19.0, 0.0, 3.0);
        assert!((command - 1.0).abs() < 1e-12);
        // 誤差 1 cmH2O が 1 ms 続くと、積分は 10 × 0.001 = 0.01 L/s ぶん増える
        assert!((integral - 0.01).abs() < 1e-12);
        let command = command_lps(gains, &mut integral, 20.0, 20.0, 0.0, 3.0);
        assert!((command - 0.01).abs() < 1e-12);
    }

    /// 頭打ちの間は積分を止める
    #[test]
    fn integral_freezes_while_saturated() {
        let gains = Gains { kp: 1.0, ki: 10.0 };
        let mut integral = 0.5;
        assert_eq!(command_lps(gains, &mut integral, 30.0, 5.0, 0.0, 3.0), 3.0);
        assert_eq!(integral, 0.5);
        assert_eq!(command_lps(gains, &mut integral, 5.0, 30.0, 0.0, 3.0), 0.0);
        assert_eq!(integral, 0.5);
        // 逆流できる送気(NPPV)は、下限まで負の指令を出す
        assert_eq!(
            command_lps(gains, &mut integral, 5.0, 30.0, -1.0, 3.0),
            -1.0
        );
        assert_eq!(integral, 0.5);
    }

    /// 相の始まりは、その時の弁の流量から
    #[test]
    fn starts_from_valve_flow() {
        let gains = Gains { kp: 0.5, ki: 10.0 };
        let mut integral = initial_integral_cmh2o(gains, 0.2);
        let command = command_lps(gains, &mut integral, 5.0, 5.0, 0.0, 3.0);
        assert!((command - 0.2).abs() < 1e-12);
    }
}
