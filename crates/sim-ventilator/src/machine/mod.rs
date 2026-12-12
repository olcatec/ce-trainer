//! 人工呼吸器(弁・制御・測定・相の状態機械)。
//!
//! 機械が見るのは、整数の測定値(`Sensed`)と整数の時刻だけ。相の切り替え・測定・打ち切りは、すべて整数で決める。
//! 浮動小数を使うのは、弁への指令(流量・圧)を作るところだけ。
//!
//! 1 刻みの中で、`control`(弁への指令。前の刻みの測定値から)→ 力学 → `observe`(測定の積み上げと呼吸の区切り)の順に呼ばれる。
//! `observe` が決めた相は、次の刻みから効く。
//!
//! いまのモードは VCV と PCV の、時間で始まる呼吸だけ。モードを足すときは、
//! `settings::Mode`・`BreathPlan::latch`(モード → 吸気の中の制御)・`Machine::next_breath`(吸気の始まり方)・
//! `Machine::inspiration_end`(吸気の終わり方)に足す。

pub mod measure;
pub mod pressure;
pub mod settings;
pub mod valve;
pub mod volume;

use serde::Serialize;

use crate::hash::Fnv;
use crate::plant::Sensed;
use crate::units::{ccm_to_cmh2o, mlpm_to_lps};
use measure::{BreathMeasure, Monitor, Trend};
use pressure::Gains;
use settings::{AlarmLimits, FlowShape, Mode, Settings, SettingsChange};
use valve::{ExpValve, ValveCommand, exp_phase_insp_command_lps, max_flow_lps};

/// 時間で終わる圧の吸気で、呼気弁が逃がし始める圧(目標からの高さ。cmH2O)
const RELIEF_ABOVE_TARGET_CMH2O: f64 = 1.0;

/// 呼吸の種類。患者のトリガーを足す手順で、補助・自発・バックアップを足す
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum BreathKind {
    /// 強制換気
    Mandatory,
}

/// 吸気が始まったきっかけ。患者のトリガーを足す手順で、流量・圧を足す
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum Trigger {
    /// 時間(60 ÷ 回数)
    Time,
}

/// 吸気の終わり方
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum CycledBy {
    /// 時間(吸気時間。VCV は + ポーズ)
    Time,
    /// 気道内圧が上限のアラームの値に達して、打ち切った
    PressureLimit,
}

impl BreathKind {
    fn code(self) -> u64 {
        match self {
            BreathKind::Mandatory => 1,
        }
    }

    /// 自発呼吸として数えるか(呼吸回数の「自発の数」)
    fn spontaneous(self) -> bool {
        match self {
            BreathKind::Mandatory => false,
        }
    }
}

impl Trigger {
    fn code(self) -> u64 {
        match self {
            Trigger::Time => 1,
        }
    }
}

impl CycledBy {
    fn code(self) -> u64 {
        match self {
            CycledBy::Time => 1,
            CycledBy::PressureLimit => 2,
        }
    }
}

/// 吸気の中の制御。モードではなく「量か圧か」で分ける(SIMV・PSV も、この 2 つの組み合わせで足せる)
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum InspControl {
    /// 決まった流量。流量の相は吸気時間で終わり、その後ポーズ(両方の弁を閉じる)
    Volume {
        vt_ml: u32,
        ti_ms: u32,
        pause_ms: u32,
        shape: FlowShape,
    },
    /// 圧を `PEEP + above_peep_ccm` に保ち、時間で終わる
    Pressure {
        above_peep_ccm: i32,
        ti_ms: u32,
        rise_ms: u32,
    },
}

impl InspControl {
    /// 吸気相の長さ(ms)
    pub fn insp_ms(&self) -> u32 {
        match *self {
            InspControl::Volume {
                ti_ms, pause_ms, ..
            } => ti_ms + pause_ms,
            InspControl::Pressure { ti_ms, .. } => ti_ms,
        }
    }

    fn hash_into(&self, h: &mut Fnv) {
        match *self {
            InspControl::Volume {
                vt_ml,
                ti_ms,
                pause_ms,
                shape,
            } => {
                h.write_u64(1);
                h.write_u64(vt_ml.into());
                h.write_u64(ti_ms.into());
                h.write_u64(pause_ms.into());
                h.write_u64(shape.code());
            }
            InspControl::Pressure {
                above_peep_ccm,
                ti_ms,
                rise_ms,
            } => {
                h.write_u64(2);
                h.write_u64(i64::from(above_peep_ccm) as u64);
                h.write_u64(ti_ms.into());
                h.write_u64(rise_ms.into());
            }
        }
    }
}

/// 吸気の始まりに写し取った設定(「次の吸気の始まりから効く」項目)。呼吸の途中で設定を確定しても、この呼吸は変わらない
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct BreathPlan {
    pub control: InspControl,
    /// 周期(ms)。この呼吸の吸気の始まりから、次の吸気の始まりまで
    pub period_ms: u32,
}

impl BreathPlan {
    pub fn latch(settings: &Settings) -> Self {
        let control = match settings.mode {
            Mode::Vcv => InspControl::Volume {
                vt_ml: settings.vt_ml,
                ti_ms: settings.ti_ms,
                pause_ms: settings.pause_ms,
                shape: settings.flow_shape,
            },
            Mode::Pcv => InspControl::Pressure {
                above_peep_ccm: settings.pinsp_ccm,
                ti_ms: settings.ti_ms,
                rise_ms: settings.rise_ms,
            },
        };
        BreathPlan {
            control,
            period_ms: settings.period_ms(),
        }
    }
}

/// 機械の相。APRV の低圧相は呼気相として足す
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum Phase {
    Insp,
    Exp,
}

/// `observe` が見つけた呼吸の区切り(次の刻みから効く)
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct Boundary {
    /// 呼吸が終わった(吸気の終わり方と、1 呼吸の測定値)
    pub ended: Option<(CycledBy, BreathMeasure)>,
    /// 吸気が始まった
    pub started: Option<(BreathKind, Trigger)>,
}

#[derive(Clone, Debug)]
pub struct Machine {
    /// 確定した設定(画面に出ている値)
    settings: Settings,
    limits: AlarmLimits,
    /// いまの呼吸が使っている設定
    plan: BreathPlan,
    phase: Phase,
    /// いまの呼吸の吸気が始まった刻み
    breath_start_tick: u64,
    kind: BreathKind,
    trigger: Trigger,
    /// いまの呼吸の吸気の終わり方(吸気が終わるまでは前の値)
    cycled_by: CycledBy,
    /// 前の量規定の呼吸の「流量の相の終わりの Y ピースの圧 − PEEP」(0.01 cmH2O)。回路の圧縮の分の上乗せに使う。最初は 0
    compress_ccm: i32,
    monitor: Monitor,
    /// 機械が知っている回路のコンプライアンス(µL/cmH2O。使用前の点検で測った値にあたる)
    cc_ulpc: u32,
    gains: Gains,
}

impl Machine {
    /// 刻み 0 に最初の吸気が始まる
    pub fn new(settings: Settings, limits: AlarmLimits, cc_ulpc: u32) -> Self {
        Machine {
            plan: BreathPlan::latch(&settings),
            settings,
            limits,
            phase: Phase::Insp,
            breath_start_tick: 0,
            kind: BreathKind::Mandatory,
            trigger: Trigger::Time,
            cycled_by: CycledBy::Time,
            compress_ccm: 0,
            monitor: Monitor::default(),
            cc_ulpc,
            gains: pressure::GAINS,
        }
    }

    pub fn settings(&self) -> &Settings {
        &self.settings
    }

    pub fn limits(&self) -> &AlarmLimits {
        &self.limits
    }

    pub fn phase(&self) -> Phase {
        self.phase
    }

    /// 最後に終わった呼吸の測定値
    pub fn last_breath(&self) -> Option<BreathMeasure> {
        self.monitor.last()
    }

    /// 分時換気量と呼吸回数
    pub fn trend(&self, tick: u64) -> Option<Trend> {
        self.monitor.trend(tick)
    }

    /// 吸気の始まりからの、Y ピースを通った正味の量(mL。換気量の波形)
    pub fn volume_ml(&self) -> f32 {
        self.monitor.volume_ml()
    }

    /// 設定をまとめて確定する。範囲・刻み・設定どうしの制約のどれかに当たれば、何も変えずに理由を返す。
    /// PEEP と酸素濃度はこの刻みから、ほかは次の吸気の始まりから効く
    pub fn set_settings(&mut self, change: &SettingsChange) -> Result<(), String> {
        let next = self.settings.with(change);
        next.check(&self.limits)?;
        self.settings = next;
        Ok(())
    }

    /// 弁への指令を作る。`sensed` は前の刻みの測定値、`pc_integral_cmh2o` は圧の制御の積分(連続量の状態)
    pub fn control(&self, tick: u64, sensed: &Sensed, pc_integral_cmh2o: &mut f64) -> ValveCommand {
        // PEEP は、確定した刻みから効く(写し取った値ではなく、いまの設定を使う)
        let peep_ccm = self.settings.peep_ccm;
        if self.phase == Phase::Exp {
            return ValveCommand {
                insp_lps: exp_phase_insp_command_lps(),
                exp_valve: ExpValve::Hold {
                    threshold_cmh2o: ccm_to_cmh2o(peep_ccm),
                },
            };
        }
        let elapsed_ms = u32::try_from(tick - self.breath_start_tick).unwrap_or(u32::MAX);
        match self.plan.control {
            InspControl::Volume {
                vt_ml,
                ti_ms,
                shape,
                ..
            } => {
                // 流量の相は時間で終える。その後(ポーズ)は流さない
                let insp_lps = if elapsed_ms < ti_ms {
                    let boost = volume::boost_mlpm(self.compress_ccm, self.cc_ulpc, vt_ml, ti_ms);
                    volume::command_lps(shape, vt_ml, ti_ms, elapsed_ms, boost)
                } else {
                    0.0
                };
                ValveCommand {
                    insp_lps,
                    exp_valve: ExpValve::Closed,
                }
            }
            InspControl::Pressure {
                above_peep_ccm,
                rise_ms,
                ..
            } => {
                if elapsed_ms == 0 {
                    *pc_integral_cmh2o =
                        pressure::initial_integral_cmh2o(self.gains, mlpm_to_lps(sensed.q_in_mlpm));
                }
                let target_cmh2o =
                    pressure::target_cmh2o(peep_ccm, above_peep_ccm, rise_ms, elapsed_ms);
                let insp_lps = pressure::command_lps(
                    self.gains,
                    pc_integral_cmh2o,
                    target_cmh2o,
                    ccm_to_cmh2o(sensed.py_ccm),
                    max_flow_lps(),
                );
                ValveCommand {
                    insp_lps,
                    // 時間で終わる圧の吸気は、目標 + 1 cmH2O を越えた分を逃がす(高圧で吐ける・咳で上がりすぎない)
                    exp_valve: ExpValve::Hold {
                        threshold_cmh2o: target_cmh2o + RELIEF_ABOVE_TARGET_CMH2O,
                    },
                }
            }
        }
    }

    /// この刻みの測定値を積み上げ、呼吸の区切りを決める(次の刻みから効く)。判定は整数だけ
    pub fn observe(&mut self, tick: u64, sensed: &Sensed) -> Boundary {
        let next_tick = tick + 1;
        match self.phase {
            Phase::Insp => {
                self.monitor.accumulate(true, sensed);
                let elapsed_ms = next_tick - self.breath_start_tick;
                if let InspControl::Volume { ti_ms, .. } = self.plan.control
                    && elapsed_ms == u64::from(ti_ms)
                {
                    // 流量の相の終わりの圧を、次の呼吸の上乗せのために覚える
                    self.compress_ccm = sensed.py_ccm - self.settings.peep_ccm;
                }
                if let Some(cycled_by) = self.inspiration_end(elapsed_ms, sensed) {
                    self.cycled_by = cycled_by;
                    self.phase = Phase::Exp;
                }
                Boundary::default()
            }
            Phase::Exp => {
                self.monitor.accumulate(false, sensed);
                let Some((kind, trigger)) = self.next_breath(next_tick) else {
                    return Boundary::default();
                };
                let measure = self
                    .monitor
                    .finish_breath(next_tick, self.kind.spontaneous());
                let ended = Some((self.cycled_by, measure));
                // 次の吸気の始まり: ここで設定を写し取る
                self.plan = BreathPlan::latch(&self.settings);
                self.phase = Phase::Insp;
                self.breath_start_tick = next_tick;
                self.kind = kind;
                self.trigger = trigger;
                Boundary {
                    ended,
                    started: Some((kind, trigger)),
                }
            }
        }
    }

    /// 吸気を終えるか。どのモードでも、気道内圧が上限に達したら、その場で打ち切る
    fn inspiration_end(&self, elapsed_ms: u64, sensed: &Sensed) -> Option<CycledBy> {
        if sensed.py_ccm >= self.limits.paw_high_ccm {
            return Some(CycledBy::PressureLimit);
        }
        (elapsed_ms >= u64::from(self.plan.control.insp_ms())).then_some(CycledBy::Time)
    }

    /// 呼気相で、次の吸気を始めるか。いまは時間(周期)だけ。患者のトリガーは、ここに足す
    fn next_breath(&self, next_tick: u64) -> Option<(BreathKind, Trigger)> {
        let due_tick = self.breath_start_tick + u64::from(self.plan.period_ms);
        (next_tick >= due_tick).then_some((BreathKind::Mandatory, Trigger::Time))
    }

    /// テスト用: 圧の制御の数値を変える(数値を決め直すための試し)
    #[doc(hidden)]
    pub fn debug_set_gains(&mut self, gains: Gains) {
        self.gains = gains;
    }

    pub fn hash_into(&self, h: &mut Fnv) {
        self.settings.hash_into(h);
        self.limits.hash_into(h);
        self.plan.control.hash_into(h);
        h.write_u64(self.plan.period_ms.into());
        h.write_bool(self.phase == Phase::Insp);
        h.write_u64(self.breath_start_tick);
        h.write_u64(self.kind.code());
        h.write_u64(self.trigger.code());
        h.write_u64(self.cycled_by.code());
        h.write_u64(i64::from(self.compress_ccm) as u64);
        self.monitor.hash_into(h);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn machine(mode: Mode) -> Machine {
        Machine::new(
            Settings::nominal(mode, 66_016),
            AlarmLimits::default(),
            1500,
        )
    }

    fn sensed(py_ccm: i32) -> Sensed {
        Sensed {
            py_ccm,
            ..Sensed::default()
        }
    }

    /// 刻みを進めて、吸気が終わった刻みと、次の吸気が始まった刻みを返す
    fn run_breath(machine: &mut Machine, from_tick: u64, py_ccm: i32) -> (u64, u64) {
        let mut insp_end = None;
        for tick in from_tick.. {
            let before = machine.phase();
            let boundary = machine.observe(tick, &sensed(py_ccm));
            if before == Phase::Insp && machine.phase() == Phase::Exp {
                insp_end = Some(tick + 1);
            }
            if boundary.started.is_some() {
                return (insp_end.unwrap_or(0), tick + 1);
            }
        }
        unreachable!()
    }

    /// VCV: 吸気は吸気時間 + ポーズで終わり、次の吸気は周期で始まる
    #[test]
    fn vcv_timing() {
        let mut m = machine(Mode::Vcv);
        assert_eq!(run_breath(&mut m, 0, 1500), (1000, 5000));
        let change = SettingsChange {
            pause_ms: Some(300),
            rate_bpm: Some(20),
            ..Default::default()
        };
        assert!(m.set_settings(&change).is_ok());
        // 呼吸の途中で確定した設定は、次の吸気から(この呼吸は周期 5 秒・ポーズなしのまま)
        assert_eq!(run_breath(&mut m, 5000, 1500), (6000, 10_000));
        assert_eq!(run_breath(&mut m, 10_000, 1500), (11_300, 13_000));
    }

    /// PCV: 吸気は吸気時間で終わる(ポーズは使わない)
    #[test]
    fn pcv_timing() {
        let mut m = machine(Mode::Pcv);
        let change = SettingsChange {
            ti_ms: Some(1500),
            pause_ms: Some(500),
            ..Default::default()
        };
        assert!(m.set_settings(&change).is_ok());
        assert_eq!(run_breath(&mut m, 0, 1500), (1000, 5000));
        assert_eq!(run_breath(&mut m, 5000, 1500), (6500, 10_000));
    }

    /// 気道内圧が上限に達したら、その刻みで吸気を打ち切る
    #[test]
    fn pressure_limit_cuts_inspiration() {
        let mut m = machine(Mode::Vcv);
        for tick in 0..300 {
            m.observe(tick, &sensed(3000));
        }
        assert_eq!(m.phase(), Phase::Insp);
        m.observe(300, &sensed(4000));
        assert_eq!(m.phase(), Phase::Exp);
        let mut ended = None;
        for tick in 301..5000 {
            if let Some(end) = m.observe(tick, &sensed(500)).ended {
                ended = Some(end);
            }
        }
        let (cycled_by, measure) = ended.expect("呼吸が終わっていない");
        assert_eq!(cycled_by, CycledBy::PressureLimit);
        assert_eq!(measure.insp_ms, 301);
        assert_eq!(measure.peak_ccm, 4000);
    }

    /// 量規定の指令: 流量の相の間だけ流し、呼気弁は閉じる。上乗せは前の呼吸の流量の相の終わりの圧から
    #[test]
    fn volume_command_and_boost() {
        let mut m = machine(Mode::Vcv);
        let change = SettingsChange {
            pause_ms: Some(200),
            ..Default::default()
        };
        assert!(m.set_settings(&change).is_ok());
        let mut integral = 0.0;
        let first = m.control(10, &sensed(500), &mut integral);
        // 460 mL ÷ 1.0 秒。最初の呼吸は上乗せなし
        assert!((first.insp_lps - 0.46).abs() < 1e-12);
        assert_eq!(first.exp_valve, ExpValve::Closed);
        // 1 呼吸目: 流量の相の終わり(1000 刻み目)の圧が 25、その後のポーズは 20
        for tick in 0..5000 {
            let py = match tick {
                0..=999 => 2500,
                1000..=1199 => 2000,
                _ => 500,
            };
            m.observe(tick, &sensed(py));
        }
        // 2 呼吸目: ポーズが効き、上乗せは (25 − 5) × 1.5 mL ÷ 1.0 秒 = 30 mL/s
        let flow = m.control(5010, &sensed(500), &mut integral);
        assert!((flow.insp_lps - 0.49).abs() < 1e-12, "{}", flow.insp_lps);
        let pause = m.control(6100, &sensed(2000), &mut integral);
        assert_eq!(pause.insp_lps, 0.0);
        assert_eq!(pause.exp_valve, ExpValve::Closed);
    }

    /// 圧規定の指令: 呼気弁は「目標 + 1」で逃がし、呼気相は PEEP を保つ。PEEP はその刻みから効く
    #[test]
    fn pressure_command_and_peep() {
        let mut m = machine(Mode::Pcv);
        m.debug_set_gains(Gains { kp: 1.0, ki: 10.0 });
        let mut integral = 0.0;
        // 目標 20 に対して 19: 比例の分だけで 1 L/s
        let command = m.control(500, &sensed(1900), &mut integral);
        assert!((command.insp_lps - 1.0).abs() < 1e-12);
        assert_eq!(
            command.exp_valve,
            ExpValve::Hold {
                threshold_cmh2o: 21.0
            }
        );
        for tick in 0..1000 {
            m.observe(tick, &sensed(2000));
        }
        assert_eq!(m.phase(), Phase::Exp);
        let change = SettingsChange {
            peep_ccm: Some(800),
            ..Default::default()
        };
        assert!(m.set_settings(&change).is_ok());
        let command = m.control(1000, &sensed(2000), &mut integral);
        assert_eq!(command.insp_lps, 0.0);
        assert_eq!(
            command.exp_valve,
            ExpValve::Hold {
                threshold_cmh2o: 8.0
            }
        );
    }

    /// 制約に当たる設定は、何も変えない
    #[test]
    fn rejected_settings_change_nothing() {
        let mut m = machine(Mode::Vcv);
        let before = m.settings().clone();
        let change = SettingsChange {
            vt_ml: Some(600),
            rate_bpm: Some(30),
            ti_ms: Some(1700),
            ..Default::default()
        };
        assert!(m.set_settings(&change).is_err());
        assert_eq!(m.settings(), &before);
    }
}
