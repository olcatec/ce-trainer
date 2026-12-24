//! 呼気相の吸気弁(基礎流と PEEP を保つ分)と、患者のトリガーの判定(docs/models/ventilator.md「弁と制御」「トリガー」)。
//!
//! - 流量トリガーのとき: 基礎流 4 L/min に、PEEP を保つ分 `1.0 L/s/cmH2O × max(0, PEEP − Py)` を足す。
//!   患者が吸えば、吸った分だけ吸気弁の流量が増える。トリガーの量は「吸気弁の流量 − 呼気弁の流量」の測定値。
//! - 圧トリガーのとき: 基礎流 1 L/min だけ。患者が吸うと、Y ピースの圧が下がる。
//! - 基礎流は、呼気の始めの 150 ms は流さない。吸気の終わりから 150 ms は、トリガーを受け付けない。
//! - 判定から吸気弁が開き始めるまで 30 ms。
//! - 呼気弁は、基礎流が呼気弁を通る分の圧(4 L/min で 0.13 cmH2O)を目標から引いておく。
//!   呼気の終わりの圧が、設定の PEEP になる。
//! - PEEP を上げた直後(`PeepChange`。最大 2 秒)は、トリガーの種類によらず PEEP を保つ分を足し、トリガーを受け付けない。
//!   この区間は、圧が新しい PEEP − 0.5 cmH2O に届き、肺を満たす流量(「吸気弁の流量 − 呼気弁の流量」)が 2 L/min を下回り、
//!   トリガーの条件が外れた刻みに終わる。Y ピースの圧は、回路だけが満ちた所(数 ms)で PEEP − 0.5 に届くので、
//!   圧だけで終えると、肺がまだ満ちていない(流量トリガーは、PEEP を保つ流量そのものでトリガーする。
//!   圧トリガーは、PEEP を保つ分が止まって圧が肺の圧まで落ち、トリガーする)。
//!   PEEP を下げた直後も、500 ms はトリガーを受け付けない。
//!
//! 判定は、整数の測定値(`Sensed`)と整数の時刻だけで決める。

use super::settings::{Settings, TriggerType};
use super::{Trigger, valve::max_flow_lps};
use crate::hash::Fnv;
use crate::plant::Sensed;
use crate::units::{ccm_to_cmh2o, cres_to_cpls, mlpm_to_lps};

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

/// PEEP を上げた直後に、圧が届いたとみなす高さ(新しい PEEP からの低さ。0.01 cmH2O)
pub const PEEP_REACHED_BELOW_CCM: i32 = 50;
/// PEEP を上げた直後に、肺が満ちたとみなす「吸気弁の流量 − 呼気弁の流量」(mL/min。これを下回ったら)
pub const PEEP_FILL_DONE_MLPM: i64 = 2000;
/// PEEP を上げた直後の区間の長さの上限(ms)
pub const PEEP_RAISE_MAX_EXP_MS: u64 = 4000;
/// PEEP を下げた直後に、トリガーを受け付けない時間(ms)
pub const PEEP_LOWER_LOCKOUT_MS: u64 = 500;

/// その種類のトリガーのときの基礎流(mL/min)
pub fn base_flow_mlpm(trigger_type: TriggerType) -> i32 {
    match trigger_type {
        TriggerType::Flow => BASE_FLOW_FLOW_TRIGGER_MLPM,
        TriggerType::Pressure => BASE_FLOW_PRESSURE_TRIGGER_MLPM,
    }
}

/// 呼気相の呼気弁が保つ圧(cmH2O)= PEEP − 基礎流 × `Rexv`。
/// 基礎流が呼気弁を通る分の圧を引いておくので、呼気の終わりの圧が設定の PEEP になる。
/// `rexv_cres` は、機械が知っている呼気の枝と呼気弁の抵抗(0.01 cmH2O/(L/s)。使用前の点検で測った値にあたる)
pub fn exp_valve_threshold_cmh2o(trigger_type: TriggerType, peep_ccm: i32, rexv_cres: u32) -> f64 {
    let rexv_cpls = cres_to_cpls(i32::try_from(rexv_cres).unwrap_or(i32::MAX));
    ccm_to_cmh2o(peep_ccm) - mlpm_to_lps(base_flow_mlpm(trigger_type)) * rexv_cpls
}

/// 呼気相の吸気弁の流量の指令(L/s)。
/// `since_exp_ms` は呼気が始まってからの時間、`py_ccm` は前の刻みの Y ピースの圧の測定値。
/// `filling` は、PEEP を上げた直後の区間の中(トリガーの種類によらず、PEEP を保つ分を足す)
pub fn exp_phase_insp_command_lps(
    trigger_type: TriggerType,
    since_exp_ms: u64,
    peep_ccm: i32,
    py_ccm: i32,
    filling: bool,
) -> f64 {
    let base_lps = if since_exp_ms >= BASE_FLOW_DELAY_MS {
        mlpm_to_lps(base_flow_mlpm(trigger_type))
    } else {
        0.0
    };
    if trigger_type == TriggerType::Flow || filling {
        // PEEP を下回った分だけ足す(患者が吸った分を、吸気弁が補う)
        let below_cmh2o = ccm_to_cmh2o((peep_ccm - py_ccm).max(0));
        (base_lps + PEEP_HOLD_GAIN_LPS_PER_CMH2O * below_cmh2o).min(max_flow_lps())
    } else {
        // 圧トリガー: 基礎流だけ(患者が吸うと、圧が下がる)
        base_lps
    }
}

/// PEEP を変えた直後の区間。判定は、整数の測定値と整数の刻みだけで決める
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub enum PeepChange {
    #[default]
    None,
    /// 上げた直後
    Raised { exp_left_ms: u64 },
    /// 下げた直後
    Lowered { until_tick: u64 },
}

impl PeepChange {
    /// PEEP を `from_ccm` から `to_ccm` に変えた(刻み `tick` から効く)
    pub fn changed(&mut self, tick: u64, from_ccm: i32, to_ccm: i32) {
        if to_ccm > from_ccm {
            *self = PeepChange::Raised {
                exp_left_ms: PEEP_RAISE_MAX_EXP_MS,
            };
        } else if to_ccm < from_ccm {
            *self = PeepChange::Lowered {
                until_tick: tick + PEEP_LOWER_LOCKOUT_MS,
            };
        }
    }

    /// 刻みごとに呼ぶ(`next_tick` は次の刻み)。区間が終わったら、元に戻す。
    /// 上げた直後の区間は、呼気相で、圧が届き、肺を満たす流量が収まり、トリガーの条件が外れたら終わる。
    /// 最大は呼気相の時間で 4 秒(吸気相の間は数えない。吸気の途中で上げると、肺を満たすのは次の呼気相になるため)。
    /// `expiring` は、この刻みが呼気相か
    pub fn observe(
        &mut self,
        next_tick: u64,
        settings: &Settings,
        sensed: &Sensed,
        expiring: bool,
    ) {
        match self {
            PeepChange::None => {}
            PeepChange::Raised { exp_left_ms } => {
                if !expiring {
                    return;
                }
                let reached = sensed.py_ccm >= settings.peep_ccm - PEEP_REACHED_BELOW_CCM;
                let fill_mlpm = i64::from(sensed.q_in_mlpm) - i64::from(sensed.q_ex_mlpm);
                let settled = reached
                    && fill_mlpm < PEEP_FILL_DONE_MLPM
                    && detect(settings, sensed).is_none();
                *exp_left_ms = exp_left_ms.saturating_sub(1);
                if settled || *exp_left_ms == 0 {
                    *self = PeepChange::None;
                }
            }
            PeepChange::Lowered { until_tick } => {
                if next_tick >= *until_tick {
                    *self = PeepChange::None;
                }
            }
        }
    }

    /// トリガーを受け付けないか
    pub fn blocks_trigger(&self) -> bool {
        *self != PeepChange::None
    }

    /// 上げた直後の区間の中(トリガーの種類によらず、PEEP を保つ分を足す)
    pub fn filling(&self) -> bool {
        matches!(self, PeepChange::Raised { .. })
    }

    /// 非同調を数えないか(上げた直後の区間だけ)
    pub fn suppresses_sync(&self) -> bool {
        matches!(self, PeepChange::Raised { .. })
    }

    pub fn hash_into(&self, h: &mut Fnv) {
        match *self {
            PeepChange::None => h.write_u64(0),
            PeepChange::Raised { exp_left_ms } => {
                h.write_u64(1);
                h.write_u64(exp_left_ms);
            }
            PeepChange::Lowered { until_tick } => {
                h.write_u64(2);
                h.write_u64(until_tick);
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
        let command =
            |since, py| exp_phase_insp_command_lps(TriggerType::Flow, since, 500, py, false);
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

    /// 圧トリガー: 基礎流 1 L/min だけ(圧が下がっても足さない)。PEEP を上げた直後だけ、PEEP を保つ分を足す
    #[test]
    fn pressure_trigger_base_flow_only() {
        let command = |since, py, filling| {
            exp_phase_insp_command_lps(TriggerType::Pressure, since, 500, py, filling)
        };
        assert_eq!(command(149, 300, false), 0.0);
        assert!((command(150, 500, false) - 1.0 / 60.0).abs() < 1e-12);
        assert!((command(150, 100, false) - 1.0 / 60.0).abs() < 1e-12);
        assert!((command(150, 300, true) - 1.0 / 60.0 - 2.0).abs() < 1e-12);
        assert!((command(0, 450, true) - 0.5).abs() < 1e-12);
    }

    /// 呼気弁が保つ圧: PEEP − 基礎流 × Rexv(流量トリガー 4 L/min・抵抗 2.0 で 0.13 cmH2O 低い)
    #[test]
    fn expiratory_valve_threshold_allows_for_the_base_flow() {
        let flow = exp_valve_threshold_cmh2o(TriggerType::Flow, 500, 200);
        assert!((flow - (5.0 - 4.0 / 60.0 * 2.0)).abs() < 1e-12, "{flow}");
        let pressure = exp_valve_threshold_cmh2o(TriggerType::Pressure, 800, 300);
        assert!((pressure - (8.0 - 1.0 / 60.0 * 3.0)).abs() < 1e-12);
    }

    /// PEEP を上げた直後: 圧が新しい PEEP − 0.5 に届き、肺を満たす流量が 2 L/min を下回り、トリガーの条件が外れるまで
    /// (最大は呼気相の 4 秒)。下げた直後: 500 ms
    #[test]
    fn peep_change_windows() {
        let s = settings(TriggerType::Flow);
        let sensed = |py_ccm, q_in_mlpm| Sensed {
            py_ccm,
            q_in_mlpm,
            ..Sensed::default()
        };
        let mut change = PeepChange::default();
        change.changed(1000, 500, 500);
        assert_eq!(change, PeepChange::None);
        change.changed(1000, 300, 500);
        assert!(change.blocks_trigger() && change.filling() && change.suppresses_sync());
        // まだ届かない(4.49)
        change.observe(1001, &s, &sensed(449, 0), true);
        assert!(change.filling());
        // 届いた(4.50)が、PEEP を保つ流量が肺へ流れ続けている
        change.observe(1002, &s, &sensed(450, 30_000), true);
        change.observe(1003, &s, &sensed(499, 2000), true);
        assert!(change.blocks_trigger() && change.filling() && change.suppresses_sync());
        // 流量が収まった
        change.observe(1004, &s, &sensed(499, 1999), true);
        assert_eq!(change, PeepChange::None);
        // 圧トリガーでも、流量が収まるまで続く(圧は、回路だけが満ちた所で届く)
        let p = settings(TriggerType::Pressure);
        change.changed(1000, 300, 500);
        change.observe(1010, &p, &sensed(460, 25_000), true);
        assert!(change.filling());
        change.observe(1500, &p, &sensed(498, 1500), true);
        assert_eq!(change, PeepChange::None);
        // 流量トリガーの設定が 2 L/min より鋭ければ、その条件が外れるまで
        let mut sharp = settings(TriggerType::Flow);
        sharp.flow_trigger_mlpm = 1000;
        change.changed(1000, 300, 500);
        change.observe(1500, &sharp, &sensed(499, 1500), true);
        assert!(change.blocks_trigger());
        change.observe(1501, &sharp, &sensed(499, 999), true);
        assert_eq!(change, PeepChange::None);
        // 届かなくても、呼気相の 4 秒で終わる。吸気相の刻みは数えない(吸気の途中で上げたとき)
        change.changed(1000, 300, 500);
        for tick in 1001..=2000 {
            change.observe(tick, &s, &sensed(1500, 30_000), false);
        }
        // 吸気の終わりのポーズで流量が 0 になっても、呼気相でなければ終えない
        change.observe(2001, &s, &sensed(1500, 0), false);
        assert!(change.filling());
        for tick in 2002..=6000 {
            change.observe(tick, &s, &sensed(100, 0), true);
        }
        assert!(change.blocks_trigger());
        change.observe(6001, &s, &sensed(100, 0), true);
        assert_eq!(change, PeepChange::None);
        // 下げた直後は 500 ms。PEEP を保つ分は足さない・非同調は数える
        change.changed(1000, 500, 300);
        assert!(change.blocks_trigger() && !change.filling() && !change.suppresses_sync());
        change.observe(1499, &s, &sensed(300, 0), true);
        assert!(change.blocks_trigger());
        change.observe(1500, &s, &sensed(300, 0), true);
        assert_eq!(change, PeepChange::None);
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
