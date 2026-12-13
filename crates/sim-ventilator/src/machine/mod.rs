//! 人工呼吸器(弁・制御・測定・相の状態機械)。
//!
//! 機械が見るのは、整数の測定値(`Sensed`)と整数の時刻だけ。相の切り替え・トリガー・測定・打ち切りは、すべて整数で決める。
//! 浮動小数を使うのは、弁への指令(流量・圧)を作るところだけ。
//!
//! 1 刻みの中で、`control`(弁への指令。前の刻みの測定値から)→ 力学 → `observe`(測定の積み上げと呼吸の区切り)の順に呼ばれる。
//! `observe` が決めた相は、次の刻みから効く。
//!
//! モードは VCV・PCV(時間か患者のトリガーで始まる)・PSV/CPAP・SIMV(量規定・圧規定。+PS)と、無呼吸のバックアップ換気。
//! モードを足すときは、`settings::Mode`・`BreathPlan::latch`(呼吸の種類 → 吸気の中の制御)・
//! `Machine::next_breath`(吸気の始まり方)・`Machine::inspiration_end`(吸気の終わり方)に足す。
//!
//! 患者のトリガーは、判定から 30 ms 後に吸気を始める(弁が開き始めるまでの遅れ)。その間は呼気相のまま。

pub mod backup;
pub mod measure;
pub mod pressure;
pub mod settings;
pub mod simv;
pub mod trigger;
pub mod valve;
pub mod volume;

use serde::Serialize;

use crate::hash::Fnv;
use crate::plant::Sensed;
use crate::units::{ccm_to_cmh2o, div_round, mlpm_to_lps};
use backup::{AlarmKind, BACKUP_PERIOD_MS, BACKUP_PINSP_CCM, BACKUP_TI_MS, Backup, VtLowAlarm};
use measure::{BreathMeasure, Monitor, Trend};
use pressure::Gains;
use settings::{AlarmLimits, FlowShape, Mode, Settings, SettingsChange, VT_LOW_ML};
use simv::{AFTER_SUPPORT_MS, Schedule, Slot};
use trigger::{LOCKOUT_MS, VALVE_DELAY_MS};
use valve::{ExpValve, ValveCommand, max_flow_lps};

/// 時間で終わる圧の吸気で、呼気弁が逃がし始める圧(目標からの高さ。cmH2O)
const RELIEF_ABOVE_TARGET_CMH2O: f64 = 1.0;
/// PS の吸気の最大吸気時間(ms)
pub const SUPPORT_MAX_INSP_MS: u32 = 3000;
/// PS の吸気を圧で終える: 目標をこれだけ越えた圧(0.01 cmH2O)が…
const SUPPORT_OVER_CCM: i32 = 200;
/// …この時間(ms)続いたら終える。
const SUPPORT_OVER_MS: u32 = 30;
/// 吸気の最初のこの時間(ms)は、圧での終了を見ない
const SUPPORT_OVER_SKIP_MS: u64 = 200;
/// 流量の不足の印: 量規定の吸気の中ほどで、圧が PEEP からこの高さ(0.01 cmH2O)を下回る
const STARVATION_BELOW_CCM: i32 = 200;
/// 1 回換気量の下限のアラームの既定: 症例の始めの値に対する %
const VT_LOW_DEFAULT_PCT: i64 = 60;

/// 呼吸の種類
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum BreathKind {
    /// 強制換気(時間で始まった)
    Mandatory,
    /// 補助換気(患者のトリガーで始まった強制換気)
    Assisted,
    /// 自発呼吸(PS の吸気。患者が始めて、患者が終える)
    Spontaneous,
    /// バックアップ換気
    Backup,
}

/// 吸気が始まったきっかけ
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum Trigger {
    /// 時間(周期・SIMV の予定時刻・無呼吸時間)
    Time,
    /// 流量トリガー
    Flow,
    /// 圧トリガー
    Pressure,
}

/// 吸気の終わり方
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum CycledBy {
    /// 時間(吸気時間。量規定は + ポーズ)
    Time,
    /// 気道内圧が上限のアラームの値に達して、打ち切った
    PressureLimit,
    /// PS の吸気: 流量が、最大流量の終了基準 % を下回った
    Flow,
    /// PS の吸気: 最大吸気時間(3.0 秒)
    MaxTime,
    /// PS の吸気: 圧が目標 + 2 cmH2O を 30 ms 続けて越えた
    Pressure,
}

impl BreathKind {
    fn code(self) -> u64 {
        match self {
            BreathKind::Mandatory => 1,
            BreathKind::Assisted => 2,
            BreathKind::Spontaneous => 3,
            BreathKind::Backup => 4,
        }
    }

    /// 自発呼吸として数えるか(呼吸回数の「自発の数」)
    pub fn spontaneous(self) -> bool {
        self == BreathKind::Spontaneous
    }
}

impl Trigger {
    fn code(self) -> u64 {
        match self {
            Trigger::Time => 1,
            Trigger::Flow => 2,
            Trigger::Pressure => 3,
        }
    }

    /// 患者のトリガーか
    pub fn by_patient(self) -> bool {
        self != Trigger::Time
    }
}

impl CycledBy {
    fn code(self) -> u64 {
        match self {
            CycledBy::Time => 1,
            CycledBy::PressureLimit => 2,
            CycledBy::Flow => 3,
            CycledBy::MaxTime => 4,
            CycledBy::Pressure => 5,
        }
    }
}

/// 吸気の中の制御。モードではなく「量か圧か・誰が終えるか」で分ける(SIMV は、この組み合わせ)
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum InspControl {
    /// 決まった流量。流量の相は吸気時間で終わり、その後ポーズ(両方の弁を閉じる)
    Volume {
        vt_ml: u32,
        ti_ms: u32,
        pause_ms: u32,
        shape: FlowShape,
    },
    /// 圧を `PEEP + above_peep_ccm` に保ち、時間で終わる(呼気弁は「目標 + 1」で逃がす)
    Pressure {
        above_peep_ccm: i32,
        ti_ms: u32,
        rise_ms: u32,
    },
    /// PS の吸気: 圧を `PEEP + above_peep_ccm` に保ち、患者が終える(呼気弁は閉じる)。0 が CPAP
    Support { above_peep_ccm: i32, rise_ms: u32 },
}

impl InspControl {
    /// 吸気相の長さの上限(ms)。量と、時間で終わる圧の吸気は、この長さで終わる
    pub fn insp_ms(&self) -> u32 {
        match *self {
            InspControl::Volume {
                ti_ms, pause_ms, ..
            } => ti_ms + pause_ms,
            InspControl::Pressure { ti_ms, .. } => ti_ms,
            InspControl::Support { .. } => SUPPORT_MAX_INSP_MS,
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
            InspControl::Support {
                above_peep_ccm,
                rise_ms,
            } => {
                h.write_u64(3);
                h.write_u64(i64::from(above_peep_ccm) as u64);
                h.write_u64(rise_ms.into());
            }
        }
    }
}

/// 吸気の始まりに写し取った設定(「次の吸気の始まりから効く」項目)。呼吸の途中で設定を確定しても、この呼吸は変わらない
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct BreathPlan {
    pub control: InspControl,
    /// 周期(ms)。VCV・PCV・バックアップ換気で、この呼吸の吸気の始まりから、次の時間での吸気の始まりまで
    pub period_ms: u32,
}

impl BreathPlan {
    /// 呼吸の種類とモードから、吸気の中の制御を決める
    pub fn latch(settings: &Settings, kind: BreathKind) -> Self {
        let support = InspControl::Support {
            above_peep_ccm: settings.ps_ccm,
            rise_ms: settings.rise_ms,
        };
        let control = match kind {
            BreathKind::Backup => InspControl::Pressure {
                above_peep_ccm: BACKUP_PINSP_CCM,
                ti_ms: BACKUP_TI_MS,
                rise_ms: settings.rise_ms,
            },
            BreathKind::Spontaneous => support,
            BreathKind::Mandatory | BreathKind::Assisted => match settings.mode {
                Mode::Vcv | Mode::SimvVc => InspControl::Volume {
                    vt_ml: settings.vt_ml,
                    ti_ms: settings.ti_ms,
                    pause_ms: settings.pause_ms,
                    shape: settings.flow_shape,
                },
                Mode::Pcv | Mode::SimvPc => InspControl::Pressure {
                    above_peep_ccm: settings.pinsp_ccm,
                    ti_ms: settings.ti_ms,
                    rise_ms: settings.rise_ms,
                },
                // PSV に強制換気は無い(判定から吸気の始まりまでの 30 ms の間にモードを変えたときだけ、ここに来る)
                Mode::Psv => support,
            },
        };
        let period_ms = if kind == BreathKind::Backup {
            BACKUP_PERIOD_MS
        } else {
            settings.period_ms()
        };
        BreathPlan { control, period_ms }
    }
}

/// 機械の相。APRV の低圧相は呼気相として足す
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum Phase {
    Insp,
    Exp,
}

/// 始まった吸気
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Started {
    pub kind: BreathKind,
    pub trigger: Trigger,
    /// 始めると決めた刻み。患者のトリガーは、吸気の始まりの 30 ms 前。時間で始まった呼吸は、吸気の始まりと同じ
    pub decided_tick: u64,
}

/// `observe` が見つけた区切り(次の刻みから効く)
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct Boundary {
    /// 呼吸が終わった(吸気の終わり方と、1 呼吸の測定値)
    pub ended: Option<(CycledBy, BreathMeasure)>,
    /// 吸気が始まった
    pub started: Option<Started>,
    /// 患者のトリガーを判定した(吸気は 30 ms 後に始まる)
    pub decided: Option<Trigger>,
    /// 吸気が終わって、呼気に移った
    pub insp_ended: bool,
    /// 量規定の吸気の中ほど(吸気時間の 50 % の時点)で、圧が PEEP + 2 cmH2O を下回った
    pub flow_starved: bool,
    /// バックアップ換気に入った(`true`)・元に戻った(`false`)。無呼吸のアラームも同じ時に始まり、終わる
    pub backup: Option<bool>,
    /// 1 回換気量の下限のアラームが鳴り始めた(`true`)・止んだ(`false`)
    pub vt_low_alarm: Option<bool>,
}

/// 判定の済んだ患者のトリガー(吸気弁が開き始めるのを待っている)
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
struct Pending {
    kind: BreathKind,
    trigger: Trigger,
    decided_tick: u64,
    /// 吸気が始まる刻み
    start_tick: u64,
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
    /// いまの呼吸の吸気が終わった刻み(吸気の間は、前の呼吸の値)
    insp_end_tick: u64,
    kind: BreathKind,
    trigger: Trigger,
    /// いまの呼吸の吸気の終わり方(吸気が終わるまでは前の値)
    cycled_by: CycledBy,
    /// 判定の済んだ患者のトリガー
    pending: Option<Pending>,
    /// 前の量規定の呼吸の「吸気の終わり(ポーズがあればポーズの終わり)の Y ピースの圧 − PEEP」(0.01 cmH2O)。
    /// 回路の圧縮の分の上乗せに使う。最初は 0
    compress_ccm: i32,
    /// PS の吸気: この吸気の Y ピースの流量の最大(mL/min)
    peak_flow_mlpm: i32,
    /// PS の吸気: 圧が目標 + 2 cmH2O を続けて越えている刻みの数
    over_ticks: u32,
    simv: Schedule,
    backup: Backup,
    vt_low: VtLowAlarm,
    monitor: Monitor,
    /// 機械が知っている回路のコンプライアンス(µL/cmH2O。使用前の点検で測った値にあたる)
    cc_ulpc: u32,
    gains: Gains,
}

impl Machine {
    /// VCV・PCV・SIMV は、刻み 0 に最初の強制換気が始まる。PSV/CPAP は呼気相から始まり、患者のトリガーを待つ
    pub fn new(settings: Settings, limits: AlarmLimits, cc_ulpc: u32) -> Self {
        let (phase, kind) = if settings.mode == Mode::Psv {
            (Phase::Exp, BreathKind::Spontaneous)
        } else {
            (Phase::Insp, BreathKind::Mandatory)
        };
        Machine {
            plan: BreathPlan::latch(&settings, kind),
            simv: Schedule::starting_at(settings.period_ms().into()),
            settings,
            limits,
            phase,
            breath_start_tick: 0,
            insp_end_tick: 0,
            kind,
            trigger: Trigger::Time,
            cycled_by: CycledBy::Time,
            pending: None,
            compress_ccm: 0,
            peak_flow_mlpm: 0,
            over_ticks: 0,
            backup: Backup::default(),
            vt_low: VtLowAlarm::default(),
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

    /// いまの呼吸の種類
    pub fn breath_kind(&self) -> BreathKind {
        self.kind
    }

    /// 吸気相なら、その吸気が始まった刻み
    pub fn inspiring_since(&self) -> Option<u64> {
        (self.phase == Phase::Insp).then_some(self.breath_start_tick)
    }

    /// バックアップ換気に入っているか
    pub fn in_backup(&self) -> bool {
        self.backup.active
    }

    /// 1 回換気量の下限のアラームが鳴っているか
    pub fn vt_low_alarming(&self) -> bool {
        self.vt_low.active
    }

    /// 鳴っているアラーム
    pub fn alarms(&self) -> Vec<AlarmKind> {
        let mut alarms = Vec::new();
        if self.backup.active {
            alarms.push(AlarmKind::Apnea);
        }
        if self.vt_low.active {
            alarms.push(AlarmKind::VtLow);
        }
        alarms
    }

    /// 最後に終わった呼吸の測定値
    pub fn last_breath(&self) -> Option<BreathMeasure> {
        self.monitor.last()
    }

    /// 分時換気量と呼吸回数。RSBI は、自発呼吸のモード(PSV/CPAP)で、バックアップ換気でないときだけ
    pub fn trend(&self, tick: u64) -> Option<Trend> {
        let spontaneous_mode = self.settings.mode == Mode::Psv && !self.backup.active;
        self.monitor.trend(tick, spontaneous_mode)
    }

    /// 平均の吸気時間(ms)。ダブルトリガーの数えに使う
    pub fn mean_insp_ms(&self, tick: u64) -> u32 {
        self.monitor.mean_insp_ms(tick)
    }

    /// 吸気の始まりからの、Y ピースを通った正味の量(mL。換気量の波形)
    pub fn volume_ml(&self) -> f32 {
        self.monitor.volume_ml()
    }

    /// 設定をまとめて確定する。範囲・刻み・設定どうしの制約のどれかに当たれば、何も変えずに理由を返す。
    /// PEEP・酸素濃度・トリガー・終了基準・無呼吸時間はこの刻みから、ほかは次の吸気の始まりから効く
    pub fn set_settings(&mut self, change: &SettingsChange) -> Result<(), String> {
        let next = self.settings.with(change);
        next.check(&self.limits)?;
        if next.mode.is_simv() && !self.settings.mode.is_simv() {
            // SIMV に入った: 最初の強制換気の予定は、いまの呼吸の吸気の始まりから 1 周期後
            self.simv = Schedule::starting_at(self.breath_start_tick + u64::from(next.period_ms()));
        }
        self.settings = next;
        Ok(())
    }

    /// 症例に書かなかったアラームの上下限を、症例の始めの値から決める(準備の時間の終わりに呼ぶ)。
    /// 1 回換気量の下限 = 最後の呼吸の呼気の量の 0.6 倍(10 mL の刻みに丸める)。呼吸が無ければ、設定の 1 回換気量から
    pub fn resolve_default_limits(&mut self) {
        if self.limits.vt_low_ml.is_some() {
            return;
        }
        let start_ml = match self.monitor.last() {
            Some(last) if last.vte_ml > 0 => i64::from(last.vte_ml),
            _ => i64::from(self.settings.vt_ml),
        };
        let vt_low_ml = div_round(start_ml * VT_LOW_DEFAULT_PCT, 1000) * 10;
        let clamped = vt_low_ml.clamp(VT_LOW_ML.min, VT_LOW_ML.max);
        self.limits.vt_low_ml = u32::try_from(clamped).ok();
    }

    /// 弁への指令を作る。`sensed` は前の刻みの測定値、`pc_integral_cmh2o` は圧の制御の積分(連続量の状態)
    pub fn control(&self, tick: u64, sensed: &Sensed, pc_integral_cmh2o: &mut f64) -> ValveCommand {
        // PEEP は、確定した刻みから効く(写し取った値ではなく、いまの設定を使う)
        let peep_ccm = self.settings.peep_ccm;
        if self.phase == Phase::Exp {
            // 患者のトリガーを判定してから吸気が始まるまでの 30 ms も、ここ(呼気相の指令のまま)
            return ValveCommand {
                insp_lps: trigger::exp_phase_insp_command_lps(
                    self.settings.trigger_type,
                    tick.saturating_sub(self.insp_end_tick),
                    peep_ccm,
                    sensed.py_ccm,
                ),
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
                let (insp_lps, target_cmh2o) = self.pressure_command(
                    above_peep_ccm,
                    rise_ms,
                    elapsed_ms,
                    sensed,
                    pc_integral_cmh2o,
                );
                ValveCommand {
                    insp_lps,
                    // 時間で終わる圧の吸気は、目標 + 1 cmH2O を越えた分を逃がす(高圧で吐ける・咳で上がりすぎない)
                    exp_valve: ExpValve::Hold {
                        threshold_cmh2o: target_cmh2o + RELIEF_ABOVE_TARGET_CMH2O,
                    },
                }
            }
            InspControl::Support {
                above_peep_ccm,
                rise_ms,
            } => {
                let (insp_lps, _) = self.pressure_command(
                    above_peep_ccm,
                    rise_ms,
                    elapsed_ms,
                    sensed,
                    pc_integral_cmh2o,
                );
                ValveCommand {
                    insp_lps,
                    // 患者が終える吸気は、呼気弁を閉じる(圧が上がったら、圧での終了 ③ で呼気に移る)
                    exp_valve: ExpValve::Closed,
                }
            }
        }
    }

    /// 圧の制御の指令(L/s)と、その刻みの目標の圧(cmH2O)
    fn pressure_command(
        &self,
        above_peep_ccm: i32,
        rise_ms: u32,
        elapsed_ms: u32,
        sensed: &Sensed,
        pc_integral_cmh2o: &mut f64,
    ) -> (f64, f64) {
        if elapsed_ms == 0 {
            *pc_integral_cmh2o =
                pressure::initial_integral_cmh2o(self.gains, mlpm_to_lps(sensed.q_in_mlpm));
        }
        let target_cmh2o =
            pressure::target_cmh2o(self.settings.peep_ccm, above_peep_ccm, rise_ms, elapsed_ms);
        let insp_lps = pressure::command_lps(
            self.gains,
            pc_integral_cmh2o,
            target_cmh2o,
            ccm_to_cmh2o(sensed.py_ccm),
            max_flow_lps(),
        );
        (insp_lps, target_cmh2o)
    }

    /// この刻みの測定値を積み上げ、呼吸の区切りを決める(次の刻みから効く)。判定は整数だけ
    pub fn observe(&mut self, tick: u64, sensed: &Sensed) -> Boundary {
        let next_tick = tick + 1;
        let mut boundary = Boundary::default();
        if self.settings.mode.is_simv() {
            self.simv.roll(next_tick, self.settings.period_ms());
        }
        if self.backup.active && !self.settings.mode.has_apnea_backup() {
            // バックアップ換気の無いモードに変えたら、バックアップ換気をやめる
            self.backup.leave();
            boundary.backup = Some(false);
        }
        match self.phase {
            Phase::Insp => {
                self.monitor.accumulate(true, sensed);
                let elapsed_ms = next_tick - self.breath_start_tick;
                if let InspControl::Volume { ti_ms, .. } = self.plan.control
                    && elapsed_ms == u64::from(ti_ms / 2)
                    && sensed.py_ccm < self.settings.peep_ccm + STARVATION_BELOW_CCM
                {
                    boundary.flow_starved = true;
                }
                if let Some(cycled_by) = self.inspiration_end(elapsed_ms, sensed) {
                    if let InspControl::Volume { .. } = self.plan.control {
                        // 吸気の終わり(ポーズがあればポーズの終わり)の圧を、次の呼吸の上乗せのために覚える
                        self.compress_ccm = sensed.py_ccm - self.settings.peep_ccm;
                    }
                    self.cycled_by = cycled_by;
                    self.phase = Phase::Exp;
                    self.insp_end_tick = next_tick;
                    boundary.insp_ended = true;
                }
            }
            Phase::Exp => {
                self.monitor.accumulate(false, sensed);
                let vt_low_ml = self.limits.vt_low_ml.unwrap_or(0);
                if self
                    .backup
                    .observe_expiration(self.monitor.exhaled_mlpm_ms(), vt_low_ml)
                {
                    boundary.backup = Some(false);
                }
                let start = match self.pending {
                    Some(pending) => (next_tick >= pending.start_tick).then_some(Started {
                        kind: pending.kind,
                        trigger: pending.trigger,
                        decided_tick: pending.decided_tick,
                    }),
                    None => match self.next_breath(next_tick, sensed) {
                        Some((kind, Trigger::Time)) => Some(Started {
                            kind,
                            trigger: Trigger::Time,
                            decided_tick: next_tick,
                        }),
                        Some((kind, trigger)) => {
                            // 吸気弁が開き始めるまで 30 ms 待つ
                            self.pending = Some(Pending {
                                kind,
                                trigger,
                                decided_tick: next_tick,
                                start_tick: next_tick + VALVE_DELAY_MS,
                            });
                            boundary.decided = Some(trigger);
                            None
                        }
                        None => None,
                    },
                };
                if let Some(started) = start {
                    self.start_breath(next_tick, started, &mut boundary);
                }
            }
        }
        boundary
    }

    /// 前の呼吸を締めて、次の吸気を始める
    fn start_breath(&mut self, next_tick: u64, started: Started, boundary: &mut Boundary) {
        if self.monitor.has_inspiration() {
            let measure = self
                .monitor
                .finish_breath(next_tick, self.kind.spontaneous());
            boundary.vt_low_alarm = self
                .vt_low
                .breath_ended(measure.vte_ml, self.limits.vt_low_ml);
            boundary.ended = Some((self.cycled_by, measure));
        } else {
            // PSV の開始の直後(まだ吸気が無い)は、呼吸として数えない(記録にも入れない)
            self.monitor.discard();
        }
        let Started { kind, trigger, .. } = started;
        if kind == BreathKind::Backup && self.backup.breath_started(trigger.by_patient()) {
            boundary.backup = Some(true);
        }
        let mandatory = matches!(kind, BreathKind::Mandatory | BreathKind::Assisted);
        if mandatory && self.settings.mode.is_simv() {
            self.simv
                .mandatory_started(next_tick, self.settings.period_ms());
        }
        // 次の吸気の始まり: ここで設定を写し取る
        self.plan = BreathPlan::latch(&self.settings, kind);
        self.phase = Phase::Insp;
        self.breath_start_tick = next_tick;
        self.kind = kind;
        self.trigger = trigger;
        self.pending = None;
        self.peak_flow_mlpm = 0;
        self.over_ticks = 0;
        boundary.started = Some(started);
    }

    /// 吸気を終えるか。どのモードでも、気道内圧が上限に達したら、その場で打ち切る
    fn inspiration_end(&mut self, elapsed_ms: u64, sensed: &Sensed) -> Option<CycledBy> {
        if sensed.py_ccm >= self.limits.paw_high_ccm {
            return Some(CycledBy::PressureLimit);
        }
        let InspControl::Support { above_peep_ccm, .. } = self.plan.control else {
            return (elapsed_ms >= u64::from(self.plan.control.insp_ms()))
                .then_some(CycledBy::Time);
        };
        // PS の吸気: ②(最大吸気時間)・③(圧)・①(流量)の早いもの
        if elapsed_ms >= u64::from(SUPPORT_MAX_INSP_MS) {
            return Some(CycledBy::MaxTime);
        }
        // ③ 圧が目標 + 2 cmH2O を 30 ms 続けて越える(最初の 0.2 秒は除く)。呼気の努力で圧が上がったとき
        let over_ccm = self.settings.peep_ccm + above_peep_ccm + SUPPORT_OVER_CCM;
        if elapsed_ms > SUPPORT_OVER_SKIP_MS && sensed.py_ccm > over_ccm {
            self.over_ticks += 1;
            if self.over_ticks >= SUPPORT_OVER_MS {
                return Some(CycledBy::Pressure);
            }
        } else {
            self.over_ticks = 0;
        }
        // ① 流量が、この吸気の最大流量の「終了基準 %」を下回る(終了基準は、確定した刻みから効く)
        self.peak_flow_mlpm = self.peak_flow_mlpm.max(sensed.q_y_mlpm);
        let below = i64::from(sensed.q_y_mlpm) * 100
            < i64::from(self.peak_flow_mlpm) * i64::from(self.settings.psv_cycle_pct);
        below.then_some(CycledBy::Flow)
    }

    /// 患者のトリガーが成り立っているか。吸気の終わりから 150 ms は受け付けない
    fn patient_trigger(&self, next_tick: u64, sensed: &Sensed) -> Option<Trigger> {
        if next_tick < self.insp_end_tick + LOCKOUT_MS {
            return None;
        }
        trigger::detect(&self.settings, sensed)
    }

    /// 呼気相で、次の吸気を始めるか。始まり方は、確定した設定のモードで決まる(モードは次の吸気の始まりから効く)。
    /// VCV・PCV の周期は、いまの呼吸が写し取った値(回数は次の吸気の始まりから効く)
    fn next_breath(&self, next_tick: u64, sensed: &Sensed) -> Option<(BreathKind, Trigger)> {
        let patient = self.patient_trigger(next_tick, sensed);
        if self.backup.active {
            // バックアップ換気: 回数 12 の圧規定。患者のトリガーでも始まる
            let due_tick = self.breath_start_tick + u64::from(BACKUP_PERIOD_MS);
            if next_tick >= due_tick {
                return Some((BreathKind::Backup, Trigger::Time));
            }
            return patient.map(|trigger| (BreathKind::Backup, trigger));
        }
        let next = match self.settings.mode {
            Mode::Vcv | Mode::Pcv => {
                let due_tick = self.breath_start_tick + u64::from(self.plan.period_ms);
                if next_tick >= due_tick {
                    Some((BreathKind::Mandatory, Trigger::Time))
                } else {
                    patient.map(|trigger| (BreathKind::Assisted, trigger))
                }
            }
            Mode::Psv => patient.map(|trigger| (BreathKind::Spontaneous, trigger)),
            Mode::SimvVc | Mode::SimvPc => self.simv_next(next_tick, patient),
        };
        if next.is_some() {
            return next;
        }
        // 無呼吸: 吸気の始まり(強制・自発とも)から無呼吸時間が過ぎても、次の吸気が無い
        let apnea_tick = self.breath_start_tick + u64::from(self.settings.apnea_ms);
        (self.settings.mode.has_apnea_backup() && next_tick >= apnea_tick)
            .then_some((BreathKind::Backup, Trigger::Time))
    }

    /// SIMV の次の吸気
    fn simv_next(&self, next_tick: u64, patient: Option<Trigger>) -> Option<(BreathKind, Trigger)> {
        let assisted = patient.map(|trigger| (BreathKind::Assisted, trigger));
        let spontaneous = patient.map(|trigger| (BreathKind::Spontaneous, trigger));
        match self.simv.slot(next_tick, self.settings.period_ms()) {
            Slot::Delivered | Slot::Outside => spontaneous,
            Slot::Window => assisted,
            Slot::Due => {
                // 予定時刻に PS の吸気が続いていたら、その吸気が終わって 300 ms 過ぎてから(その間のトリガーは受ける)
                let support_overran =
                    self.kind == BreathKind::Spontaneous && self.insp_end_tick > self.simv.due_tick;
                if support_overran && next_tick < self.insp_end_tick + AFTER_SUPPORT_MS {
                    assisted
                } else {
                    Some((BreathKind::Mandatory, Trigger::Time))
                }
            }
        }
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
        h.write_u64(self.insp_end_tick);
        h.write_u64(self.kind.code());
        h.write_u64(self.trigger.code());
        h.write_u64(self.cycled_by.code());
        h.write_bool(self.pending.is_some());
        if let Some(pending) = &self.pending {
            h.write_u64(pending.kind.code());
            h.write_u64(pending.trigger.code());
            h.write_u64(pending.decided_tick);
            h.write_u64(pending.start_tick);
        }
        h.write_u64(i64::from(self.compress_ccm) as u64);
        h.write_u64(i64::from(self.peak_flow_mlpm) as u64);
        h.write_u64(self.over_ticks.into());
        self.simv.hash_into(h);
        self.backup.hash_into(h);
        self.vt_low.hash_into(h);
        self.monitor.hash_into(h);
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use settings::TriggerType;

    fn machine(mode: Mode) -> Machine {
        Machine::new(
            Settings::nominal(mode, 66_016),
            AlarmLimits::default(),
            1500,
        )
    }

    fn machine_with(mode: Mode, change: SettingsChange) -> Machine {
        let settings = Settings::nominal(mode, 66_016).with(&change);
        assert_eq!(settings.check(&AlarmLimits::default()), Ok(()));
        Machine::new(settings, AlarmLimits::default(), 1500)
    }

    fn sensed(py_ccm: i32) -> Sensed {
        Sensed {
            py_ccm,
            ..Sensed::default()
        }
    }

    /// 流量トリガー(既定 2 L/min)が成り立つ測定値: 吸気弁 6 L/min・呼気弁 0
    fn pulling(py_ccm: i32) -> Sensed {
        Sensed {
            py_ccm,
            q_in_mlpm: 6000,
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

    /// 1 つの区切りの記録(時刻の表)
    #[derive(Clone, Copy, Debug, PartialEq, Eq)]
    enum Mark {
        /// 患者のトリガーを判定した刻み
        Decided(u64),
        /// 吸気が始まった刻み
        Start(u64, BreathKind, Trigger),
        /// 吸気が終わった刻み
        End(u64, CycledBy),
        BackupOn(u64),
        BackupOff(u64),
    }

    /// `until_tick` まで進めて、区切りを集める。`feed` は、その刻みの測定値を返す(刻みと、その時の相から)
    fn run(
        machine: &mut Machine,
        from_tick: u64,
        until_tick: u64,
        mut feed: impl FnMut(u64, Phase) -> Sensed,
    ) -> Vec<Mark> {
        let mut marks = Vec::new();
        for tick in from_tick..until_tick {
            let boundary = machine.observe(tick, &feed(tick, machine.phase()));
            let at = tick + 1;
            if boundary.decided.is_some() {
                marks.push(Mark::Decided(at));
            }
            if boundary.insp_ended {
                marks.push(Mark::End(at, machine.cycled_by));
            }
            match boundary.backup {
                Some(true) => marks.push(Mark::BackupOn(at)),
                Some(false) => marks.push(Mark::BackupOff(at)),
                None => {}
            }
            if let Some(started) = boundary.started {
                marks.push(Mark::Start(at, started.kind, started.trigger));
            }
        }
        marks
    }

    fn starts(marks: &[Mark]) -> Vec<(u64, BreathKind, Trigger)> {
        marks
            .iter()
            .filter_map(|mark| match *mark {
                Mark::Start(at, kind, trigger) => Some((at, kind, trigger)),
                _ => None,
            })
            .collect()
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

    /// 量規定の指令: 流量の相の間だけ流し、呼気弁は閉じる。
    /// 上乗せは、前の呼吸の吸気の終わり(ポーズがあればポーズの終わり)の圧から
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
        // 1 呼吸目(ポーズなし): 吸気の終わり(1000 刻み目)の圧が 25
        for tick in 0..5000 {
            let py = if tick < 1000 { 2500 } else { 500 };
            m.observe(tick, &sensed(py));
        }
        // 2 呼吸目: ポーズが効く。上乗せは (25 − 5) × 1.5 mL ÷ 1.0 秒 = 30 mL/s
        let flow = m.control(5010, &sensed(500), &mut integral);
        assert!((flow.insp_lps - 0.49).abs() < 1e-12, "{}", flow.insp_lps);
        let pause = m.control(6100, &sensed(2000), &mut integral);
        assert_eq!(pause.insp_lps, 0.0);
        assert_eq!(pause.exp_valve, ExpValve::Closed);
        // 2 呼吸目: 流量の相の終わりの圧が 25、ポーズの終わり(1200 刻み目)の圧が 20
        for tick in 5000..10_000 {
            let py = match tick - 5000 {
                0..=999 => 2500,
                1000..=1199 => 2000,
                _ => 500,
            };
            m.observe(tick, &sensed(py));
        }
        // 3 呼吸目: 上乗せは、ポーズの終わりの圧から。(20 − 5) × 1.5 mL ÷ 1.0 秒 = 22.5 mL/s
        let flow = m.control(10_010, &sensed(500), &mut integral);
        assert!((flow.insp_lps - 0.4825).abs() < 1e-12, "{}", flow.insp_lps);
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
        // 呼気の始め(150 ms まで)は基礎流を流さない。圧は PEEP より上なので、PEEP を保つ分も 0
        let command = m.control(1000, &sensed(2000), &mut integral);
        assert_eq!(command.insp_lps, 0.0);
        assert_eq!(
            command.exp_valve,
            ExpValve::Hold {
                threshold_cmh2o: 8.0
            }
        );
        // 150 ms から基礎流 4 L/min。圧が PEEP より 0.5 低ければ、0.5 L/s を足す
        let command = m.control(1150, &sensed(800), &mut integral);
        assert!((command.insp_lps - 4.0 / 60.0).abs() < 1e-12);
        let command = m.control(1150, &sensed(750), &mut integral);
        assert!((command.insp_lps - 4.0 / 60.0 - 0.5).abs() < 1e-12);
    }

    /// PS の指令: 圧を PEEP + PS に保ち、呼気弁は閉じる
    #[test]
    fn support_command_closes_the_expiratory_valve() {
        let mut m = machine(Mode::Psv);
        let marks = run(&mut m, 0, 400, |tick, _| {
            if tick >= 300 {
                pulling(480)
            } else {
                sensed(500)
            }
        });
        assert_eq!(
            marks,
            vec![
                Mark::Decided(301),
                Mark::Start(331, BreathKind::Spontaneous, Trigger::Flow)
            ]
        );
        let mut integral = 0.0;
        // 立ち上がり(0.1 秒)の後の目標は 5 + 8 = 13。12 なら、比例の分だけで 1 L/s
        let command = m.control(331 + 200, &sensed(1200), &mut integral);
        assert!((command.insp_lps - 1.0).abs() < 1e-12);
        assert_eq!(command.exp_valve, ExpValve::Closed);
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

    /// VCV・PCV も患者のトリガーで始まる(補助換気)。吸気は、判定の 30 ms 後に始まる。
    /// 吸気の終わりから 150 ms は受け付けない。トリガーされた呼吸からも、周期を数え直す
    #[test]
    fn assist_control_trigger_timing() {
        for mode in [Mode::Vcv, Mode::Pcv] {
            let mut m = machine(mode);
            // 吸気は 0〜1000。呼気の間ずっと吸っている(トリガーの条件が成り立つ)測定値を与える
            let marks = run(&mut m, 0, 1300, |_, phase| match phase {
                Phase::Insp => sensed(1500),
                Phase::Exp => pulling(480),
            });
            assert_eq!(
                marks,
                vec![
                    Mark::End(1000, CycledBy::Time),
                    // 1000 + 150 ms から受け付ける
                    Mark::Decided(1150),
                    Mark::Start(1180, BreathKind::Assisted, Trigger::Flow),
                ],
                "{mode:?}"
            );
            // その後は吸わない: トリガーされた吸気の始まりから 1 周期(5 秒)後に、時間で始まる
            let marks = run(&mut m, 1300, 6300, |_, _| sensed(500));
            assert_eq!(
                starts(&marks),
                vec![(6180, BreathKind::Mandatory, Trigger::Time)],
                "{mode:?}"
            );
        }
    }

    /// 圧トリガー: Y ピースの圧が「PEEP − 設定」以下。流量は見ない
    #[test]
    fn pressure_trigger_timing() {
        let change = SettingsChange {
            trigger_type: Some(TriggerType::Pressure),
            pressure_trigger_ccm: Some(150),
            ..Default::default()
        };
        let mut m = machine_with(Mode::Pcv, change);
        let marks = run(&mut m, 0, 2100, |tick, _| match tick {
            0..=999 => sensed(2000),
            // 流量トリガーなら成り立つ流量でも、圧が下がるまでは始まらない
            1000..=1999 => pulling(351),
            _ => sensed(350),
        });
        assert_eq!(
            marks,
            vec![
                Mark::End(1000, CycledBy::Time),
                Mark::Decided(2001),
                Mark::Start(2031, BreathKind::Assisted, Trigger::Pressure),
            ]
        );
    }

    /// PSV: 患者のトリガーだけで始まる(時間では始まらない)
    #[test]
    fn psv_starts_only_by_patient_trigger() {
        let mut m = machine(Mode::Psv);
        assert_eq!(m.phase(), Phase::Exp);
        let marks = run(&mut m, 0, 9000, |tick, _| {
            if tick == 8000 {
                pulling(480)
            } else {
                sensed(500)
            }
        });
        assert_eq!(
            marks,
            vec![
                Mark::Decided(8001),
                Mark::Start(8031, BreathKind::Spontaneous, Trigger::Flow)
            ]
        );
    }

    /// PS の吸気 `from` 刻みから、測定値を与えて、吸気が終わった時間(吸気の始まりから。ms)と終わり方を返す
    fn support_end(
        m: &mut Machine,
        mut feed: impl FnMut(u64) -> Sensed,
    ) -> Option<(u64, CycledBy)> {
        // 刻み 200 で判定 → 231 に吸気が始まる(開始から 150 ms は、トリガーを受け付けない)
        let marks = run(m, 0, 231, |tick, _| {
            if tick == 200 {
                pulling(480)
            } else {
                sensed(500)
            }
        });
        assert_eq!(starts(&marks).len(), 1);
        let marks = run(m, 231, 231 + 4000, |tick, phase| match phase {
            Phase::Insp => feed(tick - 231),
            Phase::Exp => sensed(500),
        });
        marks.iter().find_map(|mark| match *mark {
            Mark::End(at, cycled_by) => Some((at - 231, cycled_by)),
            _ => None,
        })
    }

    fn flowing(py_ccm: i32, q_y_mlpm: i32) -> Sensed {
        Sensed {
            py_ccm,
            q_y_mlpm,
            ..Sensed::default()
        }
    }

    /// PS の吸気の終わり ①: 流量が、最大流量の終了基準 % を下回った刻み。
    /// 流量は 0.2 秒で 60 L/min まで上がり、その後 1 ms に 0.05 L/min ずつ下がる
    #[test]
    fn support_cycles_by_flow() {
        let flow = |ms: u64| {
            let ms = ms as i32;
            if ms < 200 {
                300 * (ms + 1)
            } else {
                60_000 - 50 * (ms - 200)
            }
        };
        for (cycle_pct, expected_ms) in [(10, 1282), (25, 1102), (50, 802), (70, 562)] {
            let change = SettingsChange {
                psv_cycle_pct: Some(cycle_pct),
                ..Default::default()
            };
            let mut m = machine_with(Mode::Psv, change);
            let end = support_end(&mut m, |ms| flowing(1300, flow(ms)));
            // 60 L/min × 25 % = 15 L/min を下回るのは、200 + 901 刻み目(その刻みが吸気の最後)
            assert_eq!(end, Some((expected_ms, CycledBy::Flow)), "{cycle_pct} %");
        }
    }

    /// 終了基準は、確定した刻みから効く(吸気の途中で変えると、その吸気から)
    #[test]
    fn cycle_criterion_applies_immediately() {
        let mut m = machine(Mode::Psv);
        let marks = run(&mut m, 0, 231, |tick, _| {
            if tick == 200 {
                pulling(480)
            } else {
                sensed(500)
            }
        });
        assert_eq!(starts(&marks).len(), 1);
        // 最大 60 L/min の後、40 L/min(67 %)で続く
        let marks = run(&mut m, 231, 631, |tick, _| {
            flowing(1300, if tick < 331 { 60_000 } else { 40_000 })
        });
        assert_eq!(marks, vec![]);
        let change = SettingsChange {
            psv_cycle_pct: Some(70),
            ..Default::default()
        };
        assert!(m.set_settings(&change).is_ok());
        let marks = run(&mut m, 631, 640, |_, _| flowing(1300, 40_000));
        assert_eq!(marks, vec![Mark::End(632, CycledBy::Flow)]);
    }

    /// PS の吸気の終わり ②: 流量が下がらなければ、最大吸気時間 3.0 秒
    #[test]
    fn support_cycles_by_max_time() {
        let mut m = machine(Mode::Psv);
        let end = support_end(&mut m, |_| flowing(1300, 30_000));
        assert_eq!(end, Some((3000, CycledBy::MaxTime)));
    }

    /// PS の吸気の終わり ③: 圧が目標 + 2 cmH2O を 30 ms 続けて越える(最初の 0.2 秒は除く)。
    /// 目標は PEEP 5 + PS 8 = 13。15.00 は「越える」に入らない
    #[test]
    fn support_cycles_by_pressure() {
        // 最初から越えていても、0.2 秒までは数えない: 201〜230 刻み目の 30 刻みで終わる
        let mut m = machine(Mode::Psv);
        let end = support_end(&mut m, |_| flowing(1501, 30_000));
        assert_eq!(end, Some((230, CycledBy::Pressure)));
        // ちょうど目標 + 2 は越えていない
        let mut m = machine(Mode::Psv);
        let end = support_end(&mut m, |_| flowing(1500, 30_000));
        assert_eq!(end, Some((3000, CycledBy::MaxTime)));
        // 29 刻みで途切れたら、数え直す。500 刻み目から続けて越えると、529 刻み目… ではなく 30 刻み目の 530 で終わる
        let mut m = machine(Mode::Psv);
        let end = support_end(&mut m, |ms| {
            let over = matches!(ms, 300..=328) || ms >= 500;
            flowing(if over { 1600 } else { 1300 }, 30_000)
        });
        assert_eq!(end, Some((530, CycledBy::Pressure)));
    }

    /// PS の吸気でも、気道内圧の上限に達したら打ち切る
    #[test]
    fn support_is_cut_by_the_pressure_limit() {
        let mut m = machine(Mode::Psv);
        let end = support_end(&mut m, |ms| {
            flowing(if ms == 50 { 4000 } else { 1300 }, 30_000)
        });
        assert_eq!(end, Some((51, CycledBy::PressureLimit)));
    }

    /// SIMV の測定値: `pulls` の刻みにだけ、トリガーの条件が成り立つ。PS の吸気は、流量が下がって 400 ms で終わる
    fn simv_feed(m: &Machine, pulls: &[u64], tick: u64, phase: Phase) -> Sensed {
        match phase {
            Phase::Exp if pulls.contains(&tick) => pulling(480),
            Phase::Exp => sensed(500),
            Phase::Insp => {
                let elapsed = tick - m.breath_start_tick;
                flowing(1300, if elapsed < 399 { 30_000 } else { 1000 })
            }
        }
    }

    fn simv(mode: Mode, rate_bpm: u32) -> Machine {
        let change = SettingsChange {
            rate_bpm: Some(rate_bpm),
            ..Default::default()
        };
        machine_with(mode, change)
    }

    /// SIMV の時刻の表(回数 10 = 周期 6 秒。窓は予定時刻の手前 1.8 秒)。
    /// トリガーが無ければ、予定時刻(0・6000・12000…)に強制換気
    #[test]
    fn simv_without_triggers_follows_the_schedule() {
        for mode in [Mode::SimvVc, Mode::SimvPc] {
            let mut m = simv(mode, 10);
            assert_eq!(m.phase(), Phase::Insp);
            let marks = run(&mut m, 0, 19_000, |_, _| sensed(500));
            assert_eq!(
                starts(&marks),
                vec![
                    (6000, BreathKind::Mandatory, Trigger::Time),
                    (12_000, BreathKind::Mandatory, Trigger::Time),
                    (18_000, BreathKind::Mandatory, Trigger::Time),
                ],
                "{mode:?}"
            );
        }
    }

    /// 窓の外のトリガーは PS の自発呼吸、窓の中のトリガーは強制換気の前倒し。
    /// 前倒ししても予定は動かず、1 周期に強制換気は 1 回(前倒しの後、予定時刻までのトリガーは PS)
    #[test]
    fn simv_window_and_one_mandatory_per_period() {
        let mut m = simv(Mode::SimvVc, 10);
        // 2000: 窓の外(窓は 4200 から)。4198 に判定 → 窓の外。4199 に判定(4200)→ 窓の中
        let pulls = [2000, 4199, 5500, 9000, 11_000, 13_000];
        let mut marks = Vec::new();
        for tick in 0..19_000 {
            let phase = m.phase();
            let feed = simv_feed(&m, &pulls, tick, phase);
            let boundary = m.observe(tick, &feed);
            if let Some(started) = boundary.started {
                marks.push((
                    tick + 1,
                    started.kind,
                    started.trigger,
                    started.decided_tick,
                ));
            }
        }
        assert_eq!(
            marks,
            vec![
                // 窓の外: PS の自発呼吸
                (2031, BreathKind::Spontaneous, Trigger::Flow, 2001),
                // 窓の中(4200〜5999): 強制換気を前倒し
                (4230, BreathKind::Assisted, Trigger::Flow, 4200),
                // 前倒しの後、予定時刻(6000)までのトリガーは PS
                (5531, BreathKind::Spontaneous, Trigger::Flow, 5501),
                // 予定時刻 6000 には、もう出さない(この周期の強制換気は済んだ)。9000 は次の窓(10200〜)の外
                (9031, BreathKind::Spontaneous, Trigger::Flow, 9001),
                // 次の窓の中: 前倒し
                (11_031, BreathKind::Assisted, Trigger::Flow, 11_001),
                // 次の周期(予定 18000。窓は 16200 から)の窓の外: PS
                (13_031, BreathKind::Spontaneous, Trigger::Flow, 13_001),
                // トリガーが無ければ、予定時刻(18000)に強制換気。予定は 6000 ごとのまま
                (18_000, BreathKind::Mandatory, Trigger::Time, 18_000),
            ]
        );
    }

    /// 強制換気の平均の回数は変わらない: 前倒しがあっても、どの周期(予定時刻の手前 6 秒)にも強制換気はちょうど 1 回
    #[test]
    fn simv_mean_rate_is_kept() {
        let mut m = simv(Mode::SimvPc, 10);
        let mut per_period = [0_u32; 20];
        let mut assisted = 0;
        let mut spontaneous = 0;
        for tick in 0..120_000_u64 {
            let phase = m.phase();
            // 2.5 秒ごとに吸う(周期 6 秒と合わない)
            let pulls = [tick - tick % 2500 + 700];
            let feed = simv_feed(&m, &pulls, tick, phase);
            if let Some(started) = m.observe(tick, &feed).started {
                match started.kind {
                    BreathKind::Mandatory | BreathKind::Assisted => {
                        // 予定時刻 6000 × k の強制換気は、(6000 × (k − 1), 6000 × k] に始まる
                        per_period[((tick + 1 - 1) / 6000) as usize] += 1;
                        if started.kind == BreathKind::Assisted {
                            assisted += 1;
                        }
                    }
                    _ => spontaneous += 1,
                }
            }
        }
        // 刻み 0 の最初の強制換気は、ここでは数えていない(始まった後から見ている)
        assert_eq!(per_period, [1; 20]);
        // 前倒しも、PS の自発呼吸も、両方が起きている
        assert!(assisted >= 5, "{assisted}");
        assert!(spontaneous >= 15, "{spontaneous}");
    }

    /// 予定時刻に PS の吸気が続いていたら、その吸気が終わって 300 ms 過ぎてから強制換気。予定は動かさない
    #[test]
    fn simv_waits_for_a_support_breath_at_the_due_time() {
        let mut m = simv(Mode::SimvVc, 10);
        // 3000 の PS(窓の外)が、流量が下がらずに最大吸気時間まで続く… と窓に入るので、
        // 窓の外で始まり予定時刻をまたぐ PS を作るために、窓の直前(4100)に判定させ、2.5 秒続ける
        let mut marks = Vec::new();
        for tick in 0..14_000 {
            let feed = match m.phase() {
                Phase::Exp if tick == 4100 => pulling(480),
                Phase::Exp => sensed(500),
                Phase::Insp => {
                    let elapsed = tick - m.breath_start_tick;
                    flowing(1300, if elapsed < 2499 { 30_000 } else { 1000 })
                }
            };
            let boundary = m.observe(tick, &feed);
            if boundary.insp_ended {
                marks.push(Mark::End(tick + 1, m.cycled_by));
            }
            if let Some(started) = boundary.started {
                marks.push(Mark::Start(tick + 1, started.kind, started.trigger));
            }
        }
        assert_eq!(
            marks,
            vec![
                // 刻み 0 の強制換気(量規定・吸気 1.0 秒)
                Mark::End(1000, CycledBy::Time),
                // PS: 4131 に始まり、2500 ms 続いて 6631 に終わる(予定時刻 6000 をまたぐ)
                Mark::Start(4131, BreathKind::Spontaneous, Trigger::Flow),
                Mark::End(6631, CycledBy::Flow),
                // 終わって 300 ms 後に強制換気
                Mark::Start(6931, BreathKind::Mandatory, Trigger::Time),
                Mark::End(7931, CycledBy::Time),
                // 予定は動かさない: 次は 12000
                Mark::Start(12_000, BreathKind::Mandatory, Trigger::Time),
                Mark::End(13_000, CycledBy::Time),
            ]
        );
    }

    /// その 300 ms の間(受け付けない 150 ms の後)のトリガーは、強制換気を始める
    #[test]
    fn simv_trigger_while_waiting_starts_the_mandatory_breath() {
        let mut m = simv(Mode::SimvVc, 10);
        let mut marks = Vec::new();
        for tick in 0..8000 {
            let feed = match m.phase() {
                Phase::Exp if tick == 4100 || tick >= 6631 => pulling(480),
                Phase::Exp => sensed(500),
                Phase::Insp => {
                    let elapsed = tick - m.breath_start_tick;
                    flowing(1300, if elapsed < 2499 { 30_000 } else { 1000 })
                }
            };
            if let Some(started) = m.observe(tick, &feed).started {
                marks.push((tick + 1, started.kind, started.trigger));
            }
        }
        // PS の終わり 6631 + 150 = 6781 に判定、30 ms 後に強制換気(補助)
        assert_eq!(
            marks[..2],
            [
                (4131, BreathKind::Spontaneous, Trigger::Flow),
                (6811, BreathKind::Assisted, Trigger::Flow),
            ]
        );
    }

    /// SIMV に入ったとき、最初の強制換気の予定は、いまの呼吸の吸気の始まりから 1 周期後
    #[test]
    fn entering_simv_schedules_from_the_current_breath() {
        let mut m = machine(Mode::Vcv);
        run(&mut m, 0, 7000, |_, _| sensed(500));
        // VCV の 2 呼吸目は 5000 に始まった。7000 で SIMV(回数 10)に変える
        let change = SettingsChange {
            mode: Some(Mode::SimvPc),
            rate_bpm: Some(10),
            ..Default::default()
        };
        assert!(m.set_settings(&change).is_ok());
        let marks = run(&mut m, 7000, 18_000, |_, _| sensed(500));
        assert_eq!(
            starts(&marks),
            vec![
                (11_000, BreathKind::Mandatory, Trigger::Time),
                (17_000, BreathKind::Mandatory, Trigger::Time),
            ]
        );
    }

    /// 無呼吸: 吸気の始まりから無呼吸時間(20 秒)が過ぎても次の吸気が無いと、バックアップ換気
    /// (圧規定・回数 12・吸気圧 15・吸気時間 1.2 秒)に入る。患者のトリガーが 3 回続き、呼気の量が下限以上なら戻る
    #[test]
    fn apnea_backup_entry_and_return() {
        let mut m = Machine::new(
            Settings::nominal(Mode::Psv, 66_016),
            AlarmLimits {
                vt_low_ml: Some(200),
                ..AlarmLimits::default()
            },
            1500,
        );
        // 2000 に 1 回だけ吸う(PS の吸気は 400 ms)。その後は吸わない
        let mut marks = Vec::new();
        let mut plan = None;
        for tick in 0..60_000_u64 {
            let phase = m.phase();
            let pull = tick == 2000 || matches!(tick, 40_000 | 43_000 | 46_000 | 50_000);
            let feed = match phase {
                Phase::Exp if pull => pulling(480),
                // 呼気の始めの 300 ms に 60 L/min で吐く(300 mL)
                Phase::Exp if tick < m.insp_end_tick + 300 => flowing(800, -60_000),
                Phase::Exp => sensed(500),
                Phase::Insp => {
                    let elapsed = tick - m.breath_start_tick;
                    flowing(1300, if elapsed < 399 { 30_000 } else { 1000 })
                }
            };
            let boundary = m.observe(tick, &feed);
            match boundary.backup {
                Some(true) => {
                    marks.push(Mark::BackupOn(tick + 1));
                    plan = Some(m.plan);
                }
                Some(false) => marks.push(Mark::BackupOff(tick + 1)),
                None => {}
            }
            if let Some(started) = boundary.started {
                marks.push(Mark::Start(tick + 1, started.kind, started.trigger));
            }
        }
        assert_eq!(
            plan,
            Some(BreathPlan {
                control: InspControl::Pressure {
                    above_peep_ccm: 1500,
                    ti_ms: 1200,
                    rise_ms: 100
                },
                period_ms: 5000
            })
        );
        assert_eq!(
            marks,
            vec![
                Mark::Start(2031, BreathKind::Spontaneous, Trigger::Flow),
                // 2031 + 20 秒
                Mark::BackupOn(22_031),
                Mark::Start(22_031, BreathKind::Backup, Trigger::Time),
                Mark::Start(27_031, BreathKind::Backup, Trigger::Time),
                Mark::Start(32_031, BreathKind::Backup, Trigger::Time),
                Mark::Start(37_031, BreathKind::Backup, Trigger::Time),
                // 患者のトリガー 3 回(バックアップ換気のまま、圧規定の吸気)
                Mark::Start(40_031, BreathKind::Backup, Trigger::Flow),
                Mark::Start(43_031, BreathKind::Backup, Trigger::Flow),
                Mark::Start(46_031, BreathKind::Backup, Trigger::Flow),
                // 3 回目の呼気の量が下限(200 mL)に届いた刻みに戻る: 吸気 1.2 秒の後、200 ms で 200 mL
                Mark::BackupOff(46_031 + 1200 + 200),
                // 戻った後のトリガーは PS の自発呼吸
                Mark::Start(50_031, BreathKind::Spontaneous, Trigger::Flow),
            ]
        );
        assert!(!m.in_backup());
        assert_eq!(m.alarms(), vec![]);
    }

    /// 呼気の量が下限に届かないトリガーは数えない(戻らない)。バックアップの無いモードに変えると、やめる
    #[test]
    fn backup_stays_without_enough_volume() {
        let mut m = Machine::new(
            Settings::nominal(Mode::Psv, 66_016),
            AlarmLimits {
                vt_low_ml: Some(400),
                ..AlarmLimits::default()
            },
            1500,
        );
        let mut backup_off = None;
        for tick in 0..50_000_u64 {
            let pull = tick >= 22_000 && tick % 3000 == 0;
            let feed = match m.phase() {
                Phase::Exp if pull => pulling(480),
                // 300 mL しか吐かない(下限 400 mL)
                Phase::Exp if tick < m.insp_end_tick + 300 => flowing(800, -60_000),
                Phase::Exp => sensed(500),
                Phase::Insp => flowing(1300, 30_000),
            };
            if tick == 45_000 {
                assert!(m.in_backup());
                assert_eq!(m.alarms(), vec![AlarmKind::Apnea, AlarmKind::VtLow]);
                let change = SettingsChange {
                    mode: Some(Mode::Pcv),
                    ..Default::default()
                };
                assert!(m.set_settings(&change).is_ok());
            }
            if m.observe(tick, &feed).backup == Some(false) {
                backup_off = Some(tick + 1);
            }
        }
        assert_eq!(backup_off, Some(45_001));
    }

    /// 量規定の吸気の中ほど(吸気時間の 50 % の時点)で、圧が PEEP + 2 cmH2O を下回ると、流量の不足の印
    #[test]
    fn flow_starvation_flag_at_mid_inspiration() {
        let flagged = |py_at_mid: i32, mode: Mode| {
            let mut m = machine(mode);
            let mut flags = Vec::new();
            for tick in 0..1000 {
                let py = if tick == 499 { py_at_mid } else { 600 };
                if m.observe(tick, &sensed(py)).flow_starved {
                    flags.push(tick + 1);
                }
            }
            flags
        };
        // 見るのは 500 刻み目だけ(ほかの刻みで下回っていても、印は付かない)
        assert_eq!(flagged(699, Mode::Vcv), vec![500]);
        assert_eq!(flagged(700, Mode::Vcv), Vec::<u64>::new());
        // 圧規定では見ない
        assert_eq!(flagged(600, Mode::Pcv), Vec::<u64>::new());
    }

    /// 症例に書かなかった 1 回換気量の下限は、最後の呼吸の呼気の量の 0.6 倍(10 mL の刻み)
    #[test]
    fn default_vt_low_limit_from_the_last_breath() {
        let mut m = machine(Mode::Vcv);
        // 呼吸がまだ無ければ、設定の 1 回換気量(460 mL)から
        let mut early = m.clone();
        early.resolve_default_limits();
        assert_eq!(early.limits().vt_low_ml, Some(280));
        for tick in 0..5000 {
            let feed = match m.phase() {
                Phase::Insp => flowing(1500, 30_000),
                // 0.82 秒に 30 L/min で吐く(410 mL)
                Phase::Exp if tick < 1820 => flowing(600, -30_000),
                Phase::Exp => sensed(500),
            };
            m.observe(tick, &feed);
        }
        m.resolve_default_limits();
        // 410 × 0.6 = 246 → 250
        assert_eq!(m.limits().vt_low_ml, Some(250));
        // 症例に書いた値は変えない
        let mut fixed = Machine::new(
            Settings::nominal(Mode::Vcv, 66_016),
            AlarmLimits {
                vt_low_ml: Some(100),
                ..AlarmLimits::default()
            },
            1500,
        );
        fixed.resolve_default_limits();
        assert_eq!(fixed.limits().vt_low_ml, Some(100));
    }
}
