//! 呼気相の吸気弁(基礎流と PEEP を保つ分)と、患者のトリガーの判定(docs/models/ventilator.md「弁と制御」「トリガー」)。
//!
//! - 流量トリガーのとき: 基礎流 4 L/min に、PEEP を保つ分 `1.0 L/s/cmH2O × max(0, PEEP − Py)` を足す。
//!   患者が吸えば、吸った分だけ吸気弁の流量が増える。トリガーの量は「吸気弁の流量 − 呼気弁の流量」の測定値。
//! - 圧トリガーのとき: 基礎流 1 L/min だけ。患者が吸うと、Y ピースの圧が下がる。
//! - 基礎流は、呼気の始めの 150 ms は流さない。吸気の終わりから 150 ms は、トリガーを受け付けない。
//! - 判定から吸気弁が開き始めるまで 30 ms。
//!
//! 判定は、整数の測定値(`Sensed`)と整数の時刻だけで決める。

use super::settings::{Settings, TriggerType};
use super::{Trigger, valve::max_flow_lps};
use crate::plant::Sensed;
use crate::units::{ccm_to_cmh2o, mlpm_to_lps};

/// 流量トリガーのときの基礎流(mL/min)
pub const BASE_FLOW_FLOW_TRIGGER_MLPM: i32 = 4000;
/// 圧トリガーのときの基礎流(mL/min)
pub const BASE_FLOW_PRESSURE_TRIGGER_MLPM: i32 = 1000;
/// PEEP を保つ分の利得(L/s/cmH2O)
pub const PEEP_HOLD_GAIN_LPS_PER_CMH2O: f64 = 1.0;
/// 基礎流を流さない、呼気の始めの時間(ms)
pub const BASE_FLOW_DELAY_MS: u64 = 150;
/// トリガーを受け付けない、吸気の終わりからの時間(ms)
pub const LOCKOUT_MS: u64 = 150;
/// トリガーの判定から、吸気弁が開き始めるまでの時間(ms)
pub const VALVE_DELAY_MS: u64 = 30;

/// 呼気相の吸気弁の流量の指令(L/s)。
/// `since_exp_ms` は呼気が始まってからの時間、`py_ccm` は前の刻みの Y ピースの圧の測定値
pub fn exp_phase_insp_command_lps(
    trigger_type: TriggerType,
    since_exp_ms: u64,
    peep_ccm: i32,
    py_ccm: i32,
) -> f64 {
    let base_on = since_exp_ms >= BASE_FLOW_DELAY_MS;
    match trigger_type {
        TriggerType::Flow => {
            let base_lps = if base_on {
                mlpm_to_lps(BASE_FLOW_FLOW_TRIGGER_MLPM)
            } else {
                0.0
            };
            // PEEP を下回った分だけ足す(患者が吸った分を、吸気弁が補う)
            let below_cmh2o = ccm_to_cmh2o((peep_ccm - py_ccm).max(0));
            (base_lps + PEEP_HOLD_GAIN_LPS_PER_CMH2O * below_cmh2o).min(max_flow_lps())
        }
        TriggerType::Pressure => {
            if base_on {
                mlpm_to_lps(BASE_FLOW_PRESSURE_TRIGGER_MLPM)
            } else {
                0.0
            }
        }
    }
}

/// 患者のトリガーが成り立っているか(整数の測定値だけで決める)。受け付けない時間は、呼ぶ側で見る
pub fn detect(settings: &Settings, sensed: &Sensed) -> Option<Trigger> {
    match settings.trigger_type {
        TriggerType::Flow => {
            // リークは引かない(挿管のモード)。漏れがあれば、その分だけこの値が上がる
            let delta_mlpm = i64::from(sensed.q_in_mlpm) - i64::from(sensed.q_ex_mlpm);
            (delta_mlpm >= i64::from(settings.flow_trigger_mlpm)).then_some(Trigger::Flow)
        }
        TriggerType::Pressure => (sensed.py_ccm
            <= settings.peep_ccm - settings.pressure_trigger_ccm)
            .then_some(Trigger::Pressure),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::machine::settings::Mode;

    fn settings(trigger_type: TriggerType) -> Settings {
        Settings {
            trigger_type,
            ..Settings::nominal(Mode::Psv, 66_016)
        }
    }

    /// 流量トリガー: 基礎流 4 L/min + PEEP を下回った分 × 1.0 L/s/cmH2O。基礎流は呼気の始めの 150 ms は流さない
    #[test]
    fn flow_trigger_base_flow_and_peep_hold() {
        let base = 4.0 / 60.0;
        let command = |since, py| exp_phase_insp_command_lps(TriggerType::Flow, since, 500, py);
        assert_eq!(command(0, 800), 0.0);
        assert_eq!(command(149, 500), 0.0);
        assert!((command(150, 500) - base).abs() < 1e-12);
        assert!((command(2000, 520) - base).abs() < 1e-12);
        // PEEP より 0.3 cmH2O 低い: 0.3 L/s を足す
        assert!((command(2000, 470) - base - 0.3).abs() < 1e-12);
        // PEEP を保つ分は、基礎流を流さない間も働く
        assert!((command(100, 470) - 0.3).abs() < 1e-12);
        // 弁が出せる流量まで
        assert_eq!(command(2000, -5000), max_flow_lps());
    }

    /// 圧トリガー: 基礎流 1 L/min だけ(圧が下がっても足さない)
    #[test]
    fn pressure_trigger_base_flow_only() {
        let command = |since, py| exp_phase_insp_command_lps(TriggerType::Pressure, since, 500, py);
        assert_eq!(command(149, 300), 0.0);
        assert!((command(150, 500) - 1.0 / 60.0).abs() < 1e-12);
        assert!((command(150, 100) - 1.0 / 60.0).abs() < 1e-12);
    }

    /// 流量トリガーの判定: 「吸気弁の流量 − 呼気弁の流量」が設定以上
    #[test]
    fn flow_trigger_detection() {
        let s = settings(TriggerType::Flow);
        let sensed = |q_in_mlpm, q_ex_mlpm| Sensed {
            q_in_mlpm,
            q_ex_mlpm,
            py_ccm: 100,
            ..Sensed::default()
        };
        assert_eq!(detect(&s, &sensed(4000, 4000)), None);
        assert_eq!(detect(&s, &sensed(4000, 2001)), None);
        assert_eq!(detect(&s, &sensed(4000, 2000)), Some(Trigger::Flow));
        assert_eq!(detect(&s, &sensed(9000, 0)), Some(Trigger::Flow));
        // 圧が下がっていても、流量トリガーは圧を見ない
        assert_eq!(detect(&s, &sensed(0, 0)), None);
    }

    /// 圧トリガーの判定: Y ピースの圧が「PEEP − 設定」以下
    #[test]
    fn pressure_trigger_detection() {
        let s = settings(TriggerType::Pressure);
        let sensed = |py_ccm| Sensed {
            py_ccm,
            q_in_mlpm: 50_000,
            ..Sensed::default()
        };
        assert_eq!(detect(&s, &sensed(301)), None);
        assert_eq!(detect(&s, &sensed(300)), Some(Trigger::Pressure));
        assert_eq!(detect(&s, &sensed(-200)), Some(Trigger::Pressure));
    }
}
