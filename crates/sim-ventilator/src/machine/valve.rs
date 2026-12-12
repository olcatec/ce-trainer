//! 吸気弁と呼気弁。
//!
//! - 吸気弁は流量の源で、流量の指令に時定数 15 ms の遅れで追従する。出せる流量は 0〜200 L/min。
//! - 呼気弁は、決めた圧を越えた分を、呼気の枝と合わせた抵抗 `Rexv` で逃がす(`q_ex = max(0, (Py − 圧) / Rexv)`)。

use crate::units::mlpm_to_lps;

/// 吸気弁の遅れの時定数(秒)
pub const INSP_VALVE_TAU_S: f64 = 0.015;
/// 吸気弁が出せる最大の流量(mL/min)
pub const MAX_FLOW_MLPM: i32 = 200_000;

/// 吸気弁が出せる最大の流量(L/s)
pub fn max_flow_lps() -> f64 {
    mlpm_to_lps(MAX_FLOW_MLPM)
}

/// 小さい刻み `dt_s` の間に、弁の流量が指令へ近づく割合(1 次遅れの厳密な解)
pub fn lag_factor(dt_s: f64) -> f64 {
    1.0 - libm::exp(-dt_s / INSP_VALVE_TAU_S)
}

/// 吸気弁の流量を 1 つの小さい刻みだけ進める。`factor` は `lag_factor` の値
pub fn insp_valve_step(q_in_lps: f64, command_lps: f64, factor: f64) -> f64 {
    q_in_lps + (command_lps - q_in_lps) * factor
}

/// 呼気相の吸気弁の流量の指令(L/s)。
/// 基礎流と PEEP を保つ分はトリガーの種類で決まるので、トリガーを足す手順でここに入れる。いまは流さない
pub fn exp_phase_insp_command_lps() -> f64 {
    0.0
}

/// 呼気弁の動き
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum ExpValve {
    /// 閉じる(量規定の吸気。後で、PS の吸気とホールドも)
    Closed,
    /// この圧(cmH2O)を越えた分を逃がす(呼気相の PEEP・時間で終わる圧の吸気の「目標 + 1」)
    Hold { threshold_cmh2o: f64 },
}

impl ExpValve {
    /// 呼気弁から出る流量(L/s)と、その `Py` についての傾き(L/s/cmH2O)
    pub fn flow_and_slope(self, py_cmh2o: f64, rexv_cpls: f64) -> (f64, f64) {
        match self {
            ExpValve::Closed => (0.0, 0.0),
            ExpValve::Hold { threshold_cmh2o } => {
                let over_cmh2o = py_cmh2o - threshold_cmh2o;
                if over_cmh2o > 0.0 {
                    (over_cmh2o / rexv_cpls, 1.0 / rexv_cpls)
                } else {
                    (0.0, 0.0)
                }
            }
        }
    }
}

/// 機械が弁に出す指令(1 刻みに 1 回)
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct ValveCommand {
    /// 吸気弁の流量の指令(L/s。0〜最大)
    pub insp_lps: f64,
    pub exp_valve: ExpValve,
}

#[cfg(test)]
mod tests {
    use super::*;

    /// 指令の段に、時定数 15 ms で近づく(15 ms で 63 %)
    #[test]
    fn inspiratory_valve_lag() {
        let dt_s = 0.00025;
        let factor = lag_factor(dt_s);
        let mut q = 0.0;
        for _ in 0..60 {
            q = insp_valve_step(q, 1.0, factor);
        }
        assert!((q - (1.0 - libm::exp(-1.0))).abs() < 1e-9, "{q}");
        for _ in 0..2000 {
            q = insp_valve_step(q, 1.0, factor);
        }
        assert!((q - 1.0).abs() < 1e-9);
        assert!((max_flow_lps() - 200.0 / 60.0).abs() < 1e-12);
    }

    #[test]
    fn expiratory_valve_holds_threshold() {
        let valve = ExpValve::Hold {
            threshold_cmh2o: 5.0,
        };
        assert_eq!(valve.flow_and_slope(9.0, 2.0), (2.0, 0.5));
        assert_eq!(valve.flow_and_slope(5.0, 2.0), (0.0, 0.0));
        assert_eq!(valve.flow_and_slope(3.0, 2.0), (0.0, 0.0));
        assert_eq!(ExpValve::Closed.flow_and_slope(30.0, 2.0), (0.0, 0.0));
    }
}
