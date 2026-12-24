//! 人工呼吸器(弁・制御・測定・相の状態機械)。
//!
//! 機械が見るのは、整数の測定値(`Sensed`)と整数の時刻だけ。相の切り替え・トリガー・測定・打ち切りは、すべて整数で決める。
//! 浮動小数を使うのは、弁への指令(流量・圧)を作るところだけ。
//!
//! 1 刻みの中で、`control`(弁への指令。前の刻みの測定値から)→ 力学 → `observe`(測定の積み上げと呼吸の区切り)の順に呼ばれる。
//! `observe` が決めた相は、次の刻みから効く。
//!
//! モードは VCV・PCV(時間か患者のトリガーで始まる)・PSV/CPAP・SIMV(量規定・圧規定。+PS)・APRV と、無呼吸のバックアップ換気。
//! APRV は、高圧相を「時間で終わる圧の吸気」(PCV と同じ制御。呼気弁は目標 + 1 で逃がすので、高圧相で吐ける)、
//! 低圧相を呼気相(呼気弁が低圧を PEEP として保ち、吸気弁は基礎流と PEEP を保つ分を流す)として動かす。
//! 相の切り替えは時間だけ(トリガー・切り替えの同期・PS は無い)。高圧・低圧・時間は、高圧相の始まりに写し取る。
//! NPPV は、呼気弁の無い 1 本の回路(呼気弁は閉じたまま)。送気(吸気弁)は逆流でき(−60〜200 L/min)、吸気も呼気も
//! 同じ圧の制御で IPAP・EPAP を保つ。トリガー・吸気の終了・換気量は、リークを見積もった患者の流量で決める(`nppv`)。
//! 機械は Y ピースの流量を直接は知らないので、`observe` の始めに測定値の Y ピースの流量を、見積もった患者の流量に置き換える。
//! モードを足すときは、`settings::Mode`・`BreathPlan::latch`(呼吸の種類 → 吸気の中の制御)・
//! `Machine::next_breath`(吸気の始まり方)・`Machine::inspiration_end`(吸気の終わり方)に足す。
//!
//! 患者のトリガーは、判定から 30 ms 後に吸気を始める(弁が開き始めるまでの遅れ)。その間は呼気相のまま。
//!
//! 操作者の測定(吸気ホールド・呼気ホールド・P0.1)は `maneuver`、アラームの一覧は `alarm` にある。
//! 測定のために両方の弁を閉じている間は、相を変えない(吸気ホールドは吸気相・呼気ホールドと P0.1 は呼気相のまま)。

pub mod alarm;
pub mod backup;
pub mod maneuver;
pub mod measure;
pub mod nppv;
pub mod pressure;
pub mod settings;
pub mod simv;
pub mod spec;
pub mod trigger;
pub mod valve;
pub mod volume;

use serde::Serialize;

use crate::circuit::tube::Tube;
use crate::hash::Fnv;
use crate::plant::Sensed;
use crate::units::{ccm_to_cmh2o, div_round, mlpm_to_lps};
use alarm::{AlarmChanges, AlarmKind, Alarms, SILENCE_MS};
use backup::{BACKUP_PERIOD_MS, BACKUP_PINSP_CCM, BACKUP_TI_MS, Backup};
use maneuver::{
    ExpHoldResult, HOLD_MAX_MS, InspHoldResult, Maneuver, ManeuverKind, ManeuverResult, Measured,
    P01_BELOW_PEEP_CCM, P01_FLOW_MLPM, P01_TIMEOUT_MS, P01_WINDOW_MS, Swing,
};
use measure::{BreathMeasure, Monitor, PLATEAU_PAUSE_MS, Trend};
use nppv::{BLOWER_MIN_MLPM, LONG_EXP_MS, LeakEstimator, NPPV_TRIGGER_MLPM, REESTIMATE_MS};
use pressure::Gains;
use settings::{
    AlarmLimits, AlarmLimitsChange, FlowShape, Mode, NppvType, Settings, SettingsChange,
    TriggerType,
};
use simv::{AFTER_SUPPORT_MS, Schedule, Slot};
use trigger::{LOCKOUT_MS, PeepChange, VALVE_DELAY_MS};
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
    /// 周期(ms)。VCV・PCV・APRV・バックアップ換気で、この呼吸の吸気の始まりから、次の時間での吸気の始まりまで
    pub period_ms: u32,
    /// 呼気相に保つ圧(0.01 cmH2O。絶対の圧)。APRV の低圧は、高圧相の始まりに写し取る。
    /// ほかのモードは無い(PEEP は、確定した刻みから効く)
    pub base_ccm: Option<i32>,
    /// APRV の呼吸(トリガーが無く、非同調を数えない)
    pub aprv: bool,
    /// NPPV の呼吸(呼気弁が無く、送気が両方の相で圧を保つ。PS の吸気の圧での終了 ③ は無い)
    pub nppv: bool,
    /// PS の吸気(患者が終える吸気)の最大吸気時間(ms)。ふつうは 3.0 秒、NPPV は設定
    pub support_max_ms: u32,
}

/// 電源とガスの供給の状態(engine が出来事から毎刻み渡す。2026-12-16)
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct Supply {
    /// 酸素の供給圧が下がっている(配管の外れ)
    pub o2_low: bool,
    /// 電源断で、内部のバッテリーで動いている
    pub on_battery: bool,
    /// バッテリーの残りが少ない
    pub battery_low: bool,
    /// バッテリーが切れて止まっている(送気しない・呼気弁は大気へ開く)
    pub off: bool,
}

/// ATC: 補正に使う流量をならす時定数(ms)と、上乗せの圧の上限(cmH2O)【推定】
const ATC_FLOW_TAU_MS: f64 = 40.0;
const ATC_MAX_CMH2O: f64 = 10.0;

/// PRVC: 入って最初の呼吸(試しの呼吸)の吸気圧(0.01 cmH2O。PEEP からの高さ)
pub const PRVC_TEST_CCM: i32 = 1000;
/// PRVC: 調整圧の下限(PEEP からの高さ)と、上限の余白(気道内圧の上限からこれだけ下)
const PRVC_FLOOR_CCM: i32 = 500;
const PRVC_CEILING_MARGIN_CCM: i32 = 500;
/// PRVC: 1 呼吸で動かす圧の最大(0.01 cmH2O)
const PRVC_STEP_CCM: i32 = 300;

/// PRVC の次の調整圧(0.01 cmH2O。PEEP からの高さ)と、上限に張り付いて目標に届かないか。
/// 吸気の 1 回換気量と目標の差を、その呼吸のコンプライアンス(換気量 ÷ 圧)で圧に直し、1 呼吸 ±3 cmH2O まで動かす
/// (Servo の PRVC・PB980 の VC+ に共通する作法)
pub fn prvc_next_ccm(above_ccm: i32, vti_ml: i32, target_ml: u32, ceiling_ccm: i32) -> (i32, bool) {
    let target = i64::from(target_ml);
    let step = if vti_ml <= 0 {
        PRVC_STEP_CCM
    } else {
        let wanted = (target - i64::from(vti_ml)) * i64::from(above_ccm.max(1)) / i64::from(vti_ml);
        i32::try_from(wanted.clamp(-i64::from(PRVC_STEP_CCM), i64::from(PRVC_STEP_CCM)))
            .unwrap_or(0)
    };
    let ceiling = ceiling_ccm.max(PRVC_FLOOR_CCM);
    let next = (above_ccm + step).clamp(PRVC_FLOOR_CCM, ceiling);
    let limited = next >= ceiling && i64::from(vti_ml) * 10 < target * 9;
    (next, limited)
}

impl BreathPlan {
    /// 呼吸の種類とモードから、吸気の中の制御を決める。`regulated_ccm` は PRVC の調整圧(PEEP からの高さ)
    pub fn latch(settings: &Settings, kind: BreathKind, regulated_ccm: i32) -> Self {
        let nppv = settings.mode == Mode::Nppv;
        let support = if nppv {
            // NPPV の患者のトリガーの呼吸: EPAP から IPAP へ(CPAP は高さ 0)
            let above_ccm = match settings.nppv_type {
                NppvType::Cpap => 0,
                NppvType::S | NppvType::St => settings.ipap_ccm - settings.epap_ccm,
            };
            InspControl::Support {
                above_peep_ccm: above_ccm,
                rise_ms: settings.nppv_rise_ms,
            }
        } else {
            InspControl::Support {
                above_peep_ccm: settings.ps_ccm,
                rise_ms: settings.rise_ms,
            }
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
                // PRVC: 調整圧に保ち、吸気時間で終わる(PCV と同じ吸気)
                Mode::Prvc => InspControl::Pressure {
                    above_peep_ccm: regulated_ccm,
                    ti_ms: settings.ti_ms,
                    rise_ms: settings.rise_ms,
                },
                // PSV に強制換気は無い(判定から吸気の始まりまでの 30 ms の間にモードを変えたときだけ、ここに来る)
                Mode::Psv => support,
                // APRV の高圧相: 低圧からの高さに保ち、高圧の時間で終わる
                Mode::Aprv => InspControl::Pressure {
                    above_peep_ccm: settings.aprv_high_ccm - settings.aprv_low_ccm,
                    ti_ms: settings.aprv_high_ms,
                    rise_ms: settings.rise_ms,
                },
                // NPPV の S/T の機械の呼吸: IPAP に保ち、吸気時間で終わる(CPAP・S には来ない)
                Mode::Nppv => match settings.nppv_type {
                    NppvType::Cpap => support,
                    NppvType::S | NppvType::St => InspControl::Pressure {
                        above_peep_ccm: settings.ipap_ccm - settings.epap_ccm,
                        ti_ms: settings.nppv_ti_ms,
                        rise_ms: settings.nppv_rise_ms,
                    },
                },
            },
        };
        let aprv = settings.mode == Mode::Aprv && kind != BreathKind::Backup;
        let period_ms = if kind == BreathKind::Backup {
            BACKUP_PERIOD_MS
        } else if aprv {
            settings.aprv_high_ms + settings.aprv_low_ms
        } else if nppv {
            settings.nppv_period_ms()
        } else {
            settings.period_ms()
        };
        let base_ccm = if aprv {
            Some(settings.aprv_low_ccm)
        } else if nppv {
            Some(settings.epap_ccm)
        } else {
            None
        };
        BreathPlan {
            control,
            period_ms,
            base_ccm,
            aprv,
            nppv,
            support_max_ms: if nppv {
                settings.nppv_max_ti_ms
            } else {
                SUPPORT_MAX_INSP_MS
            },
        }
    }
}

/// 機械の相。APRV の高圧相は吸気相、低圧相は呼気相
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
    /// (非同調の「流量の不足」に数えるかは、その刻みに吸気努力があるかで、数える側が決める)
    pub flow_starved: bool,
    /// バックアップ換気に入った(`true`)・元に戻った(`false`)。無呼吸のアラームも同じ時に始まり、終わる
    pub backup: Option<bool>,
    /// 鳴り始めた(`Some(true)`)・止んだ(`Some(false)`)アラーム(種類ごと。`AlarmKind::index` の順)
    pub alarms: AlarmChanges,
    /// 操作者の測定(ホールド・P0.1)が終わった
    pub maneuver: Option<ManeuverResult>,
    /// 終わった呼吸が APRV の呼吸だった(低圧相の終わりの流量の指標に入れる)
    pub ended_aprv: bool,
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
    /// 時間で始まる次の吸気(周期・バックアップ換気・無呼吸時間)を数える起点。ふつうは吸気が始まった刻み。
    /// 吸気ホールドをしたら、ホールドの長さだけ後ろへずらす(ホールドの後にも、呼気の時間を取る)
    cycle_start_tick: u64,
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
    alarms: Alarms,
    /// 消音が終わる刻み(消音していなければ無い)
    silence_until_tick: Option<u64>,
    monitor: Monitor,
    /// PEEP を変えた直後の区間
    peep_change: PeepChange,
    /// 操作者の測定(ホールド・P0.1)
    maneuver: Maneuver,
    /// 量規定の吸気: 流量の相の終わりの Y ピースの流量(mL/min)。吸気抵抗に使う
    flow_end_mlpm: Option<i32>,
    /// 操作者がホールドで測った値(最後の値)
    measured: Measured,
    /// 呼気ホールドで測った総 PEEP(0.01 cmH2O)。静的コンプライアンスと駆動圧の分母に使う。
    /// 圧が安定しなかった値は使わない。設定を変えたら捨てる(測り直すまでは、設定の PEEP を使う)
    total_peep_ref_ccm: Option<i32>,
    /// 機械が知っている回路のコンプライアンス(µL/cmH2O。使用前の点検で測った値にあたる)
    cc_ulpc: u32,
    /// 機械が知っている、呼気の枝と呼気弁の抵抗(0.01 cmH2O/(L/s)。同じく点検で測った値にあたる)
    rexv_cres: u32,
    gains: Gains,
    /// 回路がマスク(NPPV の 1 本の回路)か。マスクの回路は NPPV だけ、ほかの回路は NPPV にできない
    mask: bool,
    /// NPPV のリークの見積もり
    leak: LeakEstimator,
    /// PRVC の調整圧(0.01 cmH2O。PEEP からの高さ)。PRVC に入った直後は無い(試しの呼吸から)
    regulated_ccm: Option<i32>,
    /// ATC が補正する気管チューブ(抵抗の式は力学の側と同じ。狭くなっていない内腔)
    atc_tube: Option<Tube>,
    /// 電源とガスの供給の状態
    supply: Supply,
    /// ATC の補正に使う、ならした患者へ向かう流量(L/s。時定数 `ATC_FLOW_TAU_MS`)。
    /// 測った流量をそのまま使うと、上乗せの圧 → 流量 → 上乗せの循環で発振するため(実機も流量をならして使う)
    atc_q_lps: f64,
}

impl Machine {
    /// VCV・PCV・SIMV・APRV は、刻み 0 に最初の強制換気(APRV は高圧相)が始まる。PSV/CPAP は呼気相から始まり、患者のトリガーを待つ
    pub fn new(settings: Settings, limits: AlarmLimits, cc_ulpc: u32, rexv_cres: u32) -> Self {
        // APRV は、刻み 0 に高圧相が始まる(PCV と同じ)。NPPV は、どの型も呼気相(EPAP)から始まる
        let mask = settings_is_nppv(&settings);
        let (phase, kind) = if matches!(settings.mode, Mode::Psv | Mode::Nppv) {
            (Phase::Exp, BreathKind::Spontaneous)
        } else {
            (Phase::Insp, BreathKind::Mandatory)
        };
        Machine {
            plan: BreathPlan::latch(&settings, kind, PRVC_TEST_CCM),
            simv: Schedule::starting_at(settings.period_ms().into()),
            settings,
            limits,
            phase,
            breath_start_tick: 0,
            cycle_start_tick: 0,
            insp_end_tick: 0,
            kind,
            trigger: Trigger::Time,
            cycled_by: CycledBy::Time,
            pending: None,
            compress_ccm: 0,
            peak_flow_mlpm: 0,
            over_ticks: 0,
            backup: Backup::default(),
            alarms: Alarms::default(),
            silence_until_tick: None,
            monitor: Monitor::default(),
            peep_change: PeepChange::None,
            maneuver: Maneuver::None,
            flow_end_mlpm: None,
            measured: Measured::default(),
            total_peep_ref_ccm: None,
            cc_ulpc,
            rexv_cres,
            gains: pressure::GAINS,
            mask,
            leak: LeakEstimator::default(),
            regulated_ccm: None,
            atc_tube: None,
            atc_q_lps: 0.0,
            supply: Supply::default(),
        }
    }

    /// 電源とガスの供給の状態を受け取る(毎刻み。アラームは `observe` で合わせる)
    pub fn set_supply(&mut self, supply: Supply) {
        self.supply = supply;
    }

    /// 電源とガスの供給の状態
    pub fn supply(&self) -> Supply {
        self.supply
    }

    /// ATC が補正する気管チューブ(内径 mm。症例のチューブ。テスト肺・マスクは無い)。機械を作った後に一度だけ渡す
    pub fn set_atc_tube(&mut self, id_mm: Option<f64>) {
        self.atc_tube = id_mm.map(|id| Tube::new(id, id, 0.0));
    }

    /// PRVC の調整圧(0.01 cmH2O。PEEP からの高さ)。PRVC でなければ・まだ試しの呼吸なら無い
    pub fn regulated_ccm(&self) -> Option<i32> {
        if self.settings.mode.regulated() {
            self.regulated_ccm
        } else {
            None
        }
    }

    /// NPPV の見積もった患者の流量(mL/min。表示の流量の波形)。NPPV でなければ無い
    pub fn nppv_patient_mlpm(&self) -> Option<i32> {
        self.mask.then(|| self.leak.patient_mlpm())
    }

    /// NPPV の意図しないリークの係数の見積もり(µL/s/√cmH2O)。NPPV でなければ無い
    pub fn nppv_ku_ulps(&self) -> Option<u32> {
        self.mask.then(|| self.leak.ku_ulps())
    }

    fn reject_on_mask(&self) -> Result<(), String> {
        if self.mask {
            return Err("NPPV では、ホールドと P0.1 は使えません".to_string());
        }
        Ok(())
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

    /// 呼気相に保つ圧(0.01 cmH2O。絶対の圧)。ふつうは確定した PEEP。APRV は、いまの呼吸が写し取った低圧
    pub fn base_ccm(&self) -> i32 {
        self.plan.base_ccm.unwrap_or(self.settings.peep_ccm)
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

    /// 患者のモニターの値(EtCO2 0.1 mmHg・SpO2 0.1 %)でアラームを見る。鳴り始めた・止んだ種類を返す
    pub fn monitor(&mut self, values: alarm::MonitorValues) -> AlarmChanges {
        let mut changes = AlarmChanges::default();
        self.alarms.monitor(values, &self.limits, &mut changes);
        changes
    }

    /// そのアラームが鳴っているか
    pub fn alarming(&self, kind: AlarmKind) -> bool {
        self.alarms.is_active(kind)
    }

    /// 鳴っているアラーム(優先度の高い順)
    pub fn alarms(&self) -> Vec<AlarmKind> {
        self.alarms.active()
    }

    /// 消音の残りの時間(ms)。消音していなければ無い
    pub fn silence_left_ms(&self, tick: u64) -> Option<u64> {
        self.silence_until_tick
            .and_then(|until_tick| until_tick.checked_sub(tick))
            .filter(|left_ms| *left_ms > 0)
    }

    /// アラームを消音する(120 秒。鳴っているかどうかは変えない)。消音の途中なら、そこから 120 秒に延ばす
    pub fn silence(&mut self, tick: u64) {
        self.silence_until_tick = Some(tick + SILENCE_MS);
    }

    /// 進んでいる操作者の測定(待っている間も含む)
    pub fn maneuver(&self) -> Option<ManeuverKind> {
        self.maneuver.kind()
    }

    /// 操作者がホールドで測った値(最後の値)
    pub fn measured(&self) -> Measured {
        self.measured
    }

    /// 非同調を数えない刻みか(PEEP を上げた直後・測定のために両方の弁を閉じている間・APRV)。
    /// APRV の自発呼吸は、機械の呼吸に合わせるものではない(トリガーも同期も無い)ので数えない
    pub fn sync_suppressed(&self) -> bool {
        self.peep_change.suppresses_sync() || self.maneuver.occluding() || self.plan.aprv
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

    /// 設定をまとめて確定する(刻み `tick` から)。範囲・刻み・設定どうしの制約のどれかに当たれば、何も変えずに理由を返す。
    /// PEEP・酸素濃度・トリガー・終了基準・無呼吸時間はこの刻みから、ほかは次の吸気の始まりから効く
    pub fn set_settings(&mut self, change: &SettingsChange, tick: u64) -> Result<(), String> {
        let next = self.settings.with(change);
        next.check()?;
        if settings_is_nppv(&next) != self.mask {
            return Err(if self.mask {
                "マスクの回路(NPPV)から、ほかのモードには変えられません".to_string()
            } else {
                "NPPV は、マスクの症例だけで使えます".to_string()
            });
        }
        if next.mode.regulated() && !self.settings.mode.regulated() {
            // PRVC に入った: 試しの呼吸から調整し直す
            self.regulated_ccm = None;
        }
        if next.mode.is_simv() && !self.settings.mode.is_simv() {
            // SIMV に入った: 最初の強制換気の予定は、いまの呼吸の吸気の始まりから 1 周期後
            self.simv = Schedule::starting_at(self.cycle_start_tick + u64::from(next.period_ms()));
        }
        self.peep_change
            .changed(tick, self.settings.peep_ccm, next.peep_ccm);
        // 前の設定で測った総 PEEP は、もう当てにならない
        self.total_peep_ref_ccm = None;
        self.settings = next;
        Ok(())
    }

    /// アラームの上下限をまとめて確定する。範囲・刻みに当たれば、何も変えずに理由を返す。
    /// 設定との関係は見ない(気道内圧の上限を PEEP より下げても受け付け、吸気は上限で打ち切られてアラームが鳴る)。
    /// 鳴っているアラームを、新しい上下限で見直した結果を返す
    pub fn set_alarm_limits(&mut self, change: &AlarmLimitsChange) -> Result<AlarmChanges, String> {
        let next = self.limits.with(change);
        next.check()?;
        self.limits = next;
        let mut changes = AlarmChanges::default();
        self.alarms.limits_changed(&self.limits, &mut changes);
        Ok(changes)
    }

    /// 吸気ホールドのボタンを押した(`pressed`)・離した。押している間、次の吸気の終わりで両方の弁を閉じる
    pub fn insp_hold(&mut self, pressed: bool) -> Result<(), String> {
        self.reject_on_mask()?;
        match (&mut self.maneuver, pressed) {
            (Maneuver::None, true) => self.maneuver = Maneuver::InspHoldArmed,
            (_, true) => return Err("ほかの測定の途中です".to_string()),
            // 待っている間に離した: 取り消す
            (Maneuver::InspHoldArmed, false) => self.maneuver = Maneuver::None,
            (Maneuver::InspHold { released, .. }, false) => *released = true,
            // もう終わっている(12 秒で自動で終わった後に離した)
            (_, false) => {}
        }
        Ok(())
    }

    /// 呼気ホールドのボタンを押した(`pressed`)・離した。押している間、次の吸気が始まるはずの刻みで両方の弁を閉じる
    pub fn exp_hold(&mut self, pressed: bool) -> Result<(), String> {
        self.reject_on_mask()?;
        match (&mut self.maneuver, pressed) {
            (Maneuver::None, true) => self.maneuver = Maneuver::ExpHoldArmed,
            (_, true) => return Err("ほかの測定の途中です".to_string()),
            (Maneuver::ExpHoldArmed, false) => self.maneuver = Maneuver::None,
            (Maneuver::ExpHold { released, .. }, false) => *released = true,
            (_, false) => {}
        }
        Ok(())
    }

    /// P0.1 を測り始める(刻み `tick`)
    pub fn measure_p01(&mut self, tick: u64) -> Result<(), String> {
        self.reject_on_mask()?;
        if self.maneuver != Maneuver::None {
            return Err("ほかの測定の途中です".to_string());
        }
        self.maneuver = Maneuver::P01Waiting { since_tick: tick };
        Ok(())
    }

    /// 症例に書かなかったアラームの上下限を、既定に決める(準備の時間の終わりに呼ぶ)。
    /// 「症例の始めの値」は、最後の呼吸のピーク圧と呼気の量(呼吸が無ければ、設定の 1 回換気量)と、そのときの分時換気量
    /// (呼吸が無ければ、分時換気量の上下限は決めない = 鳴らない)。
    /// 気道内圧の上限・下限は、安全対策マニュアルの目安(ピーク圧 + 10・ピーク圧の約 70 %)
    pub fn resolve_default_limits(&mut self, tick: u64) {
        use settings::{
            ETCO2_HIGH_DEFAULT_DMMHG, ETCO2_LOW_DEFAULT_DMMHG, MV_HIGH_DEFAULT_PCT, MV_HIGH_MLPM,
            MV_LOW_DEFAULT_PCT, MV_LOW_MLPM, PAW_HIGH_ABOVE_PEAK_CCM, PAW_HIGH_ABOVE_PEEP_CCM,
            PAW_HIGH_CCM, PAW_HIGH_PROVISIONAL_CCM, PAW_LOW_ABOVE_PEEP_CCM, PAW_LOW_CCM,
            PAW_LOW_DEFAULT_MIN_CCM, PAW_LOW_DEFAULT_PCT, RATE_HIGH_DEFAULT_BPM,
            SPO2_LOW_DEFAULT_PERMIL, VT_HIGH_DEFAULT_PCT, VT_HIGH_ML, VT_LOW_DEFAULT_PCT,
            VT_LOW_ML,
        };
        // 始めの値の `pct` % を、`step` の刻みに丸めて、範囲に収める
        let scaled = |start: i64, pct: i64, range: settings::Range| {
            let value = div_round(start * pct, 100 * range.step) * range.step;
            u32::try_from(value.clamp(range.min, range.max)).ok()
        };
        let start_vt_ml = match self.monitor.last() {
            Some(last) if last.vte_ml > 0 => i64::from(last.vte_ml),
            _ => i64::from(self.settings.vt_ml),
        };
        let start_mv_mlpm = self
            .monitor
            .trend(tick, false)
            .map(|trend| i64::from(trend.minute_volume_mlpm));
        let start_peak_ccm = self.monitor.last().map(|last| i64::from(last.peak_ccm));
        let base_ccm = i64::from(self.base_ccm());
        let limits = &mut self.limits;
        if limits.paw_high_ccm.is_none() {
            // ピーク圧 + 10 cmH2O を 1 cmH2O の刻みに丸める。PEEP + 5 より上(症例に書く上限と同じ目安)と範囲に収める。
            // 呼吸が無ければ、準備の時間に使った 40 cmH2O のまま
            let step = PAW_HIGH_CCM.step;
            let chosen_ccm = start_peak_ccm.map_or(i64::from(PAW_HIGH_PROVISIONAL_CCM), |peak| {
                div_round(peak + PAW_HIGH_ABOVE_PEAK_CCM, step) * step
            });
            let floor_ccm = base_ccm + i64::from(PAW_HIGH_ABOVE_PEEP_CCM) + step;
            limits.paw_high_ccm = i32::try_from(
                chosen_ccm
                    .max(floor_ccm)
                    .clamp(PAW_HIGH_CCM.min, PAW_HIGH_CCM.max),
            )
            .ok();
        }
        if limits.paw_low_ccm.is_none() {
            // ピーク圧の 70 % を 1 cmH2O の刻みに丸め、下は 1 cmH2O。ピーク圧より必ず低いので、鳴りっぱなしにならない。
            // PEEP より下になっても上げない(CPAP・低い PS で、ピーク圧と同じ高さになって鳴りっぱなしになるため。
            // 回路が外れればピーク圧は 0 近くまで下がるので鳴る)。呼吸が無ければ PEEP + 3
            let step = PAW_LOW_CCM.step;
            let chosen_ccm = start_peak_ccm
                .map_or(base_ccm + i64::from(PAW_LOW_ABOVE_PEEP_CCM), |peak| {
                    div_round(peak * PAW_LOW_DEFAULT_PCT, 100 * step) * step
                });
            limits.paw_low_ccm =
                i32::try_from(chosen_ccm.clamp(PAW_LOW_DEFAULT_MIN_CCM, PAW_LOW_CCM.max)).ok();
        }
        if let Some(start_mv_mlpm) = start_mv_mlpm {
            if limits.mv_high_mlpm.is_none() {
                limits.mv_high_mlpm = scaled(start_mv_mlpm, MV_HIGH_DEFAULT_PCT, MV_HIGH_MLPM);
            }
            if limits.mv_low_mlpm.is_none() {
                limits.mv_low_mlpm = scaled(start_mv_mlpm, MV_LOW_DEFAULT_PCT, MV_LOW_MLPM);
            }
        }
        if limits.vt_high_ml.is_none() {
            limits.vt_high_ml = scaled(start_vt_ml, VT_HIGH_DEFAULT_PCT, VT_HIGH_ML);
        }
        if limits.vt_low_ml.is_none() {
            limits.vt_low_ml = scaled(start_vt_ml, VT_LOW_DEFAULT_PCT, VT_LOW_ML);
        }
        limits.rate_high_bpm.get_or_insert(RATE_HIGH_DEFAULT_BPM);
        limits
            .etco2_high_dmmhg
            .get_or_insert(ETCO2_HIGH_DEFAULT_DMMHG);
        limits
            .etco2_low_dmmhg
            .get_or_insert(ETCO2_LOW_DEFAULT_DMMHG);
        limits
            .spo2_low_permil
            .get_or_insert(SPO2_LOW_DEFAULT_PERMIL);
        limits
            .hr_high_bpm
            .get_or_insert(settings::HR_HIGH_DEFAULT_BPM);
        limits
            .hr_low_bpm
            .get_or_insert(settings::HR_LOW_DEFAULT_BPM);
        limits
            .abp_high_mmhg
            .get_or_insert(settings::ABP_HIGH_DEFAULT_MMHG);
        limits
            .abp_low_mmhg
            .get_or_insert(settings::ABP_LOW_DEFAULT_MMHG);
    }

    /// 弁への指令を作る。`sensed` は前の刻みの測定値、`pc_integral_cmh2o` は圧の制御の積分(連続量の状態)
    pub fn control(&self, tick: u64, sensed: &Sensed, pc_integral_cmh2o: &mut f64) -> ValveCommand {
        if self.supply.off {
            // バッテリーが切れて止まっている: 送気しない。呼気弁は大気へ開く(安全弁。患者は大気で呼吸する)
            return ValveCommand {
                insp_lps: 0.0,
                exp_valve: ExpValve::Hold {
                    threshold_cmh2o: 0.0,
                },
            };
        }
        // PEEP は、確定した刻みから効く(写し取った値ではなく、いまの設定を使う)。APRV は、写し取った低圧
        let peep_ccm = self.base_ccm();
        if self.maneuver.occluding() {
            // ホールド・P0.1: 両方の弁を閉じる
            return ValveCommand {
                insp_lps: 0.0,
                exp_valve: ExpValve::Closed,
            };
        }
        if self.plan.nppv {
            return self.nppv_control(tick, sensed, pc_integral_cmh2o);
        }
        if self.phase == Phase::Exp {
            // 患者のトリガーを判定してから吸気が始まるまでの 30 ms も、ここ(呼気相の指令のまま)。
            // APRV の低圧相は、流量トリガーと同じ形(基礎流 + PEEP を保つ分。自発呼吸の吸気を補う)
            let trigger_type = if self.plan.aprv {
                TriggerType::Flow
            } else {
                self.settings.trigger_type
            };
            return ValveCommand {
                insp_lps: trigger::exp_phase_insp_command_lps(
                    trigger_type,
                    tick.saturating_sub(self.insp_end_tick),
                    peep_ccm,
                    sensed.py_ccm,
                    self.peep_change.filling(),
                ),
                // 基礎流が呼気弁を通る分の圧を引いておく(呼気の終わりの圧が、設定の PEEP になる)
                exp_valve: ExpValve::Hold {
                    threshold_cmh2o: trigger::exp_valve_threshold_cmh2o(
                        trigger_type,
                        peep_ccm,
                        self.rexv_cres,
                    ),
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
                    0.0,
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
                    self.atc_cmh2o(sensed),
                );
                ValveCommand {
                    insp_lps,
                    // 患者が終える吸気は、呼気弁を閉じる(圧が上がったら、圧での終了 ③ で呼気に移る)
                    exp_valve: ExpValve::Closed,
                }
            }
        }
    }

    /// NPPV の送気の指令。吸気は IPAP へ(立ち上がりで直線に)、呼気は EPAP に保つ。どちらも同じ圧の制御で、送気は
    /// 逆流できる。呼気弁は無い(閉じたまま)。相の始まりで、積分をその時の送気の流量に合わせる(指令が段にならない)
    fn nppv_control(
        &self,
        tick: u64,
        sensed: &Sensed,
        pc_integral_cmh2o: &mut f64,
    ) -> ValveCommand {
        let (above_ccm, rise_ms, elapsed_ms) = match (self.phase, self.plan.control) {
            (
                Phase::Insp,
                InspControl::Pressure {
                    above_peep_ccm,
                    rise_ms,
                    ..
                },
            )
            | (
                Phase::Insp,
                InspControl::Support {
                    above_peep_ccm,
                    rise_ms,
                },
            ) => (
                above_peep_ccm,
                rise_ms,
                u32::try_from(tick - self.breath_start_tick).unwrap_or(u32::MAX),
            ),
            // 呼気相(判定から吸気が始まるまでの 30 ms も)。量規定は NPPV に無い
            _ => (
                0,
                1,
                u32::try_from(tick.saturating_sub(self.insp_end_tick)).unwrap_or(u32::MAX),
            ),
        };
        if elapsed_ms == 0 {
            *pc_integral_cmh2o =
                pressure::initial_integral_cmh2o(self.gains, mlpm_to_lps(sensed.q_in_mlpm));
        }
        let target_cmh2o = pressure::target_cmh2o(self.base_ccm(), above_ccm, rise_ms, elapsed_ms);
        let insp_lps = pressure::command_lps(
            self.gains,
            pc_integral_cmh2o,
            target_cmh2o,
            ccm_to_cmh2o(sensed.py_ccm),
            mlpm_to_lps(BLOWER_MIN_MLPM),
            max_flow_lps(),
        );
        ValveCommand {
            insp_lps,
            exp_valve: ExpValve::Closed,
        }
    }

    /// ATC の上乗せの圧(cmH2O): 気管チューブの圧の低下(前の刻みの患者へ向かう流量で計算)× 割合。
    /// 吸気だけ補正する(呼気の補正は無い)。ATC が切・チューブが無いときは 0
    fn atc_cmh2o(&self, sensed: &Sensed) -> f64 {
        let Some(tube) = self.atc_tube else {
            return 0.0;
        };
        // PSV だけ(画面の項目も PSV だけ。離脱の自発呼吸トライアルで使う)
        if self.settings.atc_pct == 0 || self.settings.mode != Mode::Psv {
            return 0.0;
        }
        let dp_cmh2o = tube.dp_cmh2o(self.atc_q_lps) * f64::from(self.settings.atc_pct) / 100.0;
        let _ = sensed;
        dp_cmh2o.min(ATC_MAX_CMH2O)
    }

    /// 圧の制御の指令(L/s)と、その刻みの目標の圧(cmH2O)。`extra_cmh2o` は目標に足す圧(ATC。立ち上がりに乗せない)
    fn pressure_command(
        &self,
        above_peep_ccm: i32,
        rise_ms: u32,
        elapsed_ms: u32,
        sensed: &Sensed,
        pc_integral_cmh2o: &mut f64,
        extra_cmh2o: f64,
    ) -> (f64, f64) {
        if elapsed_ms == 0 {
            *pc_integral_cmh2o =
                pressure::initial_integral_cmh2o(self.gains, mlpm_to_lps(sensed.q_in_mlpm));
        }
        let target_cmh2o =
            pressure::target_cmh2o(self.base_ccm(), above_peep_ccm, rise_ms, elapsed_ms)
                + extra_cmh2o;
        let insp_lps = pressure::command_lps(
            self.gains,
            pc_integral_cmh2o,
            target_cmh2o,
            ccm_to_cmh2o(sensed.py_ccm),
            0.0,
            max_flow_lps(),
        );
        (insp_lps, target_cmh2o)
    }

    /// この刻みの測定値を積み上げ、呼吸の区切りを決める(次の刻みから効く)。判定は整数だけ
    pub fn observe(&mut self, tick: u64, sensed: &Sensed) -> Boundary {
        let next_tick = tick + 1;
        // ATC の補正に使う流量をならす(PS の吸気の間だけ。ほかは 0 に戻す)
        let atc_on = self.atc_tube.is_some()
            && self.settings.atc_pct > 0
            && self.settings.mode == Mode::Psv
            && self.phase == Phase::Insp
            && matches!(self.plan.control, InspControl::Support { .. });
        self.atc_q_lps = if atc_on {
            let q_lps = mlpm_to_lps(sensed.q_y_mlpm).max(0.0);
            self.atc_q_lps + (q_lps - self.atc_q_lps) / ATC_FLOW_TAU_MS
        } else {
            0.0
        };
        let mut boundary = Boundary::default();
        // 電源とガスの供給のアラーム。止まっている間は、呼吸の区切りも測定もしない
        self.alarms.supply(
            self.supply.o2_low,
            self.supply.on_battery,
            self.supply.battery_low,
            &mut boundary.alarms,
        );
        if self.supply.off {
            return boundary;
        }
        // NPPV: 機械は Y ピースの流量を知らない。送気の流量と圧から見積もった患者の流量に置き換える
        let replaced;
        let sensed = if self.mask {
            let (patient_mlpm, port_mlpm) =
                self.leak
                    .patient_flow(self.settings.mask_type, sensed.q_in_mlpm, sensed.py_ccm);
            self.monitor.accumulate_port(port_mlpm);
            replaced = Sensed {
                q_y_mlpm: patient_mlpm,
                ..*sensed
            };
            &replaced
        } else {
            sensed
        };
        if self.settings.mode.is_simv() {
            self.simv.roll(next_tick, self.settings.period_ms());
        }
        if self.backup.active && !self.settings.apnea_backup() {
            // バックアップ換気の無いモードに変えたら、バックアップ換気をやめる
            self.backup.leave();
            self.note_backup(false, &mut boundary);
        }
        let expiring = self.phase == Phase::Exp;
        self.peep_change
            .observe(next_tick, &self.settings, sensed, expiring);
        if self
            .silence_until_tick
            .is_some_and(|until_tick| next_tick >= until_tick)
        {
            self.silence_until_tick = None;
        }
        // P0.1: 10 秒待っても、弁を閉じる所まで行かなかった(吸気が続いている・呼気の流量が下がらない)
        if let Maneuver::P01Waiting { since_tick } = self.maneuver
            && next_tick >= since_tick + P01_TIMEOUT_MS
        {
            self.finish_maneuver(ManeuverResult::P01(None), &mut boundary);
        }
        match self.phase {
            Phase::Insp => self.observe_insp(next_tick, sensed, &mut boundary),
            Phase::Exp => self.observe_exp(next_tick, sensed, &mut boundary),
        }
        boundary
    }

    /// 吸気相の刻み
    fn observe_insp(&mut self, next_tick: u64, sensed: &Sensed, boundary: &mut Boundary) {
        self.monitor.accumulate(true, sensed);
        if let Maneuver::InspHold {
            start_tick,
            mut swing,
            cycled_by,
            released,
        } = self.maneuver
        {
            // 吸気ホールドの途中: ボタンを離す・12 秒・気道内圧の上限のどれかで終わる
            let held_ms = next_tick - start_tick;
            swing.observe(held_ms, sensed.py_ccm);
            let cut = sensed.py_ccm >= self.limits.paw_high_or_provisional_ccm();
            if !(released || cut || held_ms >= HOLD_MAX_MS) {
                self.maneuver = Maneuver::InspHold {
                    start_tick,
                    swing,
                    cycled_by,
                    released,
                };
                return;
            }
            let result = self.insp_hold_result(sensed.py_ccm, swing, held_ms);
            self.monitor.set_plateau(sensed.py_ccm);
            self.finish_maneuver(ManeuverResult::InspHold(result), boundary);
            // ホールドの長さだけ、時間で始まる次の吸気を後ろへずらす(ホールドの後にも、呼気の時間を取る)
            self.cycle_start_tick += held_ms;
            if self.settings.mode.is_simv() {
                self.simv.delay(held_ms);
            }
            let cycled_by = if cut {
                CycledBy::PressureLimit
            } else {
                cycled_by
            };
            self.end_inspiration(next_tick, cycled_by, boundary);
            return;
        }
        let elapsed_ms = next_tick - self.breath_start_tick;
        if let InspControl::Volume { ti_ms, .. } = self.plan.control {
            if elapsed_ms == u64::from(ti_ms / 2)
                && sensed.py_ccm < self.settings.peep_ccm + STARVATION_BELOW_CCM
            {
                boundary.flow_starved = true;
            }
            if elapsed_ms == u64::from(ti_ms) {
                // 流量の相の最後の刻みの流量(吸気抵抗に使う)
                self.flow_end_mlpm = Some(sensed.q_y_mlpm);
            }
        }
        let Some(cycled_by) = self.inspiration_end(elapsed_ms, sensed) else {
            return;
        };
        if let InspControl::Volume { pause_ms, .. } = self.plan.control {
            // 吸気の終わり(ポーズがあればポーズの終わり)の圧を、次の呼吸の上乗せのために覚える
            self.compress_ccm = sensed.py_ccm - self.settings.peep_ccm;
            if pause_ms >= PLATEAU_PAUSE_MS && cycled_by == CycledBy::Time {
                self.monitor.set_plateau(sensed.py_ccm);
            }
        }
        if self.maneuver == Maneuver::InspHoldArmed && cycled_by != CycledBy::PressureLimit {
            // 吸気ホールド: 呼気に移らず、両方の弁を閉じる
            self.maneuver = Maneuver::InspHold {
                start_tick: next_tick,
                swing: Swing::default(),
                cycled_by,
                released: false,
            };
            return;
        }
        self.end_inspiration(next_tick, cycled_by, boundary);
    }

    /// 吸気を終えて、呼気に移る
    fn end_inspiration(&mut self, next_tick: u64, cycled_by: CycledBy, boundary: &mut Boundary) {
        self.leak.expiration_started();
        self.cycled_by = cycled_by;
        self.phase = Phase::Exp;
        self.insp_end_tick = next_tick;
        boundary.insp_ended = true;
        self.alarms
            .insp_ended(cycled_by == CycledBy::PressureLimit, &mut boundary.alarms);
    }

    /// 吸気ホールドの結果。`pplat_ccm` はホールドの終わりの圧
    fn insp_hold_result(&self, pplat_ccm: i32, swing: Swing, held_ms: u64) -> InspHoldResult {
        let peep_ref_ccm = self.total_peep_ref_ccm.unwrap_or(self.base_ccm());
        let driving_ccm = pplat_ccm - peep_ref_ccm;
        // mL × 1000 ÷ (0.01 cmH2O ÷ 100) = µL/cmH2O。合計は mL/min × ms なので、さらに 60,000 で割る
        let inspired_mlpm_ms = self.monitor.insp_sum_mlpm_ms();
        let cstat_ulpc = (driving_ccm > 0 && inspired_mlpm_ms > 0)
            .then(|| div_round(inspired_mlpm_ms * 5, 3 * i64::from(driving_ccm)))
            .and_then(|value| u32::try_from(value).ok());
        // 吸気抵抗は、流量が一定の吸気(矩形の量規定)でだけ出す。0.01 cmH2O ÷ (mL/min ÷ 60,000) = 0.01 cmH2O/(L/s)
        let square = matches!(
            self.plan.control,
            InspControl::Volume {
                shape: FlowShape::Square,
                ..
            }
        );
        let resistive_ccm = i64::from(self.monitor.peak_ccm()) - i64::from(pplat_ccm);
        let rinsp_cres = match self.flow_end_mlpm {
            Some(flow_mlpm) if square && flow_mlpm > 0 && resistive_ccm >= 0 => {
                u32::try_from(div_round(resistive_ccm * 60_000, i64::from(flow_mlpm))).ok()
            }
            _ => None,
        };
        InspHoldResult {
            pplat_ccm,
            cstat_ulpc,
            rinsp_cres,
            driving_ccm,
            unstable: swing.unstable(),
            swing_ccm: swing.swing_ccm(),
            delivered_ml: i32::try_from(div_round(
                self.monitor.insp_net_sum_mlpm_ms().max(0),
                60_000,
            ))
            .unwrap_or(i32::MAX),
            hold_ms: u32::try_from(held_ms).unwrap_or(u32::MAX),
        }
    }

    /// 測定を締める
    fn finish_maneuver(&mut self, result: ManeuverResult, boundary: &mut Boundary) {
        self.maneuver = Maneuver::None;
        self.measured.record(&result);
        boundary.maneuver = Some(result);
    }

    /// バックアップ換気に入った・戻った。無呼吸のアラームも、同じ時に始まり、終わる
    fn note_backup(&mut self, entered: bool, boundary: &mut Boundary) {
        boundary.backup = Some(entered);
        self.alarms.backup(entered, &mut boundary.alarms);
    }

    /// 呼気相の刻み
    fn observe_exp(&mut self, next_tick: u64, sensed: &Sensed, boundary: &mut Boundary) {
        self.monitor.accumulate(false, sensed);
        if self.mask {
            self.leak
                .observe_expiration(sensed.q_in_mlpm, sensed.py_ccm);
            // 長い呼気: 3 秒を越えたら、1 秒ごとに見積もり直す
            let exp_ms = next_tick - self.insp_end_tick;
            if exp_ms >= LONG_EXP_MS && (exp_ms - LONG_EXP_MS).is_multiple_of(REESTIMATE_MS) {
                self.leak.estimate(self.settings.mask_type);
            }
        }
        // NPPV の CPAP: 無呼吸はアラームだけ(バックアップ換気は無い)
        if self.settings.apnea_alarm_only()
            && next_tick >= self.cycle_start_tick + u64::from(self.settings.apnea_ms)
            && !self.alarms.is_active(AlarmKind::Apnea)
        {
            self.alarms.backup(true, &mut boundary.alarms);
        }
        let vt_low_ml = self.limits.vt_low_ml.unwrap_or(0);
        if self
            .backup
            .observe_expiration(self.monitor.exhaled_mlpm_ms(), vt_low_ml)
        {
            self.note_backup(false, boundary);
        }
        match self.maneuver {
            Maneuver::ExpHold {
                start_tick,
                mut swing,
                deferred,
                released,
            } => {
                // 呼気ホールドの途中: ボタンを離すか、12 秒で終わる。その間、吸気は始めない
                let held_ms = next_tick - start_tick;
                swing.observe(held_ms, sensed.py_ccm);
                if !(released || held_ms >= HOLD_MAX_MS) {
                    self.maneuver = Maneuver::ExpHold {
                        start_tick,
                        swing,
                        deferred,
                        released,
                    };
                    return;
                }
                let unstable = swing.unstable();
                let result = ExpHoldResult {
                    total_peep_ccm: sensed.py_ccm,
                    intrinsic_peep_ccm: sensed.py_ccm - self.base_ccm(),
                    unstable,
                    swing_ccm: swing.swing_ccm(),
                    hold_ms: u32::try_from(held_ms).unwrap_or(u32::MAX),
                };
                if !unstable {
                    self.total_peep_ref_ccm = Some(sensed.py_ccm);
                }
                self.finish_maneuver(ManeuverResult::ExpHold(result), boundary);
                // 待たせていた吸気を始める。時間で始まる吸気は、いま始めると決めたことにする
                let decided_tick = if deferred.trigger.by_patient() {
                    deferred.decided_tick
                } else {
                    next_tick
                };
                let started = Started {
                    decided_tick,
                    ..deferred
                };
                self.start_breath(next_tick, started, boundary);
                return;
            }
            Maneuver::P01Occluded { start_tick, drop } => {
                // P0.1: 両方の弁を閉じている。その間、吸気は始めない
                match drop {
                    Some((drop_tick, drop_ccm)) => {
                        if next_tick >= drop_tick + P01_WINDOW_MS {
                            let p01_ccm = (drop_ccm - sensed.py_ccm).max(0);
                            self.finish_maneuver(ManeuverResult::P01(Some(p01_ccm)), boundary);
                        }
                    }
                    None => {
                        if sensed.py_ccm <= self.base_ccm() - P01_BELOW_PEEP_CCM {
                            self.maneuver = Maneuver::P01Occluded {
                                start_tick,
                                drop: Some((next_tick, sensed.py_ccm)),
                            };
                        } else if next_tick >= start_tick + P01_TIMEOUT_MS {
                            self.finish_maneuver(ManeuverResult::P01(None), boundary);
                        }
                    }
                }
                return;
            }
            _ => {}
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
        match start {
            Some(started) if self.maneuver == Maneuver::ExpHoldArmed => {
                // 呼気ホールド: 吸気を始めずに、両方の弁を閉じる
                self.pending = None;
                self.maneuver = Maneuver::ExpHold {
                    start_tick: next_tick,
                    swing: Swing::default(),
                    deferred: started,
                    released: false,
                };
            }
            Some(started) => self.start_breath(next_tick, started, boundary),
            None => {
                // P0.1: 呼気の流量が 2 L/min を下回ったら、両方の弁を閉じる。
                // 吸気の終わりから 150 ms(呼気の流量が立ち上がる前)と、トリガーの判定の後は閉じない
                let waiting = matches!(self.maneuver, Maneuver::P01Waiting { .. });
                if waiting
                    && self.pending.is_none()
                    && next_tick >= self.insp_end_tick + LOCKOUT_MS
                    && sensed.q_y_mlpm > -P01_FLOW_MLPM
                {
                    self.maneuver = Maneuver::P01Occluded {
                        start_tick: next_tick,
                        drop: None,
                    };
                }
            }
        }
    }

    /// PRVC: 終わった強制換気・補助換気の吸気の 1 回換気量から、次の調整圧を決める(アラームも見直す)
    fn regulate(&mut self, measure: &BreathMeasure, boundary: &mut Boundary) {
        if !self.settings.mode.regulated() {
            if self.alarms.is_active(AlarmKind::RegulationLimited) {
                self.alarms.regulation(false, &mut boundary.alarms);
            }
            return;
        }
        let InspControl::Pressure { above_peep_ccm, .. } = self.plan.control else {
            return;
        };
        if !matches!(self.kind, BreathKind::Mandatory | BreathKind::Assisted) {
            return;
        }
        let ceiling = self.limits.paw_high_or_provisional_ccm()
            - PRVC_CEILING_MARGIN_CCM
            - self.settings.peep_ccm;
        let (next, limited) =
            prvc_next_ccm(above_peep_ccm, measure.vti_ml, self.settings.vt_ml, ceiling);
        self.regulated_ccm = Some(next);
        self.alarms.regulation(limited, &mut boundary.alarms);
    }

    /// 前の呼吸を締めて、次の吸気を始める
    fn start_breath(&mut self, next_tick: u64, started: Started, boundary: &mut Boundary) {
        if self.mask {
            // NPPV: この呼気の終わりの流量と圧から、意図しないリークを見積もり直す
            self.leak.estimate(self.settings.mask_type);
            if self.alarms.is_active(AlarmKind::Apnea) && !self.backup.active {
                // CPAP の無呼吸のアラームは、次の吸気で止む
                self.alarms.backup(false, &mut boundary.alarms);
            }
        }
        if self.monitor.has_inspiration() {
            let measure = self
                .monitor
                .finish_breath(next_tick, self.kind.spontaneous());
            boundary.ended_aprv = self.plan.aprv;
            let trend = self.monitor.trend(next_tick, false);
            self.alarms
                .breath_ended(&measure, trend, &self.limits, &mut boundary.alarms);
            self.regulate(&measure, boundary);
            boundary.ended = Some((self.cycled_by, measure));
        } else {
            // PSV の開始の直後(まだ吸気が無い)は、呼吸として数えない(記録にも入れない)
            self.monitor.discard();
        }
        let Started { kind, trigger, .. } = started;
        if kind == BreathKind::Backup && self.backup.breath_started(trigger.by_patient()) {
            self.note_backup(true, boundary);
        }
        let mandatory = matches!(kind, BreathKind::Mandatory | BreathKind::Assisted);
        if mandatory && self.settings.mode.is_simv() {
            self.simv
                .mandatory_started(next_tick, self.settings.period_ms());
        }
        // 次の吸気の始まり: ここで設定を写し取る
        self.plan = BreathPlan::latch(
            &self.settings,
            kind,
            self.regulated_ccm.unwrap_or(PRVC_TEST_CCM),
        );
        self.phase = Phase::Insp;
        self.breath_start_tick = next_tick;
        self.cycle_start_tick = next_tick;
        self.kind = kind;
        self.trigger = trigger;
        self.pending = None;
        self.peak_flow_mlpm = 0;
        self.over_ticks = 0;
        self.flow_end_mlpm = None;
        boundary.started = Some(started);
    }

    /// 吸気を終えるか。どのモードでも、気道内圧が上限に達したら、その場で打ち切る
    fn inspiration_end(&mut self, elapsed_ms: u64, sensed: &Sensed) -> Option<CycledBy> {
        if sensed.py_ccm >= self.limits.paw_high_or_provisional_ccm() {
            return Some(CycledBy::PressureLimit);
        }
        let InspControl::Support { above_peep_ccm, .. } = self.plan.control else {
            return (elapsed_ms >= u64::from(self.plan.control.insp_ms()))
                .then_some(CycledBy::Time);
        };
        // PS の吸気: ②(最大吸気時間。NPPV は設定)・③(圧。NPPV には無い)・①(流量)の早いもの
        if elapsed_ms >= u64::from(self.plan.support_max_ms) {
            return Some(CycledBy::MaxTime);
        }
        // ③ 圧が目標 + 2 cmH2O を 30 ms 続けて越える(最初の 0.2 秒は除く)。呼気の努力で圧が上がったとき。
        // 目標には ATC の上乗せも入れる(上乗せした圧を「上がりすぎ」と取らない)
        let atc_ccm = (self.atc_cmh2o(sensed) * 100.0).round() as i32;
        let over_ccm = self.base_ccm() + above_peep_ccm + atc_ccm + SUPPORT_OVER_CCM;
        if !self.plan.nppv && elapsed_ms > SUPPORT_OVER_SKIP_MS && sensed.py_ccm > over_ccm {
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
        if next_tick < self.insp_end_tick + LOCKOUT_MS || self.peep_change.blocks_trigger() {
            return None;
        }
        if self.mask {
            // NPPV: 見積もった患者の流量(測定値の Y ピースの流量を置き換えたもの)が 3 L/min 以上
            return (sensed.q_y_mlpm >= NPPV_TRIGGER_MLPM).then_some(Trigger::Flow);
        }
        trigger::detect(&self.settings, sensed)
    }

    /// 呼気相で、次の吸気を始めるか。始まり方は、確定した設定のモードで決まる(モードは次の吸気の始まりから効く)。
    /// VCV・PCV の周期は、いまの呼吸が写し取った値(回数は次の吸気の始まりから効く)
    fn next_breath(&self, next_tick: u64, sensed: &Sensed) -> Option<(BreathKind, Trigger)> {
        let patient = self.patient_trigger(next_tick, sensed);
        if self.backup.active {
            // バックアップ換気: 回数 12 の圧規定。患者のトリガーでも始まる
            let due_tick = self.cycle_start_tick + u64::from(BACKUP_PERIOD_MS);
            if next_tick >= due_tick {
                return Some((BreathKind::Backup, Trigger::Time));
            }
            return patient.map(|trigger| (BreathKind::Backup, trigger));
        }
        let next = match self.settings.mode {
            Mode::Vcv | Mode::Pcv | Mode::Prvc => {
                let due_tick = self.cycle_start_tick + u64::from(self.plan.period_ms);
                if next_tick >= due_tick {
                    Some((BreathKind::Mandatory, Trigger::Time))
                } else {
                    patient.map(|trigger| (BreathKind::Assisted, trigger))
                }
            }
            Mode::Psv => patient.map(|trigger| (BreathKind::Spontaneous, trigger)),
            Mode::SimvVc | Mode::SimvPc => self.simv_next(next_tick, patient),
            // APRV: 低圧の時間が過ぎたら高圧相へ(患者のトリガーは無い)。周期は、いまの呼吸が写し取った値
            Mode::Aprv => {
                let due_tick = self.cycle_start_tick + u64::from(self.plan.period_ms);
                (next_tick >= due_tick).then_some((BreathKind::Mandatory, Trigger::Time))
            }
            // NPPV: 患者のトリガーの呼吸は自発呼吸(PS と同じ終わり方)。S/T は、間隔が過ぎたら機械の呼吸
            Mode::Nppv => {
                let due_tick = self.cycle_start_tick + u64::from(self.settings.nppv_period_ms());
                if self.settings.nppv_type == NppvType::St && next_tick >= due_tick {
                    Some((BreathKind::Mandatory, Trigger::Time))
                } else {
                    patient.map(|trigger| (BreathKind::Spontaneous, trigger))
                }
            }
        };
        if next.is_some() {
            return next;
        }
        // 無呼吸: 吸気の始まり(強制・自発とも)から無呼吸時間が過ぎても、次の吸気が無い
        let apnea_tick = self.cycle_start_tick + u64::from(self.settings.apnea_ms);
        (self.settings.apnea_backup() && next_tick >= apnea_tick)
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
        h.write_opt(self.plan.base_ccm.map(|v| i64::from(v) as u64));
        h.write_bool(self.plan.aprv);
        h.write_bool(self.plan.nppv);
        h.write_u64(self.plan.support_max_ms.into());
        h.write_bool(self.phase == Phase::Insp);
        h.write_u64(self.breath_start_tick);
        h.write_u64(self.cycle_start_tick);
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
        // 電源とガスの供給の状態は、ふつうでないときだけ(足す前の状態のハッシュを変えないため)
        if self.supply != Supply::default() {
            h.write_bool(self.supply.o2_low);
            h.write_bool(self.supply.on_battery);
            h.write_bool(self.supply.battery_low);
            h.write_bool(self.supply.off);
        }
        // PRVC の調整圧は、あるときだけ(足す前の状態のハッシュを変えないため)
        if let Some(regulated) = self.regulated_ccm {
            h.write_u64(i64::from(regulated) as u64);
        }
        self.simv.hash_into(h);
        self.backup.hash_into(h);
        self.alarms.hash_into(h);
        h.write_opt(self.silence_until_tick);
        self.monitor.hash_into(h);
        self.peep_change.hash_into(h);
        self.maneuver.hash_into(h);
        h.write_opt(self.flow_end_mlpm.map(|v| i64::from(v) as u64));
        self.measured.hash_into(h);
        h.write_opt(self.total_peep_ref_ccm.map(|v| i64::from(v) as u64));
        h.write_bool(self.mask);
        self.leak.hash_into(h);
    }
}

/// 設定が NPPV か(マスクの回路で動かす)
fn settings_is_nppv(settings: &Settings) -> bool {
    settings.mode == Mode::Nppv
}

#[cfg(test)]
mod tests {
    use super::*;

    fn machine(mode: Mode) -> Machine {
        Machine::new(
            Settings::nominal(mode, 66_016),
            AlarmLimits::default(),
            1500,
            200,
        )
    }

    fn machine_with(mode: Mode, change: SettingsChange) -> Machine {
        let settings = Settings::nominal(mode, 66_016).with(&change);
        assert_eq!(settings.check(), Ok(()));
        Machine::new(settings, AlarmLimits::default(), 1500, 200)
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
        assert!(m.set_settings(&change, 0).is_ok());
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
        assert!(m.set_settings(&change, 0).is_ok());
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
        assert!(m.set_settings(&change, 0).is_ok());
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
        assert!(m.set_settings(&change, 0).is_ok());
        // 呼気の始め(150 ms まで)は基礎流を流さない。圧は PEEP より上なので、PEEP を保つ分も 0
        let command = m.control(1000, &sensed(2000), &mut integral);
        assert_eq!(command.insp_lps, 0.0);
        // 呼気弁が保つ圧は、PEEP から、基礎流 4 L/min が呼気弁(抵抗 2.0)を通る分の 0.13 cmH2O を引いた値
        let ExpValve::Hold { threshold_cmh2o } = command.exp_valve else {
            panic!("呼気弁が閉じている");
        };
        assert!((threshold_cmh2o - (8.0 - 4.0 / 60.0 * 2.0)).abs() < 1e-12);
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
        assert!(m.set_settings(&change, 0).is_err());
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
        assert!(m.set_settings(&change, 0).is_ok());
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
        assert!(m.set_settings(&change, 0).is_ok());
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
            200,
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
                period_ms: 5000,
                base_ccm: None,
                aprv: false,
                nppv: false,
                support_max_ms: SUPPORT_MAX_INSP_MS,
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
            200,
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
                assert!(m.set_settings(&change, 0).is_ok());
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

    /// 症例に書かなかったアラームの上下限の既定。1 回換気量は、最後の呼吸の呼気の量の 1.6 倍・0.6 倍(10 mL の刻み)、
    /// 分時換気量は、そのときの値の 1.4 倍・0.7 倍(0.1 L/min の刻み)、気道内圧の上限はピーク圧 + 10・下限はピーク圧の 70 %
    /// (1 cmH2O の刻み)。呼吸が無ければ、気道内圧の上限は 40・下限は PEEP + 3
    #[test]
    fn default_limits_from_the_start_values() {
        let mut m = machine(Mode::Vcv);
        // 呼吸がまだ無ければ、設定の 1 回換気量(460 mL)から。分時換気量の上下限は決めない
        let mut early = m.clone();
        early.resolve_default_limits(0);
        assert_eq!(
            early.limits(),
            &AlarmLimits {
                paw_high_ccm: Some(4000),
                paw_low_ccm: Some(800),
                mv_high_mlpm: None,
                mv_low_mlpm: None,
                // 460 × 1.6 = 736 → 740、460 × 0.6 = 276 → 280
                vt_high_ml: Some(740),
                vt_low_ml: Some(280),
                rate_high_bpm: Some(35),
                etco2_high_dmmhg: Some(550),
                etco2_low_dmmhg: Some(280),
                spo2_low_permil: Some(900),
                hr_high_bpm: Some(120),
                hr_low_bpm: Some(50),
                abp_high_mmhg: Some(160),
                abp_low_mmhg: Some(90),
            }
        );
        for tick in 0..5000 {
            let feed = match m.phase() {
                Phase::Insp => flowing(1500, 30_000),
                // 0.82 秒に 30 L/min で吐く(410 mL)
                Phase::Exp if tick < 1820 => flowing(600, -30_000),
                Phase::Exp => sensed(500),
            };
            m.observe(tick, &feed);
        }
        m.resolve_default_limits(5000);
        // ピーク圧 15: 上限 15 + 10 = 25、下限 15 × 0.7 = 10.5 → 11
        assert_eq!(m.limits().paw_high_ccm, Some(2500));
        assert_eq!(m.limits().paw_low_ccm, Some(1100));
        // 410 × 0.6 = 246 → 250、410 × 1.6 = 656 → 660
        assert_eq!(m.limits().vt_low_ml, Some(250));
        assert_eq!(m.limits().vt_high_ml, Some(660));
        // 分時換気量は 410 mL × 12 回 = 4920 mL/min。× 1.4 = 6888 → 6900、× 0.7 = 3444 → 3400
        assert_eq!(m.limits().mv_high_mlpm, Some(6900));
        assert_eq!(m.limits().mv_low_mlpm, Some(3400));
        // 症例に書いた値は変えない
        let mut fixed = Machine::new(
            Settings::nominal(Mode::Vcv, 66_016),
            AlarmLimits {
                vt_low_ml: Some(100),
                ..AlarmLimits::default()
            },
            1500,
            200,
        );
        fixed.resolve_default_limits(0);
        assert_eq!(fixed.limits().vt_low_ml, Some(100));
        assert_eq!(fixed.limits().vt_high_ml, Some(740));
    }
}
