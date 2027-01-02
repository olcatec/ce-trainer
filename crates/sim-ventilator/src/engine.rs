//! シミュレーションの本体。患者(肺・回路)と人工呼吸器を 1 刻み(1 ms)ずつ進め、出来事と指標を記録する。
//!
//! 1 刻みの中の順番(`Sim::advance_one`)。後の手順は、この順番の決まった場所に足す。
//!
//! 1. 機器の外の操作の進み(終わった操作の結果・吸引で回路を外す・つなぐ)→ 予定の刻みに来た途中の出来事 →
//!    出来事と操作から整数の `Modifiers`・`PatientMods` を作り、変わったときだけ `Plant`・`Patient` の係数を作り直す
//! 2. 患者の吸気努力 `Pmus`: 駆動 → 努力を始めるか(整数の刻みと、整数に丸めた駆動で決める)→ 呼気の努力の項 → `Pmus`。
//!    機械の相は、前の刻みまでに決まったもの(この刻みに効いている相)を見る。続けて、非同調の数えのうち刻みで決まるもの
//!    (収縮の終わりの「無効な吸気努力」・判定から 100 ms 後の「オートトリガー」)。
//!    PEEP を上げた直後と、測定(ホールド・P0.1)で弁を閉じている間は、数えない
//! 3. 機械の制御: 弁への指令を作る(**前の刻みの**整数の測定値と、整数の時刻から)。呼気相は、基礎流と PEEP を保つ分
//! 4. 力学: 1 刻みを 4 回(0.25 ms)に分けて解く(吸気弁の遅れ → 気管の圧 → Y ピースの圧 → 区画の量)。
//!    診察の間は、区画ごとの吸気の流量(整数に丸めたもの)を積み上げる
//! 5. 測定値を作る: 浮動小数の状態を整数(`Sensed`)に丸める。有限でなければ、ここでエラーにして止める。
//!    力学の側の整数の状態(呼気の始まりの刻み)も、この測定値で進める。
//!    続けてガス交換(`gas`。肺の流量から CO2・酸素・循環)を 1 刻み進め、駆動が見る PaCO2・SpO2 を写す
//! 6. 測定の積み上げと呼吸の区切り(整数だけで決める。決めた相は次の刻みから効く)。
//!    トリガーの判定・吸気の終わり(PSV の終了基準)・SIMV の窓・無呼吸とバックアップ換気・アラーム・
//!    ホールドと P0.1 もここ。区切りを、出来事・指標・非同調の数え・肺保護の指標に渡す。
//!    患者のモニターのアラーム(EtCO2・SpO2)・レントゲンの写し・検査の結果もここ
//! 7. 10 ms ごとの波形(表示用。ハッシュに入れない)
//!
//! その後に刻みを 1 つ進め、10,000 刻みごとに状態のハッシュを残す。
//!
//! 時計: 機械と力学は、準備の時間を含めた通しの刻み(`clock`)で動く。
//! 外に見せる刻み(`tick`・出来事・リプレイ)は、準備の時間が終わった所(`start_clock`)を 0 とする。
//! 準備の時間は `WARMUP_TICKS`(60 秒)で、呼吸が落ち着いていなければ、落ち着くまで(最長 `WARMUP_MAX_TICKS`)延ばす。

use serde::{Deserialize, Serialize};

use crate::appearance::{self, AppearanceInput, Interface, PatientView};
use crate::asynchrony;
use crate::bedside::{
    Action, AddedSound, Bedside, BedsideMetrics, BedsideProgress, BedsideResult, Exam, Finding,
    ReportRecord, Running, SUCTION_CLOSE_AT_MS, Status, SuctionYield, WHEEZE_REX_CPLS,
    breath_sound, motion, pneumothorax_motion_grade, pneumothorax_sound_grade, side_grades,
    trachea,
};
use crate::chest_view::{self, ChestView, GasShadow};
use crate::error::SimError;
use crate::findings::{Findings, FindingsAnswer, FindingsMetrics};
use crate::gas::window::{SLOW_STEP_MS, SlowInputs, Window};
use crate::gas::{self, Gas, GasInput, GasReading, acid_base};
use crate::hash::Fnv;
use crate::incident::Incidents;
use crate::incident::config::{Change, LOW_CUFF_CCM};
use crate::machine::alarm::{
    ALARM_KINDS, AlarmChanges, AlarmKind, LEGACY_ALARM_KINDS, MonitorValues, Priority,
};
use crate::machine::maneuver::{
    ExpHoldResult, InspHoldResult, ManeuverKind, ManeuverResult, Measured,
};
use crate::machine::measure::{BreathMeasure, Trend};
use crate::machine::pressure::Gains;
use crate::machine::settings::{AlarmLimits, AlarmLimitsChange, Mode, Settings, SettingsChange};
use crate::machine::{BreathKind, CycledBy, Machine, Phase, Trigger};
use crate::modifiers::PatientMods;
use crate::patient::{Patient, drive};
use crate::plant::{Continuous, Plant, Sensed, TickFlows};
use crate::protection::{self, EndedBreath, ProtectionMetrics};
use crate::questions::{
    ActionContext, Asked, Choice, Need, Picked, QuestionMetrics, QuestionView, Questions, Shown,
    ShownGas,
};
use crate::records::{
    BloodGasRecord, Completed, ExamMetrics, RecordSettings, Records, Source, XraySummary,
};
use crate::replay::{Checkpoint, LoggedCommand, ReplayCore};
use crate::rng::Rng;
use crate::scenario::{PatientKind, Scenario, Side, Site};
use crate::units::{ccm_to_cmh2o, lps_to_mlpm, mlpm_to_lps, round_i32};
use crate::visible::VisibleView;
use crate::wave::{SAMPLE_INTERVAL_MS, Wave, WaveSample};

/// コアの版。コアの動きが変わるたびに上げる。
pub const ENGINE_VERSION: &str = env!("CARGO_PKG_VERSION");

/// 準備の時間(刻み)。`Sim::new` の中で、最初の設定のままこれだけ進めてから、刻み 0 にする。
/// 開始の状態(吐ききれずに残った量 = 内因性 PEEP を含む)を、落ち着いた状態にするため。
/// この時点で呼吸が落ち着いていなければ(`warmup_settled`)、落ち着くまで `WARMUP_MAX_TICKS` まで延ばす
pub const WARMUP_TICKS: u64 = 60_000;
/// 準備の時間の上限(刻み)。閉塞性で内因性 PEEP が育つ症例(時定数 約 14 秒)でも、ここまでに落ち着く
pub const WARMUP_MAX_TICKS: u64 = 180_000;

/// この刻みごとに状態のハッシュを残す
const CHECKPOINT_INTERVAL: u64 = 10_000;
/// 指標の「最後」の長さ(ms)
const LAST_WINDOW_MS: u64 = 60_000;
/// 終えたときに、裏で同じ設定のまま先へ進める長さ(刻み)。採点の PaCO2・pH を、呼吸の駆動も落ち着いた値にするため
/// (オーナー決定 2026-12-13)。CO2 の時定数が 12〜13 分なので、15 分進めた後の換気から落ち着いた後の値を出す
pub const PROJECTION_TICKS: u64 = 900_000;
/// 先読みの間に、波形・出来事・記録を捨てる間隔(刻み)
const PROJECTION_CHUNK: u64 = 10_000;
/// 先読みの区間(代表の区間と、採点の値を出す最後の区間)の長さの下限・上限(ms)。区間は機械の呼吸の区切りで終わり、
/// 機械の呼吸の周期を `WINDOW_MIN_CYCLES` 個以上、努力のある症例は努力を `WINDOW_MIN_EFFORTS` 回以上含む
const WINDOW_MIN_MS: u64 = 12_000;
const WINDOW_MAX_MS: u64 = 40_000;
/// 採点の値を出す最後の区間の長さの下限(ms)。努力のゆらぎ・非同調による区間ごとのぶれを小さくするため、
/// 代表の区間より長くする(上限は同じ 40 秒)
const FINAL_WINDOW_MIN_MS: u64 = 30_000;
const WINDOW_MIN_CYCLES: u32 = 2;
const WINDOW_MIN_EFFORTS: u32 = 6;
/// 大きな刻みの後に流し直すときの、つなぎ(集計に入れない機械の呼吸の区切りの数)。駆動が変わった直後の過渡を入れない
const LEAD_IN_MARKS: u32 = 2;
/// 流し直しの閾値: 駆動(と回数に使う駆動)が、区間で確かめた範囲から max(この下限, 区間の値 × この割合)を越えて出たら
const REDRIVE_MIN: f64 = 0.05;
const REDRIVE_RATIO: f64 = 0.10;
/// 駆動を変えて流す区間(換気の駆動への傾きを測る)の、駆動の差: max(この下限, 区間の駆動 × この割合)。
/// 区間ごとの換気のゆらぎ(数 %)より十分大きな差にして、傾きがゆらぎに埋もれないようにする
const PROBE_MIN: f64 = 0.2;
const PROBE_RATIO: f64 = 0.25;
/// 2 つの区間で内挿するのに要る駆動の差(これより近い区間どうしは、傾きを測れない)
const PAIR_MIN: f64 = 0.1;
/// 2 つの区間の外へ外挿してよい幅(区間どうしの駆動の差に対する割合)
const EXTRAPOLATE_RATIO: f64 = 0.5;

/// 準備の時間が落ち着いたかの判定: 直近 `SETTLE_BREATHS` 呼吸の平均と、その前の同じ数の平均の差が、
/// 呼気の終わりの肺の量で `SETTLE_EELV_UL`(2 mL)、総 PEEP で `SETTLE_PEEP_CCM`(0.05 cmH2O)以内。
/// 内因性 PEEP が育つ形(1 呼吸ごとに残りが 0.77 倍)では、4 呼吸の平均どうしの差が d のとき、この先の動きの合計は
/// 約 0.5 d なので、残りは 1 mL・0.03 cmH2O ほど。落ち着いた受け身の症例は差が 0.1 mL 未満で、ここに十分入る
const SETTLE_BREATHS: usize = 4;

/// バッテリーの残量低下のアラームを出す残り(ms)
const BATTERY_LOW_MS: u64 = 120_000;

/// 電源の状態(画面の値。2026-12-16)
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum PowerState {
    /// 交流の電源で動いている
    Ac,
    /// 電源断で、内部のバッテリーで動いている
    Battery,
    /// バッテリーが切れて止まった
    Off,
}

/// 千分率の 1(倍率が症例のまま)
const PERMIL_U32: u32 = 1000;
const SETTLE_EELV_UL: i64 = 2_000;
const SETTLE_PEEP_CCM: i64 = 5;

/// 症例に書いたカフ漏れを直した後のカフ圧(0.01 cmH2O)
const NORMAL_CUFF_CCM: u32 = 2500;

/// 報告が出来事に合うか(種類と、緊張性気胸は側)
fn report_matches(change: &Change, finding: Finding, side: Option<Side>) -> bool {
    match change {
        Change::TensionPneumothorax { side: actual, .. } => {
            finding == Finding::TensionPneumothorax && side == Some(*actual)
        }
        other => other.name() == finding.name(),
    }
}

/// 利用者の操作
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "type", rename_all = "snake_case", deny_unknown_fields)]
pub enum Command {
    /// 設定をまとめて確定する。書いた項目だけが変わる
    SetSettings(SettingsChange),
    /// アラームの上下限をまとめて確定する。書いた項目だけが変わる
    SetAlarmLimits(AlarmLimitsChange),
    /// 吸気ホールドのボタンを押した(`pressed: true`)・離した(`false`)。押している間、次の吸気の終わりで弁を閉じる。
    /// 離すか、12 秒で終わる
    InspHold { pressed: bool },
    /// 呼気ホールドのボタンを押した・離した。押している間、次の吸気が始まるはずの刻みで弁を閉じる
    ExpHold { pressed: bool },
    /// P0.1 を測る
    #[serde(rename = "measure_p01")]
    MeasureP01 {},
    /// アラームを消音する(120 秒)
    SilenceAlarm {},
    /// 気管吸引(40 秒。10 秒から 15 秒間、回路を外す。つないだ所で痰が取れる)
    Suction {},
    /// 診察する(聴診 20 秒・胸の動き 10 秒)
    Examine { exam: Exam },
    /// 呼吸器と回路の箇所を点検する(10〜20 秒)
    Inspect { site: Site },
    /// 箇所を直す(10〜20 秒。水を抜く・接続を直す・カフ圧を直す・チューブを引き戻す・換える)
    Fix { site: Site },
    /// 見分けた原因を報告する(すぐ)。緊張性気胸は側も書く。緊張性気胸・片肺挿管は、正しく報告したところで終わる
    Report {
        finding: Finding,
        #[serde(default)]
        side: Option<Side>,
    },
    /// 100 % 酸素(2 分)を始める(`on: true`)・やめる(`false`)。その間、吸気の酸素濃度は 100 %
    O2Boost { on: bool },
    /// 動脈血を採る(結果は 2 分後に `blood_gas_result`)。採った刻みの値を記録する。結果を待つ間はもう 1 回は採れない
    DrawAbg {},
    /// 胸部レントゲンを撮る(結果は 5 分後に `xray_result`)。操作の後の最初の吸気の終わりの胸部を写す
    Xray {},
    /// 始業点検(テスト肺)だけ: Y ピースをふさぐ・離す
    OccludeY { occluded: bool },
    /// 始業点検(テスト肺)だけ: 回路を外す(`connected: false`)・つなぐ
    SetCircuit { connected: bool },
    /// 基礎の課題の問いを出す。計算の問いは、この刻みの表示の値で正解と選択肢を決める。
    /// 測定が足りなければ、問いは「先に測定が要る」の状態になる(エラーではない。測ってから、もう一度出せる)
    AskQuestion { index: usize },
    /// 出している問いに答える。計算・読み取りは選択肢の id(読み取りの複数の正解は id の配列)、
    /// 操作の問いは `choice` を書かずに「できた」と答える(条件をこの時点で確かめる)。1 回だけ
    AnswerQuestion {
        index: usize,
        #[serde(default)]
        choice: Option<Picked>,
    },
    /// 所見を答える(症例だけ・1 回だけ・終える前)。問 1 は 1 つ、問 2 は 1〜2 個、問 3 はあるものを全部
    AnswerFindings(Findings),
    /// 終える。この後は刻みが進まず、操作も受け付けない
    Finish {},
}

/// コアが出す出来事
#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(tag = "type", rename_all = "snake_case")]
pub enum Event {
    /// 呼吸の始まり(吸気が始まった刻み)。種類(強制・補助・自発・バックアップ)と、きっかけ
    BreathStart {
        tick: u64,
        kind: BreathKind,
        trigger: Trigger,
    },
    /// 呼吸の終わり(次の吸気が始まる刻み)。吸気の終わり方と、1 呼吸の測定値
    BreathEnd {
        tick: u64,
        cycled_by: CycledBy,
        measure: BreathMeasure,
    },
    /// バックアップ換気に入った
    BackupStarted {
        tick: u64,
    },
    /// バックアップ換気から、元のモードに戻った
    BackupEnded {
        tick: u64,
    },
    /// アラームが鳴り始めた。`during_suction` は、気管吸引で回路を外している間(外した時から吸引の終わりまで)に鳴り始めた印
    /// (アラームの指標の回数に入れず、別に数える)
    AlarmStarted {
        tick: u64,
        alarm: AlarmKind,
        during_suction: bool,
    },
    /// アラームが止んだ
    AlarmEnded {
        tick: u64,
        alarm: AlarmKind,
    },
    SettingsChanged {
        tick: u64,
    },
    /// アラームの上下限を確定した
    AlarmLimitsChanged {
        tick: u64,
    },
    /// 吸気ホールドの結果(ホールドが終わった刻み)
    InspHoldResult {
        tick: u64,
        result: InspHoldResult,
    },
    /// 呼気ホールドの結果(ホールドが終わった刻み)
    ExpHoldResult {
        tick: u64,
        result: ExpHoldResult,
    },
    /// P0.1 の結果(0.01 cmH2O。正の値)。測れなければ `p01_ccm` が無い
    P01Result {
        tick: u64,
        p01_ccm: Option<i32>,
    },
    /// 時間のかかる機器の外の操作(吸引・診察・点検・直す)の結果
    BedsideResult {
        tick: u64,
        result: BedsideResult,
    },
    /// 血液ガスの結果が出た(`View::blood_gases` の番号)
    BloodGasResult {
        tick: u64,
        index: usize,
    },
    /// レントゲンの結果が出た(`View::chest_xrays` の番号。中身は `chest_record`)
    XrayResult {
        tick: u64,
        index: usize,
    },
    /// 問いを出した(選択肢。正解は出さない)
    QuestionAsked {
        tick: u64,
        index: usize,
        choices: Vec<Choice>,
    },
    /// 問いを出そうとしたが、先に測定が要る
    QuestionNeedsMeasurement {
        tick: u64,
        index: usize,
        needs: Vec<Need>,
    },
    /// 問いに答えた(正誤は出さない)
    QuestionAnswered {
        tick: u64,
        index: usize,
    },
    /// 所見を答えた(正誤は出さない)
    FindingsAnswered {
        tick: u64,
    },
    Finished {
        tick: u64,
    },
}

/// 出来事の記録(解説用。終えた後だけ)。刻みは外に見せる刻み(始めからの出来事は負)
#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
pub struct IncidentRecord {
    /// 症例の中の名前
    pub id: String,
    /// 出来事の種類(`bronchospasm` など)
    pub kind: String,
    pub started_tick: Option<i64>,
    /// 対応した(直した・吸引した)刻み
    pub resolved_tick: Option<i64>,
    /// 点検で、その箇所の異常を見つけた最初の刻み
    pub found_tick: Option<i64>,
    /// 正しく報告した最初の刻み
    pub reported_tick: Option<i64>,
}

/// 報告と、その正誤(解説用。終えた後だけ)
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
pub struct ReportOutcome {
    pub tick: u64,
    pub finding: Finding,
    pub side: Option<Side>,
    /// 報告の時点で起きていた(か対応済みの)出来事と、種類(と気胸の側)が合う
    pub correct: bool,
}

/// 出来事と報告の解説(終えた後だけ)
#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
pub struct IncidentDebrief {
    pub incidents: Vec<IncidentRecord>,
    pub reports: Vec<ReportOutcome>,
}

/// 解説用の口(`Sim::debrief`。終えた後だけ)
#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
pub struct Debrief {
    #[serde(flatten)]
    pub incidents: IncidentDebrief,
    /// 終えた時点の胸部の状態
    pub chest: ChestView,
}

/// 同調の指標。種類ごとの数は、出来事としては渡さない(プレイ中に答えが見えるため)
#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
pub struct SyncMetrics {
    /// 無効な吸気努力の数
    pub ineffective_efforts: u32,
    /// ダブルトリガーの数
    pub double_triggers: u32,
    /// オートトリガーの数
    pub auto_triggers: u32,
    /// 終了が早い吸気の数
    pub early_cycles: u32,
    /// 終了が遅い吸気の数
    pub late_cycles: u32,
    /// 流量の不足の数
    pub flow_starvations: u32,
    /// 機械の呼吸の数(始まった吸気)
    pub machine_breaths: u32,
    /// 非同調指数(0.1 %。全体)= 非同調の数 ÷ (機械の呼吸の数 + 無効な吸気努力の数)。分母が 0 なら無い
    pub index_permil: Option<u32>,
    /// 非同調指数(0.1 %。最後の 60 秒)
    pub last_index_permil: Option<u32>,
    /// 無呼吸のバックアップ換気に入った回数
    pub backup_entries: u32,
}

/// アラームの指標(種類ごとの回数と、鳴っていた時間 ms)。
/// 消音は、回数にも時間にも効かない(音を止めるだけ)
#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
pub struct AlarmMetrics {
    pub paw_high_count: u32,
    pub paw_high_ms: u64,
    pub paw_low_count: u32,
    pub paw_low_ms: u64,
    pub mv_high_count: u32,
    pub mv_high_ms: u64,
    pub mv_low_count: u32,
    pub mv_low_ms: u64,
    pub apnea_count: u32,
    pub apnea_ms: u64,
    pub vt_high_count: u32,
    pub vt_high_ms: u64,
    pub vt_low_count: u32,
    pub vt_low_ms: u64,
    pub rate_high_count: u32,
    pub rate_high_ms: u64,
    pub spo2_low_count: u32,
    pub spo2_low_ms: u64,
    pub etco2_high_count: u32,
    pub etco2_high_ms: u64,
    pub etco2_low_count: u32,
    pub etco2_low_ms: u64,
    pub hr_high_count: u32,
    pub hr_high_ms: u64,
    pub hr_low_count: u32,
    pub hr_low_ms: u64,
    pub abp_high_count: u32,
    pub abp_high_ms: u64,
    pub abp_low_count: u32,
    pub abp_low_ms: u64,
    /// アラームの上下限を確定した回数と、その刻み
    pub limit_changes: u32,
    pub limit_change_ticks: Vec<u64>,
    /// 消音した回数
    pub silences: u32,
}

/// 操作者がホールドで測った値(肺保護の指標とは別に残す)と、測った刻み(結果が出た刻み)
#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
pub struct MeasuredMetrics {
    /// 最後に測った値
    pub last: Measured,
    /// 吸気ホールドの結果が出た刻み
    pub insp_hold_ticks: Vec<u64>,
    /// 呼気ホールドの結果が出た刻み
    pub exp_hold_ticks: Vec<u64>,
    /// P0.1 の結果が出た刻み(測れなかったものも含む)
    pub p01_ticks: Vec<u64>,
}

/// ガス交換と循環の指標(テスト肺は無い)。値は 10 ms ごとに見る
#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
pub struct GasMetrics {
    /// 終えた(か、いまの)時点の値: pH(0.001)・PaCO2・PaO2(0.1 mmHg)・SpO2(0.1 %)・吸気の酸素濃度(%)・平均血圧(mmHg)
    pub last_ph_milli: i32,
    pub last_paco2_dmmhg: i32,
    pub last_pao2_dmmhg: i32,
    pub last_spo2_permil: i32,
    pub last_fio2_pct: u32,
    pub last_map_mmhg: i32,
    /// 最低の SpO2・pH・平均血圧
    pub min_spo2_permil: i32,
    pub min_ph_milli: i32,
    pub min_map_mmhg: i32,
    /// SpO2 が 88 % 未満・pH が 7.20 未満・平均血圧が 65 mmHg 未満だった時間(ms)
    pub spo2_below_88_ms: u64,
    pub ph_below_720_ms: u64,
    pub map_below_65_ms: u64,
    /// 最後の 60 秒の肺胞換気量(mL/min)と、それで落ち着いた後の PaCO2(0.1 mmHg)・pH(0.001)。換気が無ければ無い
    pub alveolar_ventilation_mlpm: i32,
    pub steady_paco2_dmmhg: Option<i32>,
    pub steady_ph_milli: Option<i32>,
    /// 採点に使う値: 終えたときに裏で同じ設定のまま `PROJECTION_TICKS`(15 分)先まで進め(遅い量だけを
    /// 大きな刻みで進める 2 つの速さ。`project_settled`)、最後の窓(30〜40 秒)の平均から出した PaCO2・pH・SpO2。呼吸の駆動も落ち着くので、`steady_*` より実際の落ち着きに近い。
    /// 終える前・先読みで数値が破綻したときは無い(破綻したときは `settled_failed` が立つ)
    pub settled_paco2_dmmhg: Option<i32>,
    pub settled_ph_milli: Option<i32>,
    pub settled_spo2_permil: Option<i32>,
    /// 終えたときの先読みが、数値の異常(NaN・無限大)などで値を出せなかった。`settled_*` が無いのが、終える前か
    /// 失敗かを見分けるため
    pub settled_failed: bool,
}

/// 採点の材料になる生の指標(点ではない)。準備の時間の分は入れない
#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
pub struct Metrics {
    pub final_settings: Settings,
    /// 設定を確定した回数
    pub settings_changes: u32,
    /// 終わった呼吸の数
    pub breaths: u32,
    /// そのうち、自発呼吸(PS の吸気)の数
    pub spontaneous_breaths: u32,
    /// 気道内圧の上限で吸気を打ち切った呼吸の数
    pub pressure_limit_breaths: u32,
    /// ピーク圧の最高(0.01 cmH2O)。終わった呼吸が無ければ無い
    pub max_peak_ccm: Option<i32>,
    /// 最後の RSBI(/分/L)。自発呼吸のモード(PSV/CPAP)で、バックアップ換気でないときだけ
    pub rsbi: Option<u32>,
    /// APRV: 低圧相の終わりの呼気流量 ÷ 呼気流量のピーク(%。最後の 60 秒に終わった APRV の呼吸の平均)。無ければ無い
    pub aprv_release_end_pct: Option<u32>,
    /// NPPV: 患者リーク(総リーク − 意図的リーク。mL/min。最後の 60 秒に終わった呼吸の平均)。NPPV でなければ無い
    pub nppv_patient_leak_mlpm: Option<i32>,
    pub sync: SyncMetrics,
    pub alarms: AlarmMetrics,
    /// 肺保護の指標(最後の 60 秒と、全体の最悪)
    pub protection: ProtectionMetrics,
    /// 操作者がホールドで測った値
    pub measured: MeasuredMetrics,
    /// 機器の外の操作(行った操作の時刻・回数・吸引で外していた時間・吸引中のアラーム)
    pub bedside: BedsideMetrics,
    /// ガス交換と循環(テスト肺は無い)
    pub gas: Option<GasMetrics>,
    /// 検査(血液ガスを採った・レントゲンを撮った刻み、設定を変えてから血液ガスまでの時間)
    pub exams: ExamMetrics,
    /// 出来事の記録と報告の正誤。終えた後だけ(プレイ中は無い)
    pub incidents: Option<IncidentDebrief>,
    /// 所見の回答と、正解・正誤(正解と正誤は終えた後だけ)。症例だけ(基礎の課題は無い)
    pub findings: Option<FindingsMetrics>,
    /// 基礎の課題の問いごとの、出した・答えた刻み・選んだ選択肢と値(正しい値・正誤は終えた後だけ)
    pub questions: Vec<QuestionMetrics>,
    /// 終えた刻み。終えていなければ無い
    pub finished_tick: Option<u64>,
    /// 検査(血液ガス・レントゲン)と機器の外の操作(点検・直すなど)の結果待ちの合計(ms。重なった待ちは 1 回に数え、
    /// 終えた刻みまで)。制限時間の判定ではこの分を引く(2026-12-16 オーナー決定: 検査の待ちは数えない)
    pub wait_ms: u64,
}

/// 画面に出す状態
#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
pub struct View {
    pub tick: u64,
    pub finished: bool,
    pub phase: Phase,
    /// 確定した設定
    pub settings: Settings,
    pub alarm_limits: AlarmLimits,
    /// 予測体重(g)
    pub pbw_g: u32,
    /// 最後に終わった呼吸の測定値(開始の直後は、準備の時間の最後の呼吸)
    pub last_breath: Option<BreathMeasure>,
    /// 分時換気量と呼吸回数(自発呼吸のモードでは RSBI も)
    pub trend: Option<Trend>,
    /// バックアップ換気に入っている
    pub backup: bool,
    /// 鳴っているアラーム(優先度の高い順)
    pub alarms: Vec<AlarmKind>,
    /// 鳴っているアラームと、その優先度(`alarms` と同じ並び)
    pub alarm_status: Vec<AlarmStatus>,
    /// 消音の残りの時間(ms)。消音していなければ無い
    pub silence_left_ms: Option<u64>,
    /// 進んでいる操作者の測定(ホールド・P0.1。弁を閉じるのを待っている間も含む)
    pub maneuver: Option<ManeuverKind>,
    /// 操作者がホールドで測った値(最後の値。ホールドの「圧が安定しない」の印と揺れの幅も)
    pub measured: Measured,
    /// 設定の吸気流量(L/min)。量規定の矩形の流量(VCV・SIMV の量規定の強制換気)だけ。ほかは無い。
    /// 基礎の課題の気道抵抗の問いの正解が使う値と同じ(`Settings::square_flow_lpm`)
    pub settings_flow_lpm: Option<i64>,
    /// PRVC の調整圧(0.01 cmH2O。PEEP からの高さ)。PRVC でなければ・試しの呼吸の間は無い
    pub regulated_ccm: Option<i32>,
    /// 電源の状態(2026-12-16): ac・battery(電源断・バッテリー駆動)・off(バッテリーが切れて止まった)
    pub power: PowerState,
    /// バッテリーの残り(ms)。バッテリーで動いているときだけ
    pub battery_left_ms: Option<u64>,
    /// 送っている酸素濃度(%。測定値の欄の FiO2。酸素の配管が外れていれば 21・酸素 100 % の間は 100)
    pub fio2_delivered_pct: u32,
    /// この症例で点検できる箇所(`Site::ALL` の並び。`inspect`・`fix` が受け付ける箇所と同じ)
    pub inspect_sites: Vec<Site>,
    /// 3D の見た目に点検の前から描く、目で見える異常(回路の水・外れた接続。`visible.rs`)
    pub visible: VisibleView,
    /// 進んでいる機器の外の操作(結果が出る刻み `done_tick` まで早送りする)
    pub bedside: Option<BedsideProgress>,
    /// 行った診察・点検の結果(時刻の順)
    pub bedside_results: Vec<BedsideResult>,
    /// 100 % 酸素の残り(ms)。していなければ無い
    pub o2_boost_left_ms: Option<u64>,
    /// 始業点検: Y ピースをふさいでいる・回路がつながっている
    pub y_occluded: bool,
    pub circuit_connected: bool,
    /// EtCO2(0.1 mmHg。人工呼吸器のカプノメータ)。テスト肺・まだ呼吸が無ければ無い
    pub etco2_dmmhg: Option<i32>,
    /// 患者のモニター(SpO2・血圧・心拍数)。テスト肺は無い
    pub monitor: Option<MonitorView>,
    /// 患者の様子(画面の人形)。テスト肺は無い
    pub patient: Option<PatientView>,
    /// 血液ガスの記録(時刻の順。症例の前の結果を含む)
    pub blood_gases: Vec<BloodGasRecord>,
    /// レントゲンの記録の一覧(時刻の順。中身は `chest_record(index)`)
    pub chest_xrays: Vec<XraySummary>,
    /// 待っている血液ガス・レントゲンの結果が出る刻み
    pub abg_done_tick: Option<u64>,
    pub xray_done_tick: Option<u64>,
    /// 基礎の課題の問い(状態・選択肢。正誤と正しい値は入れない)
    pub questions: Vec<QuestionView>,
}

/// 患者のモニターの値
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize)]
pub struct MonitorView {
    /// SpO2(0.1 %)
    pub spo2_permil: i32,
    /// 平均血圧(mmHg)
    pub map_mmhg: i32,
    /// 動脈圧の収縮期・拡張期(mmHg。表示用)
    pub sbp_mmhg: i32,
    pub dbp_mmhg: i32,
    /// 心拍数(/分)
    pub hr_bpm: i32,
}

/// 患者のモニターのアラームに渡す値(画面の MonitorView と同じ心拍数・収縮期の動脈圧)
fn monitor_values(gas: &Gas, track: &GasTrack) -> MonitorValues {
    let (sbp_mmhg, _) = gas
        .params
        .circulation
        .systolic_diastolic(track.map_mmhg, track.hr_bpm);
    MonitorValues {
        etco2_dmmhg: gas.etco2_dmmhg(),
        spo2_permil: Some(gas.spo2_permil()),
        hr_bpm: Some(track.hr_bpm),
        sbp_mmhg: Some(sbp_mmhg),
    }
}

/// ガス交換の値の、10 ms ごとの整数の写し(指標と画面用)
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
struct GasTrack {
    ph_milli: i32,
    paco2_dmmhg: i32,
    pao2_dmmhg: i32,
    map_mmhg: i32,
    hr_bpm: i32,
    min_spo2_permil: i32,
    min_ph_milli: i32,
    min_map_mmhg: i32,
    spo2_below_88_ms: u64,
    ph_below_720_ms: u64,
    map_below_65_ms: u64,
    /// 終えたときの先読みの結果(`PROJECTION_TICKS` 進めた後の、落ち着いた後の PaCO2・pH と SpO2)
    settled_paco2_dmmhg: Option<i32>,
    settled_ph_milli: Option<i32>,
    settled_spo2_permil: Option<i32>,
    /// 終えたときの先読みが、数値の異常などで値を出せなかった
    settled_failed: bool,
}

impl GasTrack {
    fn hash_into(&self, h: &mut Fnv) {
        for value in [
            self.ph_milli,
            self.paco2_dmmhg,
            self.pao2_dmmhg,
            self.map_mmhg,
            self.hr_bpm,
            self.min_spo2_permil,
            self.min_ph_milli,
            self.min_map_mmhg,
        ] {
            h.write_u64(i64::from(value) as u64);
        }
        h.write_u64(self.spo2_below_88_ms);
        h.write_u64(self.ph_below_720_ms);
        h.write_u64(self.map_below_65_ms);
        for value in [
            self.settled_paco2_dmmhg,
            self.settled_ph_milli,
            self.settled_spo2_permil,
        ] {
            h.write_opt(value.map(|value| i64::from(value) as u64));
        }
        // 失敗の印は、立ったときだけ入れる(ふだんのハッシュを変えないため)
        if self.settled_failed {
            h.write_bool(true);
        }
    }
}

/// 浮動小数を整数に丸める(有限でなければ 0。測定値の検査で先に止まる)
fn to_int(value: f64) -> i32 {
    i32::try_from(crate::units::round_i64(value)).unwrap_or(0)
}

/// 鳴っているアラームと、その優先度
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
pub struct AlarmStatus {
    pub alarm: AlarmKind,
    pub priority: Priority,
}

/// 指標のための数え
#[derive(Clone, Debug, Default)]
struct Tracker {
    settings_changes: u32,
    breaths: u32,
    spontaneous_breaths: u32,
    pressure_limit_breaths: u32,
    max_peak_ccm: Option<i32>,
    backup_entries: u32,
    /// アラームの種類ごとの、鳴り始めた回数と鳴っていた時間(ms)。`AlarmKind::index` の順
    alarm_count: [u32; ALARM_KINDS],
    alarm_ms: [u64; ALARM_KINDS],
    limit_change_ticks: Vec<u64>,
    silences: u32,
    insp_hold_ticks: Vec<u64>,
    exp_hold_ticks: Vec<u64>,
    p01_ticks: Vec<u64>,
    /// アラームの種類ごとの、いま鳴っているのが吸引中に鳴り始めたものか
    alarm_in_suction: [bool; ALARM_KINDS],
    suction_alarm_count: u32,
    suction_alarm_ms: u64,
    /// 最後に設定を確定した刻み(外に見せる刻み)
    last_settings_tick: Option<u64>,
    /// ガス交換の値の写し(テスト肺は既定のまま)
    gas: GasTrack,
    /// APRV の呼吸の「低圧相の終わりの呼気流量 ÷ 呼気流量のピーク」(終わった通しの刻み・%)。直近 60 秒ぶんだけ残す
    releases: Vec<(u64, u32)>,
    /// NPPV の呼吸の患者リーク(終わった通しの刻み・mL/min)。直近 60 秒ぶんだけ残す
    patient_leaks: Vec<(u64, i32)>,
    /// 所見の回答(症例だけ・1 回だけ)
    findings_answer: Option<FindingsAnswer>,
    /// 吸気ホールドの結果の刻みと、そのとき Y ピースをふさいでいたか(操作の問い)
    insp_hold_occluded: Vec<(u64, bool)>,
    /// Y ピースをふさいだ最後の吸気ホールドの結果(回路のコンプライアンスの問い)
    last_leak_hold: Option<InspHoldResult>,
    /// 点検の結果の刻み・箇所・異常があったか(操作の問い)
    inspections: Vec<(u64, Site, bool)>,
}

#[derive(Clone, Debug)]
pub struct Sim {
    scenario: Scenario,
    seed: u64,
    /// 準備の時間を含めた通しの刻み
    clock: u64,
    /// 刻み 0(準備の時間が終わった所)の通しの刻み。準備の間は `u64::MAX`
    start_clock: u64,
    /// 準備の間の、機械の呼吸の始まりごとの呼気の終わりの肺の量と総 PEEP(落ち着いたかの判定。ハッシュに入れない)
    warmup_marks: Vec<WarmupMark>,
    /// 機械の呼吸の区切り(SIMV は強制換気の始まりだけ)と、努力の始まりの数(先読みの区間を決める。ハッシュに入れない)
    cycle_marks: u32,
    effort_starts: u32,
    plant: Plant,
    /// 連続量の状態(f64 はここだけ)
    state: Continuous,
    /// 前の刻みの整数の測定値
    sensed: Sensed,
    machine: Machine,
    /// 患者の吸気努力。症例に `effort` が無ければ無い
    patient: Option<Patient>,
    /// 吸気努力のゆらぎ・呼吸ごとの肺のゆらぎで引く(出来事の時刻と揺れは、別の列。`Incidents::from_scenario`)
    rng: Rng,
    /// 呼吸ごとの肺の容量の倍率(千分率。1000 = 症例のまま)。患者(ガス交換がある)では、呼吸の始まりごとに
    /// 症例の `variability.lung_cv_permil` で引き直す(2026-12-15 オーナー決定: 自発の無い症例も呼吸ごとに少し変わる)
    breath_lung_permil: u32,
    /// 心拍の揺れ(心原性振動)の位相(周期の割合 0〜1)。心拍数で進める
    cardiac_phase: f64,
    /// 途中の出来事
    incidents: Incidents,
    /// 機器の外の操作
    bedside: Bedside,
    /// いま患者に効いている値(変わったときだけ `Patient::apply`)
    patient_mods: PatientMods,
    /// テスト用に回路を外している(`debug_set_disconnected`)
    debug_disconnected: bool,
    /// ガス交換(テスト肺は無い)
    gas: Option<Gas>,
    /// 検査の記録
    records: Records,
    /// 基礎の課題の問い
    questions: Questions,
    /// テスト用に駆動の入力(PaCO2d・SpO2)を固定している(`debug_set_drive_inputs`)。ガス交換から写さない
    drive_pinned: bool,
    tracker: Tracker,
    /// 非同調の数え
    asynchrony: asynchrony::Tracker,
    /// 肺保護の指標
    protection: protection::Tracker,
    /// 最後に進めた刻みの流量(テストの量の保存の確かめ用。次の刻みには使わない・ハッシュに入れない)
    last_flows: TickFlows,
    finished_tick: Option<u64>,
    /// 結果待ちの区間(始めた刻み・結果の刻み)。指標の wait_ms だけに使う(動きには関わらないのでハッシュに入れない)
    waits: Vec<(u64, u64)>,
    /// 数値の異常で止まった理由
    failure: Option<String>,
    events: Vec<Event>,
    wave: Wave,
    // 自由学習の画面でだけ使う表示用の容積。状態のハッシュと採点には含めない。
    lung_trace_ml: Option<Vec<f32>>,
    log: Vec<LoggedCommand>,
    checkpoints: Vec<Checkpoint>,
}

fn reject<T>(message: &str) -> Result<T, SimError> {
    Err(SimError::Command(message.to_string()))
}

/// 準備の間の、機械の呼吸の始まりの値
#[doc(hidden)]
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct WarmupMark {
    /// 通しの刻み
    pub clock: u64,
    /// 呼気の終わりの肺の量(µL)と総 PEEP(0.01 cmH2O)
    pub eelv_ul: i64,
    pub total_peep_ccm: i32,
}

/// 準備の時間が落ち着いたか: 直近 4 呼吸の平均と、その前の 4 呼吸の平均の差が、呼気の終わりの肺の量で 2 mL 以内・
/// 総 PEEP で 0.05 cmH2O 以内。呼吸が 8 回に足りなければ、落ち着いたとみなす(無呼吸で始まる症例・回数の少ない症例は延ばさない)
fn warmup_settled(marks: &[WarmupMark]) -> bool {
    let n = SETTLE_BREATHS;
    if marks.len() < 2 * n {
        return true;
    }
    let recent = &marks[marks.len() - n..];
    let before = &marks[marks.len() - 2 * n..marks.len() - n];
    let mean = |list: &[WarmupMark], f: fn(&WarmupMark) -> i64| -> i64 {
        crate::units::div_round(list.iter().map(f).sum(), n as i64)
    };
    let eelv = |m: &WarmupMark| m.eelv_ul;
    let peep = |m: &WarmupMark| i64::from(m.total_peep_ccm);
    (mean(recent, eelv) - mean(before, eelv)).abs() <= SETTLE_EELV_UL
        && (mean(recent, peep) - mean(before, peep)).abs() <= SETTLE_PEEP_CCM
}

/// 先読みの結果(採点の値と、確かめ用の数)
#[doc(hidden)]
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Projection {
    /// 最後の区間の平均の換気から出した PaCO2(0.1 mmHg)・pH(0.001)と、区間の平均の SpO2(0.1 %)
    pub paco2_dmmhg: Option<i32>,
    pub ph_milli: Option<i32>,
    pub spo2_permil: i32,
    /// 最後の区間の長さ(ms)と、その間の努力の数・平均の駆動
    pub window_ms: u64,
    pub window_efforts: u32,
    pub window_drive: f64,
    /// 1 ms で流した代表の区間の数(最後の区間を除く)と、1 ms で流した刻みの数(最後の区間を含む)
    pub windows: u32,
    pub fine_ticks: u64,
}

/// 代表の区間の値(大きな刻みの入力と、そのときの駆動)
#[derive(Clone, Copy, Debug)]
struct Sample {
    drive: f64,
    rate_drive: f64,
    inputs: SlowInputs,
}

/// 大きな刻みの入力の、駆動についての直線の見込み(区間 1 つなら一定)
#[derive(Clone, Copy, Debug)]
struct DriveModel {
    base: Sample,
    other: Option<Sample>,
}

impl DriveModel {
    /// 確かめた駆動の範囲(下・上)
    fn range(&self) -> (f64, f64) {
        let base = self.base.drive;
        match self.other {
            Some(other) => (base.min(other.drive), base.max(other.drive)),
            None => (base, base),
        }
    }

    /// 範囲の外の余裕: max(0.05, 区間の駆動 × 10 %, 2 つの区間の駆動の差の半分)。
    /// 換気は駆動について曲がっているので、遠くまで外挿しない
    fn margin(&self) -> f64 {
        let (low, high) = self.range();
        REDRIVE_MIN
            .max(REDRIVE_RATIO * self.base.drive)
            .max(EXTRAPOLATE_RATIO * (high - low))
    }

    /// 駆動 `d` のときの内挿の位置(base が 0・other が 1)。外挿は、範囲の外の余裕(`margin`。`left` と同じ)まで
    fn position(&self, d: f64) -> Option<f64> {
        let other = self.other?;
        let (low, high) = self.range();
        let margin = self.margin();
        let d = d.clamp(low - margin, high + margin);
        Some((d - self.base.drive) / (other.drive - self.base.drive))
    }

    /// 駆動 `d` のときの大きな刻みの入力
    fn inputs_at(&self, d: f64) -> SlowInputs {
        match (self.other, self.position(d)) {
            (Some(other), Some(t)) => self.base.inputs.lerp(&other.inputs, t),
            _ => self.base.inputs,
        }
    }

    /// 駆動 `d` のときに見込む、回数に使う駆動
    fn rate_at(&self, d: f64) -> f64 {
        match (self.other, self.position(d)) {
            (Some(other), Some(t)) => {
                self.base.rate_drive + (other.rate_drive - self.base.rate_drive) * t
            }
            _ => self.base.rate_drive + (d - self.base.drive),
        }
    }

    /// 駆動が、区間で確かめた範囲から閾値を越えて出たか(努力を止める閾値 0.05 をまたいだときも)。
    /// 範囲の外の余裕は `margin`(max(0.05, 区間の駆動 × 10 %, 2 つの区間の駆動の差の半分))
    fn left(&self, drive: f64, rate_drive: f64) -> bool {
        let base = self.base.drive;
        let (low, high) = self.range();
        let margin = self.margin();
        let silent = |d: f64| drive::drive_e4(d) <= drive::D_SILENT_E4;
        let expected_rate = self.rate_at(drive);
        silent(drive) != silent(base)
            || drive < low - margin
            || drive > high + margin
            || (rate_drive - expected_rate).abs() > REDRIVE_MIN.max(REDRIVE_RATIO * expected_rate)
    }
}

/// 1 ms で流した区間
struct WindowRun {
    window: Box<Window>,
    /// 区間の平均の駆動と、回数に使う駆動
    drive: f64,
    rate_drive: f64,
    /// 区間の努力の数
    efforts: u32,
    /// 代表にできる(大きな刻みに入れる)か
    representative: bool,
}

impl Sim {
    /// 症例(JSON)と seed から作る。中で準備の時間(`WARMUP_TICKS`。落ち着いていなければ最長 `WARMUP_MAX_TICKS`)を
    /// 黙って進める。準備の間の出来事・波形・指標・リプレイの記録は残さない。最後の呼吸の測定値と、測定の積み上げは残す
    pub fn new(scenario_json: &str, seed: u64) -> Result<Self, SimError> {
        Self::build(scenario_json, seed, None)
    }

    /// テスト用: 準備の時間を `warmup_ticks` に固定して作る(落ち着いたかを見ない)
    #[doc(hidden)]
    pub fn debug_new_with_warmup(
        scenario_json: &str,
        seed: u64,
        warmup_ticks: u64,
    ) -> Result<Self, SimError> {
        Self::build(scenario_json, seed, Some(warmup_ticks))
    }

    fn build(scenario_json: &str, seed: u64, fixed_warmup: Option<u64>) -> Result<Self, SimError> {
        let scenario = Scenario::from_json(scenario_json)?;
        let settings = scenario.initial_settings()?;
        // 始めからの出来事(`initial`)は、開始の状態を作る前に効かせる
        let mut incidents = Incidents::from_scenario(&scenario, seed, WARMUP_TICKS);
        incidents.advance(0);
        let (modifiers, patient_mods) = incidents.modifiers(0);
        let mut plant = Plant::from_scenario(&scenario);
        plant.apply(&modifiers);
        let mut state = plant.initial(ccm_to_cmh2o(settings.base_ccm()));
        let gas = Gas::from_scenario(&scenario, &plant.lung, &state);
        // 駆動が見る含気の開始の値(準備の時間の間は、この値のまま。終わりに合わせる開きと換気の有無で出す)
        if let Some(gas) = &gas {
            state.aerated_ratio = gas.start_aerated_ratio(&plant.lung, &state);
        }
        let mut patient = Patient::from_scenario(&scenario);
        if let Some(patient) = &mut patient {
            patient.apply(&patient_mods);
            patient.init_state(&mut state);
        }
        let sensed = Sensed::measure(&state, &TickFlows::default())?;
        let records = Records::from_scenario(&scenario);
        let questions = Questions::from_scenario(&scenario);
        let mut machine = Machine::new(
            settings,
            scenario.machine.alarm_limits.clone(),
            scenario.circuit.cc_ulpc,
            scenario.circuit.rexv_cres,
        );
        // ATC が補正する気管チューブ(症例のチューブの内径。テスト肺・マスクは無い)
        machine.set_atc_tube(
            scenario
                .tube
                .as_ref()
                .map(|tube| f64::from(tube.id_dmm) / 10.0),
        );
        let mut sim = Sim {
            scenario,
            seed,
            clock: 0,
            start_clock: u64::MAX,
            warmup_marks: Vec::new(),
            cycle_marks: 0,
            effort_starts: 0,
            plant,
            state,
            sensed,
            machine,
            patient,
            rng: Rng::new(seed),
            breath_lung_permil: PERMIL_U32,
            cardiac_phase: 0.0,
            incidents,
            bedside: Bedside::default(),
            patient_mods,
            debug_disconnected: false,
            gas,
            records,
            questions,
            drive_pinned: false,
            tracker: Tracker::default(),
            asynchrony: asynchrony::Tracker::default(),
            protection: protection::Tracker::default(),
            last_flows: TickFlows::default(),
            finished_tick: None,
            waits: Vec::new(),
            failure: None,
            events: Vec::new(),
            wave: Wave::default(),
            lung_trace_ml: None,
            log: Vec::new(),
            checkpoints: Vec::new(),
        };
        if let Some(ticks) = fixed_warmup {
            sim.incidents
                .shift_time_triggers(ticks as i64 - WARMUP_TICKS as i64);
        }
        for _ in 0..fixed_warmup.unwrap_or(WARMUP_TICKS) {
            sim.advance_one()?;
        }
        // 呼吸が落ち着いていなければ、機械の呼吸の始まりごとに見直して、落ち着くまで延ばす。延ばす間に時刻の出来事が
        // 起きないよう、予定をいったん上限の後へずらし、終わった所(刻み 0)を起点に付け直す。
        // 努力のある症例は延ばさない: ゆらぎ ±5 %・非同調で呼吸どうしの値が 4 呼吸の平均でも数十 mL・1 cmH2O ほど
        // 揺れ(ダブルトリガーは 1 呼吸おきに倍)、落ち着いていく動きと見分けられないため
        let effort_active = sim
            .patient
            .as_ref()
            .is_some_and(|patient| patient.last_effort_start().is_some());
        if fixed_warmup.is_none() && !effort_active && !warmup_settled(&sim.warmup_marks) {
            let extra = (WARMUP_MAX_TICKS - WARMUP_TICKS) as i64;
            sim.incidents.shift_time_triggers(extra);
            while sim.clock < WARMUP_MAX_TICKS {
                let marks = sim.warmup_marks.len();
                sim.advance_one()?;
                if sim.warmup_marks.len() > marks && warmup_settled(&sim.warmup_marks) {
                    break;
                }
            }
            sim.incidents
                .shift_time_triggers(sim.clock as i64 - WARMUP_MAX_TICKS as i64);
        }
        sim.start_clock = sim.clock;
        // 症例の呼吸ごとのゆらぎは、ここから(準備の時間は落ち着いたかの判定のため、ゆらぎを足さない)
        if let Some(patient) = &mut sim.patient {
            patient.start_variability();
        }
        // 準備の間の出来事・波形・指標は残さない。非同調は、ここから数える
        sim.events.clear();
        sim.wave.clear();
        sim.tracker = Tracker::default();
        sim.asynchrony.start_counting();
        sim.protection.start_counting();
        // 症例に書かなかったアラームの上下限を、既定(症例の始めの値 = 準備の時間の最後の呼吸から)に決める
        sim.machine.resolve_default_limits(sim.clock);
        // ガス交換の落ち着いた状態を作り、開始時点の胸部の写しに、症例の前のレントゲンの上書きを当てる
        let fio2 = sim.effective_fio2(sim.clock);
        let vco2_ratio = sim.vco2_ratio();
        if let Some(gas) = &mut sim.gas {
            let reading = gas.finish_warmup(
                &sim.plant.lung,
                &sim.state,
                fio2,
                vco2_ratio,
                sim.start_clock,
            );
            if !sim.drive_pinned {
                sim.state.paco2d_mmhg = gas.state.paco2d_mmhg;
                sim.state.spo2_ratio = gas.state.spo2_ratio;
                sim.state.aerated_ratio = gas::aerated_mean(&sim.plant.lung, &reading.aerated);
            }
            let spo2_permil = gas.spo2_permil();
            let hr_bpm = gas
                .params
                .circulation
                .hr_bpm(reading.co_ratio, f64::from(spo2_permil) / 10.0);
            let track = &mut sim.tracker.gas;
            track.min_spo2_permil = spo2_permil;
            track.min_ph_milli = to_int(reading.ph * 1000.0);
            track.min_map_mmhg = to_int(reading.map_mmhg);
            Self::note_reading(track, &reading, hr_bpm, 0);
            // 開始の値でモニターのアラームを見直す(鳴り始めたものは、下で刻み 0 の開始として出す)
            let values = monitor_values(gas, &sim.tracker.gas);
            sim.machine.monitor(values);
        }
        sim.restate_at_start();
        let start = sim.chest_snapshot();
        sim.records.add_history_xrays(&sim.scenario, &start);
        Ok(sim)
    }

    /// 準備の時間に鳴り始めて刻み 0 で鳴っているアラームと、入っているバックアップ換気を、刻み 0 の開始の出来事として
    /// 出し直し、回数(`alarm_count`・`backup_entries`)に数える。準備の間の出来事と指標は捨てるので、そのままでは
    /// 始めから鳴っているアラームが、出来事にも回数にも残らないため
    fn restate_at_start(&mut self) {
        self.events.clear();
        for alarm in AlarmKind::ALL {
            if self.machine.alarming(alarm) {
                self.tracker.alarm_count[alarm.index()] += 1;
                self.tracker.alarm_in_suction[alarm.index()] = false;
                self.events.push(Event::AlarmStarted {
                    tick: 0,
                    alarm,
                    during_suction: false,
                });
            }
        }
        if self.machine.in_backup() {
            self.tracker.backup_entries += 1;
            self.events.push(Event::BackupStarted { tick: 0 });
        }
    }

    /// 外に見せる刻み(準備の時間が終わった所が 0)
    pub fn tick(&self) -> u64 {
        self.clock.saturating_sub(self.start_clock)
    }

    /// 外に見せる刻みにする(準備の間は負)
    fn external(&self, clock: u64) -> i64 {
        clock as i64 - self.start_clock as i64
    }

    fn check_alive(&self) -> Result<(), SimError> {
        match &self.failure {
            Some(message) => Err(SimError::Numeric(message.clone())),
            None => Ok(()),
        }
    }

    /// `ticks` 刻み進め、その間の出来事を返す。
    /// 連続量が有限でなくなったら、そこで止めてエラーを返す(その後も、呼ぶたびに同じエラーを返す)。
    /// 終えた後は進まない
    pub fn step(&mut self, ticks: u32) -> Result<Vec<Event>, SimError> {
        self.check_alive()?;
        if self.finished_tick.is_none() {
            for _ in 0..ticks {
                if let Err(error) = self.advance_one() {
                    self.failure = Some(match &error {
                        SimError::Numeric(message) => message.clone(),
                        other => other.to_string(),
                    });
                    return Err(error);
                }
            }
        }
        Ok(std::mem::take(&mut self.events))
    }

    /// 表示用の波形を取り出す(10 ms ごとに 1 点。1 点につき `wave::CHANNELS` 個)
    pub fn take_samples(&mut self) -> Vec<f32> {
        self.wave.take()
    }

    /// 次の step から波形と同じ時刻の肺容積を記録する。以前の観察分は破棄する。
    pub fn start_lung_trace(&mut self) {
        self.lung_trace_ml = Some(Vec::new());
    }

    /// 観察を終えて全区画の容積の和を取り出す（mL、PEEP 0 で力を抜いたときを 0）。
    pub fn take_lung_trace_ml(&mut self) -> Vec<f32> {
        self.lung_trace_ml.take().unwrap_or_default()
    }

    fn advance_one(&mut self) -> Result<(), SimError> {
        let clock = self.clock;

        // 1. 機器の外の操作 → 途中の出来事 → 力学と患者の係数
        self.advance_bedside(clock);
        self.incidents.advance(clock);
        let (mut modifiers, patient_mods) = self.incidents.modifiers(clock);
        let suction_open = self.bedside.suction_open(clock);
        if suction_open {
            self.bedside.suction_open_ms += 1;
        }
        modifiers.disconnected |=
            self.bedside.circuit_open || suction_open || self.debug_disconnected;
        modifiers.y_occluded |= self.bedside.y_occluded;
        // 呼吸ごとの肺のゆらぎ(出来事の倍率に掛ける)
        if self.breath_lung_permil != PERMIL_U32 {
            modifiers.lung_b_permil = u32::try_from(
                u64::from(modifiers.lung_b_permil) * u64::from(self.breath_lung_permil) / 1000,
            )
            .unwrap_or(u32::MAX);
        }
        if modifiers != *self.plant.applied() {
            self.plant.apply(&modifiers);
        }
        if patient_mods != self.patient_mods {
            self.patient_mods = patient_mods;
            if let Some(patient) = &mut self.patient {
                patient.apply(&patient_mods);
            }
        }

        // 2. 患者の吸気努力。機械の相は、この刻みに効いている相(前の刻みまでに決まったもの)
        let mut pmus_cmh2o = 0.0;
        if let Some(patient) = &mut self.patient {
            let step = patient.advance(
                clock,
                self.machine.inspiring_since(),
                &mut self.state,
                &mut self.rng,
            );
            pmus_cmh2o = step.pmus_cmh2o;
            if let Some(effort) = step.started {
                self.effort_starts = self.effort_starts.wrapping_add(1);
                self.asynchrony
                    .on_effort(effort.start_tick, effort.ti_end_tick, effort.counted);
            }
        }
        self.asynchrony
            .set_suppressed(self.machine.sync_suppressed());
        self.asynchrony.tick(clock);
        self.protection.tick(clock);

        // 3. 電源とガスの供給(出来事から)を機械に渡し、機械の制御(前の刻みの測定値から)
        let supply = self.supply_state(clock);
        self.machine.set_supply(supply);
        let valves = self
            .machine
            .control(clock, &self.sensed, &mut self.state.pc_integral_cmh2o);

        // 4. 力学(1 刻みを 4 回に分ける)。患者では、心拍の揺れ(心原性振動)を肺にかかる圧として足す
        // (吸気筋の圧の波形・表示には入れない)
        let cardiac_cmh2o = self.cardiac_cmh2o();
        let flows = self
            .plant
            .advance(clock, &mut self.state, &valves, pmus_cmh2o + cardiac_cmh2o);

        // 5. 測定値を作る(有限でなければ、ここで止まる)。呼気の始まり(流量の頭打ちの尖り)も、この測定値で決める
        self.sensed = Sensed::measure(&self.state, &flows)?;
        self.plant.observe(clock, &self.sensed);
        self.last_flows = flows;
        // ガス交換(肺の流量から)。駆動が見る PaCO2・SpO2 を写す(テストで固定している間は写さない)。
        // 測定値と同じく、有限でなければここで止まる
        if self.gas.is_some() {
            self.advance_gas(clock, &flows, pmus_cmh2o);
        }
        if let Some(gas) = &self.gas {
            gas.state.check_finite()?;
        }
        // 診察の間は、区画ごとの吸気の流量を積み上げる(整数に丸めたもの)
        if let Some(running) = &mut self.bedside.running
            && matches!(running.action, Action::Examine { .. })
        {
            for (sum, &q_lps) in running.inflow_mlpm_ms.iter_mut().zip(&flows.q_comp_lps) {
                *sum += lps_to_mlpm(q_lps).max(0);
            }
        }

        // 6. 測定の積み上げと呼吸の区切り。区切りは次の刻みから効くので、出来事の刻みも次の刻み
        let ended_kind = self.machine.breath_kind();
        let boundary = self.machine.observe(clock, &self.sensed);
        self.clock = clock + 1;
        let tick = self.tick();
        // 非同調の数え(整数の刻みだけ)。種類は出来事にしない
        if boundary.decided.is_some() {
            self.asynchrony.on_patient_trigger(self.clock);
        }
        if boundary.insp_ended {
            self.asynchrony.on_insp_end(self.clock);
            // 肺保護: 吸気の終わりの、力を抜いたときの肺胞内圧の最高と、経肺圧の最高
            let volumes_l = self.state.volumes_l();
            let lung = &self.plant.lung;
            let extra = lung.pleural_extra_cmh2o(&self.state.v_l, &self.state.vpx_l);
            let plateau_ccm = round_i32(
                "プラトー圧に当たる値",
                lung.max_static_palv_cmh2o(volumes_l, &extra) * 100.0,
            )?;
            let transpulmonary_ccm =
                round_i32("吸気終末の経肺圧", lung.max_pl_cmh2o(volumes_l) * 100.0)?;
            self.protection.on_insp_end(plateau_ccm, transpulmonary_ccm);
        }
        if boundary.flow_starved {
            // 印が出たのは、いま進めた刻み(吸気時間の 50 % の時点)
            self.asynchrony.on_flow_starved(clock);
        }
        if let Some((cycled_by, measure)) = boundary.ended {
            let tracker = &mut self.tracker;
            if boundary.ended_aprv
                && let Some(pct) = measure.exp_end_flow_pct
            {
                tracker.releases.push((self.clock, pct));
                let now = self.clock;
                tracker
                    .releases
                    .retain(|&(clock, _)| clock + LAST_WINDOW_MS > now);
            }
            if let Some(leak_mlpm) = measure.patient_leak_mlpm {
                tracker.patient_leaks.push((self.clock, leak_mlpm));
                let now = self.clock;
                tracker
                    .patient_leaks
                    .retain(|&(clock, _)| clock + LAST_WINDOW_MS > now);
            }
            tracker.breaths += 1;
            if ended_kind.spontaneous() {
                tracker.spontaneous_breaths += 1;
            }
            if cycled_by == CycledBy::PressureLimit {
                tracker.pressure_limit_breaths += 1;
            }
            tracker.max_peak_ccm = Some(
                tracker
                    .max_peak_ccm
                    .map_or(measure.peak_ccm, |peak| peak.max(measure.peak_ccm)),
            );
            if self.clock > self.start_clock {
                self.incidents.on_breath_end(self.clock, measure.peak_ccm);
            }
            self.events.push(Event::BreathEnd {
                tick,
                cycled_by,
                measure,
            });
        }
        // バックアップ換気の出入りと、アラームの開始・終了。無呼吸のアラームは、バックアップ換気と同じ時に始まり、終わる
        if boundary.backup == Some(false) {
            self.events.push(Event::BackupEnded { tick });
        }
        let during_suction = self.bedside.in_suction_window(clock);
        self.note_alarm_changes(tick, &boundary.alarms, during_suction);
        if boundary.backup == Some(true) {
            self.tracker.backup_entries += 1;
            self.events.push(Event::BackupStarted { tick });
        }
        match boundary.maneuver {
            Some(ManeuverResult::InspHold(result)) => {
                self.tracker.insp_hold_ticks.push(tick);
                let occluded = self.bedside.y_occluded;
                self.tracker.insp_hold_occluded.push((tick, occluded));
                if occluded {
                    self.tracker.last_leak_hold = Some(result);
                }
                self.events.push(Event::InspHoldResult { tick, result });
            }
            Some(ManeuverResult::ExpHold(result)) => {
                self.tracker.exp_hold_ticks.push(tick);
                self.events.push(Event::ExpHoldResult { tick, result });
            }
            Some(ManeuverResult::P01(p01_ccm)) => {
                self.tracker.p01_ticks.push(tick);
                self.events.push(Event::P01Result { tick, p01_ccm });
            }
            None => {}
        }
        if let Some(started) = boundary.started {
            self.asynchrony.on_breath_start(
                self.clock,
                started.decided_tick,
                self.machine.mean_insp_ms(self.clock),
            );
            // 肺保護: 呼気の終わりの、力を抜いたときの肺胞内圧(総 PEEP)と、いま終わった呼吸の値
            let lung = &self.plant.lung;
            let extra = lung.pleural_extra_cmh2o(&self.state.v_l, &self.state.vpx_l);
            let total_peep_ccm = round_i32(
                "総 PEEP",
                lung.mean_palv_with_cmh2o(self.state.volumes_l(), 0.0, &extra) * 100.0,
            )?;
            let ended = boundary.ended.map(|(_, measure)| EndedBreath {
                vte_ml: measure.vte_ml,
                peak_ccm: measure.peak_ccm,
                set_peep_ccm: self.machine.base_ccm(),
                pbw_g: self.scenario.pbw_g(),
            });
            self.protection.on_breath_start(total_peep_ccm, ended);
            // SIMV は強制換気の周期で区切る(自発呼吸の始まりは数えない)
            let simv = matches!(self.machine.settings().mode, Mode::SimvVc | Mode::SimvPc);
            if !(simv && started.kind.spontaneous()) {
                self.cycle_marks = self.cycle_marks.wrapping_add(1);
            }
            if self.start_clock == u64::MAX {
                self.warmup_marks.push(WarmupMark {
                    clock: self.clock,
                    eelv_ul: crate::units::round_i64(self.state.lung_volume_l() * 1e6),
                    total_peep_ccm,
                });
            }
            self.events.push(Event::BreathStart {
                tick,
                kind: started.kind,
                trigger: started.trigger,
            });
            // 呼吸ごとの肺のゆらぎを引き直す(吸気が始まった後なので、トリガーを踏まない)
            let started = self.start_clock != u64::MAX;
            if let (Some(v), true) = (self.scenario.variability, self.gas.is_some() && started) {
                let jitter = crate::jitter::gauss_permil(&mut self.rng, v.lung_cv_permil);
                self.breath_lung_permil =
                    u32::try_from(1000 + i64::from(jitter)).unwrap_or(PERMIL_U32);
            }
        }
        // 患者のモニターのアラーム(EtCO2・SpO2。10 刻みごとに見る)
        if let Some(gas) = &self.gas
            && gas.running()
            && self.clock.is_multiple_of(crate::gas::SLOW_INTERVAL_MS)
        {
            let changes = self.machine.monitor(monitor_values(gas, &self.tracker.gas));
            self.note_alarm_changes(tick, &changes, during_suction);
        }
        // 時間のかかる操作の結果
        self.complete_bedside(self.clock);
        // レントゲンの写し(撮った後の最初の吸気の終わり)と、検査の結果
        if self.records.wants_snapshot(self.clock, boundary.insp_ended) {
            let chest = self.chest_snapshot();
            self.records.store_snapshot(chest);
        }
        for done in self.records.complete(self.clock, tick) {
            self.events.push(match done {
                Completed::BloodGas { index } => Event::BloodGasResult { tick, index },
                Completed::Xray { index } => Event::XrayResult { tick, index },
            });
        }
        // アラームが鳴っていた時間
        for kind in AlarmKind::ALL {
            if self.machine.alarming(kind) {
                if self.tracker.alarm_in_suction[kind.index()] {
                    self.tracker.suction_alarm_ms += 1;
                } else {
                    self.tracker.alarm_ms[kind.index()] += 1;
                }
            }
        }

        // 7. 10 ms ごとの波形(表示用)
        if clock.is_multiple_of(SAMPLE_INTERVAL_MS) {
            self.wave.push(self.wave_sample(pmus_cmh2o));
            if let Some(trace) = &mut self.lung_trace_ml {
                trace.push((self.state.lung_volume_l() * 1000.0) as f32);
            }
        }

        if self.clock > self.start_clock && tick.is_multiple_of(CHECKPOINT_INTERVAL) {
            let state_hash = self.state_hash();
            self.checkpoints.push(Checkpoint { tick, state_hash });
        }
        Ok(())
    }

    /// 吸気の酸素濃度(0〜1)。回路が外れている間は室内気、100 % 酸素の間は 1
    fn effective_fio2(&self, clock: u64) -> f64 {
        if self.plant.is_disconnected()
            || self.incidents.o2_supply_lost()
            || self.machine.supply().off
        {
            // 回路外れ・酸素の配管の外れ(空気だけになる)・止まった呼吸器(安全弁から大気)
            0.21
        } else if self.bedside.o2_boost_left_ms(clock).is_some() {
            1.0
        } else {
            f64::from(self.machine.settings().fio2_pct) / 100.0
        }
    }

    /// バッテリーの残り(ms)。停電していて、まだ残りがあるときだけ
    fn battery_left_ms(&self, clock: u64) -> Option<u64> {
        let (start, battery_s) = self.incidents.power_failure()?;
        let total_ms = u64::from(battery_s) * 1000;
        let used_ms = clock.saturating_sub(start);
        (used_ms < total_ms).then(|| total_ms - used_ms)
    }

    /// 電源の状態(画面の値)
    fn power_state(&self) -> PowerState {
        match self.incidents.power_failure() {
            None => PowerState::Ac,
            Some(_) if self.battery_left_ms(self.clock).is_some() => PowerState::Battery,
            Some(_) => PowerState::Off,
        }
    }

    /// 電源とガスの供給の状態(機械のアラームと、止まったかどうか)。バッテリーの残りが 2 分を切ると、残量低下も鳴る
    fn supply_state(&self, clock: u64) -> crate::machine::Supply {
        let left = self.battery_left_ms(clock);
        let failed = self.incidents.power_failure().is_some();
        crate::machine::Supply {
            o2_low: self.incidents.o2_supply_lost(),
            on_battery: left.is_some(),
            battery_low: left.is_some_and(|ms| ms <= BATTERY_LOW_MS),
            off: failed && left.is_none(),
        }
    }

    /// CO2 の産生の倍率(出来事)
    fn vco2_ratio(&self) -> f64 {
        f64::from(self.patient_mods.vco2_permil) / 1000.0
    }

    /// ガス交換を 1 刻み進める(手順 5 の後)
    /// 心拍の揺れ(心原性振動)の圧(cmH2O)。症例に `variability` を書いた患者(ガス交換がある)だけ。
    /// 心拍数で位相を 1 刻み進める
    fn cardiac_cmh2o(&mut self) -> f64 {
        let Some(v) = self.scenario.variability else {
            return 0.0;
        };
        if self.gas.is_none() || v.cardiac_ccm == 0 || self.start_clock == u64::MAX {
            return 0.0;
        }
        let hr_bpm = f64::from(self.tracker.gas.hr_bpm.clamp(30, 200));
        self.cardiac_phase = (self.cardiac_phase + hr_bpm / 60_000.0).fract();
        f64::from(v.cardiac_ccm) / 100.0
            * libm::sin(2.0 * std::f64::consts::PI * self.cardiac_phase)
    }

    fn advance_gas(&mut self, clock: u64, flows: &TickFlows, pmus_cmh2o: f64) {
        let fio2 = self.effective_fio2(clock);
        let vco2_ratio = self.vco2_ratio();
        let lung = &self.plant.lung;
        // 胸腔内圧(循環)は 10 刻みごと
        let ppl_cmh2o = clock.is_multiple_of(crate::gas::SLOW_INTERVAL_MS).then(|| {
            let extra = lung.pleural_extra_cmh2o(&self.state.v_l, &self.state.vpx_l);
            lung.mean_ppl_cmh2o(self.state.volumes_l(), pmus_cmh2o, &extra)
        });
        let input = GasInput {
            clock,
            q_lung_lps: flows.q_lung_lps,
            q_comp_lps: flows.q_comp_lps,
            q_lung_mlpm: self.sensed.q_lung_mlpm,
            lung,
            fio2,
            vco2_ratio,
            ppl_cmh2o,
        };
        let Some(gas) = &mut self.gas else {
            return;
        };
        let reading = gas.step(&input, &self.state);
        if gas.running() && !self.drive_pinned {
            self.state.paco2d_mmhg = gas.state.paco2d_mmhg;
            self.state.spo2_ratio = gas.state.spo2_ratio;
        }
        if let Some(reading) = reading {
            if !self.drive_pinned {
                self.state.aerated_ratio = gas::aerated_mean(&self.plant.lung, &reading.aerated);
            }
            let spo2_permil = gas.spo2_permil();
            let hr_bpm = gas
                .params
                .circulation
                .hr_bpm(reading.co_ratio, f64::from(spo2_permil) / 10.0);
            let track = &mut self.tracker.gas;
            Self::note_reading(track, &reading, hr_bpm, crate::gas::SLOW_INTERVAL_MS);
            track.min_spo2_permil = track.min_spo2_permil.min(spo2_permil);
            if spo2_permil < 880 {
                track.spo2_below_88_ms += crate::gas::SLOW_INTERVAL_MS;
            }
        }
    }

    /// 10 ms ごとの値を、整数の写しと指標に入れる(`interval_ms` はその値が続いた長さ)
    fn note_reading(track: &mut GasTrack, reading: &GasReading, hr_bpm: f64, interval_ms: u64) {
        track.ph_milli = to_int(reading.ph * 1000.0);
        track.paco2_dmmhg = to_int(reading.paco2_mmhg * 10.0);
        track.pao2_dmmhg = to_int(reading.pao2_mmhg * 10.0);
        track.map_mmhg = to_int(reading.map_mmhg);
        track.hr_bpm = to_int(hr_bpm);
        track.min_ph_milli = track.min_ph_milli.min(track.ph_milli);
        track.min_map_mmhg = track.min_map_mmhg.min(track.map_mmhg);
        if track.ph_milli < 7200 {
            track.ph_below_720_ms += interval_ms;
        }
        if track.map_mmhg < 65 {
            track.map_below_65_ms += interval_ms;
        }
    }

    /// いまの動脈血・循環の値(テスト肺は無い)
    fn gas_reading(&self) -> Option<GasReading> {
        let gas = self.gas.as_ref()?;
        Some(gas.reading(
            &self.plant.lung,
            &self.state,
            self.effective_fio2(self.clock),
            self.vco2_ratio(),
        ))
    }

    /// 鳴り始めた・止んだアラームを、出来事と指標に入れる。吸引中に鳴り始めたものは、別に数える
    fn note_alarm_changes(&mut self, tick: u64, changes: &AlarmChanges, during_suction: bool) {
        for alarm in AlarmKind::ALL {
            match changes[alarm.index()] {
                Some(true) => {
                    if during_suction {
                        self.tracker.suction_alarm_count += 1;
                    } else {
                        self.tracker.alarm_count[alarm.index()] += 1;
                    }
                    self.tracker.alarm_in_suction[alarm.index()] = during_suction;
                    self.events.push(Event::AlarmStarted {
                        tick,
                        alarm,
                        during_suction,
                    });
                }
                Some(false) => self.events.push(Event::AlarmEnded { tick, alarm }),
                None => {}
            }
        }
    }

    fn wave_sample(&self, pmus_cmh2o: f64) -> WaveSample {
        let volumes_l = self.state.volumes_l();
        let lung = &self.plant.lung;
        let extra = lung.pleural_extra_cmh2o(&self.state.v_l, &self.state.vpx_l);
        WaveSample {
            paw_cmh2o: ccm_to_cmh2o(self.sensed.py_ccm) as f32,
            // NPPV は、機械が見積もった患者の流量(実機の表示と同じ。Y ピースの流量は測れない)
            flow_lpm: (mlpm_to_lps(
                self.machine
                    .nppv_patient_mlpm()
                    .unwrap_or(self.sensed.q_y_mlpm),
            ) * 60.0) as f32,
            volume_ml: self.machine.volume_ml(),
            co2_mmhg: self.gas.as_ref().map_or(0.0, |gas| gas.state.cap_mmhg) as f32,
            pes_cmh2o: lung.mean_ppl_cmh2o(volumes_l, pmus_cmh2o, &extra) as f32,
            pmus_cmh2o: pmus_cmh2o as f32,
            palv_cmh2o: lung.mean_palv_with_cmh2o(volumes_l, pmus_cmh2o, &extra) as f32,
        }
    }

    /// 操作を JSON で受け取る
    pub fn apply_json(&mut self, json: &str) -> Result<(), SimError> {
        let command: Command =
            serde_json::from_str(json).map_err(|e| SimError::Command(e.to_string()))?;
        self.apply(command)
    }

    /// 操作を受け取る。受け取った刻みと一緒にリプレイへ記録する。エラーのときは、何も変えず記録もしない
    pub fn apply(&mut self, command: Command) -> Result<(), SimError> {
        self.check_alive()?;
        if self.finished_tick.is_some() {
            return reject("終えた後は操作できません");
        }
        let idle = self.bedside.running.is_none();
        self.execute(&command)?;
        self.record_wait(&command, idle);
        self.log.push(LoggedCommand {
            tick: self.tick(),
            cmd: command,
        });
        Ok(())
    }

    /// 結果待ちが始まった操作なら、その区間を覚える(機器の外の操作は、この操作で始まったときだけ)
    fn record_wait(&mut self, command: &Command, idle: bool) {
        let done_clock = match command {
            Command::DrawAbg {} => self.records.abg_done_clock(),
            Command::Xray {} => self.records.xray_done_clock(),
            _ if idle => self.bedside.running.map(|running| running.done_clock),
            _ => None,
        };
        if let Some(done) = done_clock {
            self.waits
                .push((self.tick(), done.saturating_sub(self.start_clock)));
        }
    }

    /// 結果待ちの合計(重なりは 1 回。終えた刻みか今の刻みまで)
    fn wait_ms(&self) -> u64 {
        let end = self.finished_tick.unwrap_or_else(|| self.tick());
        let mut spans: Vec<(u64, u64)> = self
            .waits
            .iter()
            .map(|&(from, to)| (from.min(end), to.min(end)))
            .filter(|&(from, to)| to > from)
            .collect();
        spans.sort_unstable();
        let mut total = 0;
        let mut cursor = 0;
        for (from, to) in spans {
            let from = from.max(cursor);
            if to > from {
                total += to - from;
                cursor = to;
            }
        }
        total
    }

    fn execute(&mut self, command: &Command) -> Result<(), SimError> {
        let tick = self.tick();
        match command {
            Command::SetSettings(change) => {
                if change.is_empty() {
                    return reject("変える項目がありません");
                }
                self.machine
                    .set_settings(change, self.clock)
                    .map_err(SimError::Command)?;
                self.tracker.settings_changes += 1;
                self.tracker.last_settings_tick = Some(tick);
                self.events.push(Event::SettingsChanged { tick });
                Ok(())
            }
            Command::SetAlarmLimits(change) => {
                if change.is_empty() {
                    return reject("変える項目がありません");
                }
                let changes = self
                    .machine
                    .set_alarm_limits(change)
                    .map_err(SimError::Command)?;
                self.tracker.limit_change_ticks.push(tick);
                self.events.push(Event::AlarmLimitsChanged { tick });
                // 新しい上下限で見直して、止んだ・鳴り始めたアラーム
                let during_suction = self.bedside.in_suction_window(self.clock);
                self.note_alarm_changes(tick, &changes, during_suction);
                Ok(())
            }
            Command::InspHold { pressed } => {
                self.machine.insp_hold(*pressed).map_err(SimError::Command)
            }
            Command::ExpHold { pressed } => {
                self.machine.exp_hold(*pressed).map_err(SimError::Command)
            }
            Command::MeasureP01 {} => self
                .machine
                .measure_p01(self.clock)
                .map_err(SimError::Command),
            Command::SilenceAlarm {} => {
                self.machine.silence(self.clock);
                self.tracker.silences += 1;
                Ok(())
            }
            Command::Suction {} => {
                self.require_patient("気管吸引")?;
                if self.scenario.mask.is_some() {
                    return reject("NPPV(マスク)では、気管吸引はできません");
                }
                self.start_running(Action::Suction)
            }
            Command::Examine { exam } => {
                self.require_patient("診察")?;
                self.start_running(Action::Examine { exam: *exam })
            }
            Command::Inspect { site } => {
                self.check_site(*site)?;
                self.start_running(Action::Inspect { site: *site })
            }
            Command::Fix { site } => {
                self.check_site(*site)?;
                self.start_running(Action::Fix { site: *site })
            }
            Command::Report { finding, side } => self.report(*finding, *side),
            Command::O2Boost { on } => {
                self.bedside.o2_boost_until =
                    on.then_some(self.clock + crate::bedside::O2_BOOST_MS);
                self.bedside.record(tick, Action::O2Boost { on: *on });
                Ok(())
            }
            Command::DrawAbg {} => {
                self.require_patient("血液ガス")?;
                let Some(reading) = self.gas_reading() else {
                    return reject("ガス交換がありません");
                };
                let fio2_pct =
                    u32::try_from(to_int(self.effective_fio2(self.clock) * 100.0)).unwrap_or(21);
                let ph_milli = to_int(reading.ph * 1000.0);
                let hco3_dmmol = to_int(reading.hco3_mmol * 10.0);
                let pao2_dmmhg = to_int(reading.pao2_mmhg * 10.0);
                let record = BloodGasRecord {
                    at_min: crate::records::minutes(tick),
                    tick: Some(tick),
                    source: Source::Play,
                    ph_milli,
                    paco2_dmmhg: to_int(reading.paco2_mmhg * 10.0),
                    pao2_dmmhg,
                    hco3_dmmol,
                    be_dmmol: crate::records::base_excess_dmmol(ph_milli, hco3_dmmol),
                    sao2_permil: to_int(reading.sao2 * 1000.0),
                    fio2_pct,
                    pf_ratio: crate::records::pf_ratio(pao2_dmmhg, fio2_pct),
                    settings: RecordSettings::from_settings(self.machine.settings()),
                };
                let last_settings_tick = self.tracker.last_settings_tick;
                self.records
                    .draw_abg(self.clock, tick, record, last_settings_tick)
            }
            Command::Xray {} => {
                self.require_patient("レントゲン")?;
                self.records.xray(self.clock, tick)
            }
            Command::OccludeY { occluded } => {
                self.require_test_lung("Y ピースをふさぐ")?;
                self.bedside.y_occluded = *occluded;
                self.bedside.record(
                    tick,
                    Action::OccludeY {
                        occluded: *occluded,
                    },
                );
                Ok(())
            }
            Command::SetCircuit { connected } => {
                self.require_test_lung("回路を外す")?;
                self.bedside.circuit_open = !*connected;
                self.bedside.record(
                    tick,
                    Action::SetCircuit {
                        connected: *connected,
                    },
                );
                Ok(())
            }
            Command::AskQuestion { index } => self.ask_question(*index),
            Command::AnswerQuestion { index, choice } => {
                let cx = ActionContext {
                    since_tick: 0,
                    insp_holds: &self.tracker.insp_hold_occluded,
                    exp_hold_ticks: &self.tracker.exp_hold_ticks,
                    p01_ticks: &self.tracker.p01_ticks,
                    inspections: &self.tracker.inspections,
                    bedside: &self.bedside.results,
                    abg_ticks: self.records.abg_ticks(),
                    xray_ticks: self.records.xray_ticks(),
                    settings: self.machine.settings(),
                    limits: self.machine.limits(),
                };
                self.questions.answer(
                    &self.scenario.questions,
                    *index,
                    choice.as_ref(),
                    &cx,
                    tick,
                )?;
                self.events.push(Event::QuestionAnswered {
                    tick,
                    index: *index,
                });
                Ok(())
            }
            Command::AnswerFindings(findings) => self.answer_findings(findings),
            Command::Finish {} => {
                self.finish_now();
                Ok(())
            }
        }
    }

    /// 問いを出す(基礎の課題だけ)
    fn ask_question(&mut self, index: usize) -> Result<(), SimError> {
        let tick = self.tick();
        let shown = self.shown();
        match self
            .questions
            .ask(&self.scenario.questions, index, &shown, self.seed, tick)?
        {
            Asked::Asked { choices } => self.events.push(Event::QuestionAsked {
                tick,
                index,
                choices,
            }),
            Asked::NeedsMeasurement { needs } => self
                .events
                .push(Event::QuestionNeedsMeasurement { tick, index, needs }),
        }
        Ok(())
    }

    /// いまの刻みの表示の値(整数に丸めたもの)。計算の問いの正解は、この値から決まる
    fn shown(&self) -> Shown {
        let cmh2o = |ccm: i32| crate::units::div_round(ccm.into(), 100);
        let settings = self.machine.settings();
        let last = self.machine.last_breath();
        let measured = self.machine.measured();
        let human = !self.test_lung();
        let pbw_dkg = i64::from(self.scenario.pbw_g()) / 100;
        // 男女の式の差は 4.5 kg
        let other_dkg = match self.scenario.patient.sex {
            Some(crate::scenario::Sex::Male) => pbw_dkg - 45,
            _ => pbw_dkg + 45,
        };
        Shown {
            vt_ml: last.map(|breath| i64::from(breath.vte_ml)),
            peak_cmh2o: last.map(|breath| cmh2o(breath.peak_ccm)),
            rate_bpm: self
                .machine
                .trend(self.clock)
                .map(|trend| i64::from(trend.rate_total_bpm)),
            set_peep_cmh2o: cmh2o(settings.peep_ccm),
            pplat_cmh2o: measured.pplat_ccm.map(cmh2o),
            total_peep_cmh2o: measured.total_peep_ccm.map(cmh2o),
            // 量規定の流量の相は吸気時間(ポーズは、その後に足す。machine/volume.rs)。画面の `settings_flow_lpm` と同じ値
            flow_lpm: settings.square_flow_lpm(),
            pbw_dkg: human.then_some(pbw_dkg),
            pbw_other_sex_dkg: human.then_some(other_dkg),
            gas: self.records.blood_gases.last().map(|record| ShownGas {
                pao2_mmhg: crate::units::div_round(record.pao2_dmmhg.into(), 10),
                paco2_mmhg: crate::units::div_round(record.paco2_dmmhg.into(), 10),
                fio2_pct: record.fio2_pct.into(),
                sao2_pct: crate::units::div_round(record.sao2_permil.into(), 10),
            }),
            leak_hold: self
                .tracker
                .last_leak_hold
                .map(|hold| (i64::from(hold.delivered_ml), cmh2o(hold.pplat_ccm))),
        }
    }

    /// 所見を答える(症例だけ・1 回だけ)
    fn answer_findings(&mut self, findings: &Findings) -> Result<(), SimError> {
        if self.scenario.debrief.findings.is_none() {
            return reject("所見を答えるのは、症例(kind が case)だけです");
        }
        if self.tracker.findings_answer.is_some() {
            return reject("所見は 1 回だけ答えられます");
        }
        findings.check_shape().map_err(SimError::Command)?;
        let tick = self.tick();
        self.tracker.findings_answer = Some(FindingsAnswer {
            tick,
            findings: findings.clone(),
        });
        self.events.push(Event::FindingsAnswered { tick });
        Ok(())
    }

    fn finish_now(&mut self) {
        let tick = self.tick();
        // 先読みが値を出せなかった(数値の異常など)ときは、終える前の「無い」と分けて印を残す
        let projection = self.project_settled(None);
        let track = &mut self.tracker.gas;
        match projection {
            Some(settled) => {
                track.settled_paco2_dmmhg = settled.paco2_dmmhg;
                track.settled_ph_milli = settled.ph_milli;
                track.settled_spo2_permil = Some(settled.spo2_permil);
            }
            None => track.settled_failed = true,
        }
        self.finished_tick = Some(tick);
        self.events.push(Event::Finished { tick });
    }

    /// 先読みの写しを作る。まだ起きていない出来事は起こさない。`reseed` があれば、写しの努力の乱数を引き直す(テスト用)
    fn projection_copy(&self, reseed: Option<u64>) -> Sim {
        let mut sim = self.clone();
        sim.incidents.freeze_pending();
        sim.log.clear();
        sim.wave.clear();
        sim.events.clear();
        sim.checkpoints.clear();
        if let Some(seed) = reseed {
            sim.rng = Rng::new(seed);
        }
        sim
    }

    /// 先読みの写しを 1 刻み進める(波形・出来事・チェックポイントは捨てる)
    fn advance_quiet(&mut self) -> Option<()> {
        self.advance_one().ok()?;
        if self.clock.is_multiple_of(PROJECTION_CHUNK) {
            self.wave.clear();
            self.events.clear();
            self.checkpoints.clear();
        }
        Some(())
    }

    /// 機械の呼吸の区切りを `marks` 個進める(長くても `WINDOW_MAX_MS`)。進めた刻みの数を返す
    fn advance_marks(&mut self, marks: u32) -> Option<u64> {
        let mut seen = 0;
        let mut ticks = 0;
        while seen < marks && ticks < WINDOW_MAX_MS {
            let before = self.cycle_marks;
            self.advance_quiet()?;
            ticks += 1;
            if self.cycle_marks != before {
                seen += 1;
            }
        }
        Some(ticks)
    }

    /// 大きな刻みにできない(1 ms で流し続ける)状態か: 機器の外の操作・100 % 酸素・ramp の途中の出来事・
    /// ホールドと P0.1・回路が外れている
    fn needs_fine(&self) -> bool {
        self.bedside.running.is_some()
            || self.bedside.o2_boost_left_ms(self.clock).is_some()
            || self.incidents.ramping(self.clock)
            || self.machine.maneuver().is_some()
            || self.plant.is_disconnected()
    }

    /// 駆動と回数に使う駆動(いまの駆動の入力から)。努力の無い症例は無い
    fn drives_now(&self) -> Option<(f64, f64)> {
        let patient = self.patient.as_ref()?;
        Some(patient.drives(
            self.state.paco2d_mmhg,
            self.state.spo2_ratio,
            self.state.aerated_ratio,
        ))
    }

    /// 区間を 1 ms で流す。機械の呼吸の区切りで終わり、`WINDOW_MIN_MS` 以上・周期 2 つ以上・努力のある症例は努力 6 回以上
    /// (長くても `WINDOW_MAX_MS`)
    fn run_window(&mut self, min_ms: u64) -> Option<WindowRun> {
        let needs_efforts = self
            .patient
            .as_ref()
            .is_some_and(|patient| patient.last_effort_start().is_some());
        let (marks0, efforts0) = (self.cycle_marks, self.effort_starts);
        let (backup0, entries0) = (self.machine.in_backup(), self.tracker.backup_entries);
        let mut fine = self.needs_fine();
        self.gas.as_mut()?.start_window();
        let (mut ticks, mut drive_sum, mut aerated_sum) = (0_u64, 0.0, 0.0);
        loop {
            let before = self.cycle_marks;
            self.advance_quiet()?;
            ticks += 1;
            drive_sum += self.state.drive;
            aerated_sum += self.state.aerated_ratio;
            fine |= self.needs_fine();
            if ticks >= WINDOW_MAX_MS {
                break;
            }
            if self.cycle_marks != before
                && ticks >= min_ms
                && self.cycle_marks.wrapping_sub(marks0) >= WINDOW_MIN_CYCLES
                && (!needs_efforts
                    || self.effort_starts.wrapping_sub(efforts0) >= WINDOW_MIN_EFFORTS)
            {
                break;
            }
        }
        let window = self.gas.as_mut()?.take_window()?;
        let drive = drive_sum / ticks as f64;
        let rate_drive = match &self.patient {
            Some(patient) => patient.rate_drive(drive, aerated_sum / ticks as f64),
            None => drive,
        };
        let representative = !fine
            && !window.long_exhale
            && self.machine.in_backup() == backup0
            && self.tracker.backup_entries == entries0;
        Some(WindowRun {
            window,
            drive,
            rate_drive,
            efforts: self.effort_starts.wrapping_sub(efforts0),
            representative,
        })
    }

    /// ガス交換の駆動が見る PaCO2 を、駆動の入力へ写す(テストで固定している間は写さない)
    fn copy_drive_inputs(&mut self) {
        if let Some(gas) = &self.gas
            && !self.drive_pinned
        {
            self.state.paco2d_mmhg = gas.state.paco2d_mmhg;
        }
    }

    /// ゆっくり動く量だけを `SLOW_STEP_MS` 進め、駆動が見る値を写す。
    /// 進めた後の状態が有限でなければ(数値の異常)無い(先読みの失敗)
    fn advance_slow(&mut self, inputs: &SlowInputs) -> Option<()> {
        let fio2 = self.effective_fio2(self.clock);
        let vco2_ratio = self.vco2_ratio();
        let gas = self.gas.as_mut()?;
        let reading = gas.advance_slow(inputs, &self.plant.lung, &self.state, fio2, vco2_ratio);
        gas.state.check_finite().ok()?;
        if !self.drive_pinned {
            self.state.paco2d_mmhg = gas.state.paco2d_mmhg;
            self.state.spo2_ratio = gas.state.spo2_ratio;
            self.state.aerated_ratio = gas::aerated_mean(&self.plant.lung, &reading.aerated);
        }
        Some(())
    }

    /// 区間の値(大きな刻みの入力と駆動)
    fn sample_of(&self, run: &WindowRun) -> Option<Sample> {
        Some(Sample {
            drive: run.drive,
            rate_drive: run.rate_drive,
            inputs: self
                .gas
                .as_ref()?
                .slow_inputs(&run.window, &self.plant.lung),
        })
    }

    /// 駆動を変えた区間: 写しの駆動の入力を固定して駆動を `base_drive` から離し、つなぎの後に区間を流す。
    /// 換気などの駆動への傾きを測るため(写しは捨てる)。流した刻みの数も返す
    fn probe_sample(&self, base_drive: f64) -> Option<(Sample, u64)> {
        let patient = self.patient.as_ref()?;
        let delta = PROBE_MIN.max(PROBE_RATIO * base_drive);
        let silent = drive::D_SILENT_E4 as f64 / 10_000.0;
        let target = if base_drive + delta < patient.max_drive() {
            base_drive + delta
        } else {
            base_drive - delta
        };
        if target <= silent + REDRIVE_MIN {
            return None;
        }
        let paco2d = patient.paco2d_for_drive(target, self.state.spo2_ratio)?;
        let mut probe = self.clone();
        probe.drive_pinned = true;
        probe.state.paco2d_mmhg = paco2d;
        let lead = probe.advance_marks(LEAD_IN_MARKS)?;
        let run = probe.run_window(WINDOW_MIN_MS)?;
        let ticks = lead + run.window.ticks_ms;
        if !run.representative {
            return None;
        }
        Some((probe.sample_of(&run)?, ticks))
    }

    /// 努力が出ていて、駆動がガス交換から決まる(流し直しが要る)か
    fn drive_follows_gas(&self) -> bool {
        !self.drive_pinned
            && self
                .patient
                .as_ref()
                .is_some_and(|patient| patient.last_effort_start().is_some())
    }

    /// 最後の区間から、採点の値を出す
    fn settled_from(&self, run: &WindowRun, windows: u32, fine_ticks: u64) -> Option<Projection> {
        let gas = self.gas.as_ref()?;
        let window = &run.window;
        let va_mlpm = window.alveolar_ventilation_mlpm();
        let vco2_mlpm = gas.params.vco2_mlpm * self.vco2_ratio();
        let paco2 = (va_mlpm >= 1.0).then(|| gas::K_863 * vco2_mlpm / va_mlpm);
        let ph = paco2.map(|paco2| {
            acid_base::ph(paco2, acid_base::hco3_mmol(paco2, gas.params.hco3_40_mmol))
        });
        let spo2 = window.mean_spo2().unwrap_or(gas.state.spo2_ratio);
        Some(Projection {
            paco2_dmmhg: paco2.map(|value| to_int(value * 10.0)),
            ph_milli: ph.map(|value| to_int(value * 1000.0)),
            spo2_permil: to_int(spo2 * 1000.0),
            window_ms: window.ticks_ms,
            window_efforts: run.efforts,
            window_drive: run.drive,
            windows,
            fine_ticks,
        })
    }

    /// 終えたときの先読み(オーナー決定 2026-12-13): 同じ設定のまま `PROJECTION_TICKS` 先へ進め、最後の区間の平均から
    /// 採点の PaCO2・pH・SpO2 を出す。代表の区間を 1 ms で流し、その後はゆっくり動く量だけを大きな刻み(1 秒)で進める。
    ///
    /// 努力のある症例は、換気が駆動で変わり、駆動は PaCO2 で変わる(輪の利得が 1 を越える)ので、区間の値に固定したまま
    /// 進めると、落ち着く先がずれる。そこで、駆動を変えた区間をもう 1 つ流し、2 つの区間の間を駆動について直線で
    /// 内挿した入力で進める。駆動が確かめた範囲から閾値を越えて出たら、つなぎの後に区間を流し直す。
    /// 写しは捨てるので、この Sim の状態・乱数・記録は変わらない
    fn project_settled(&self, reseed: Option<u64>) -> Option<Projection> {
        self.gas.as_ref()?;
        let mut sim = self.projection_copy(reseed);
        let (mut elapsed_ms, mut fine_ticks, mut windows) = (0_u64, 0_u64, 0_u32);
        let mut samples: Vec<Sample> = Vec::new();
        // 最初の区間は、プレイの状態から続くので、機械の呼吸の区切りにそろえるだけ
        let mut lead_marks = 1;
        let mut after_slow = false;
        while elapsed_ms < PROJECTION_TICKS {
            if sim.needs_fine() {
                for _ in 0..SLOW_STEP_MS {
                    sim.advance_quiet()?;
                }
                elapsed_ms += SLOW_STEP_MS;
                fine_ticks += SLOW_STEP_MS;
                samples.clear();
                lead_marks = 1;
                after_slow = false;
                continue;
            }
            let lead_ms = sim.advance_marks(lead_marks)?;
            let run = sim.run_window(WINDOW_MIN_MS)?;
            elapsed_ms += lead_ms + run.window.ticks_ms;
            fine_ticks += lead_ms + run.window.ticks_ms;
            windows += 1;
            after_slow = false;
            lead_marks = 1;
            if !run.representative {
                samples.clear();
                continue;
            }
            let base = sim.sample_of(&run)?;
            let mut other = None;
            if sim.drive_follows_gas() {
                // 内挿の相手: 駆動が PAIR_MIN 以上離れた区間のうち、いちばん近いもの。無ければ駆動を変えた区間を流す。
                // 試しの区間も、実際の駆動の差が PAIR_MIN に届かなければ(傾きを測れず、内挿の分母が 0 に近い)使わず、
                // 1 つの区間の値で進める(駆動が範囲を出たら、`left` で取り直す)
                other = samples
                    .iter()
                    .filter(|sample| (sample.drive - base.drive).abs() >= PAIR_MIN)
                    .min_by(|a, b| {
                        (a.drive - base.drive)
                            .abs()
                            .total_cmp(&(b.drive - base.drive).abs())
                    })
                    .copied();
                if other.is_none()
                    && let Some((probe, probe_ticks)) = sim.probe_sample(base.drive)
                {
                    fine_ticks += probe_ticks;
                    windows += 1;
                    if (probe.drive - base.drive).abs() >= PAIR_MIN {
                        other = Some(probe);
                    }
                }
            }
            samples.push(base);
            let model = DriveModel { base, other };
            // 大きな刻みは区間の平均の値から進め、力学を動かし直す前に、止めた所の位相のぶんを戻す
            let gas = sim.gas.as_mut()?;
            let offsets = gas.phase_offsets(&run.window);
            gas.shift_phase(&offsets, -1.0);
            while elapsed_ms < PROJECTION_TICKS {
                let drive = sim.drives_now().map_or(base.drive, |(d, _)| d);
                sim.advance_slow(&model.inputs_at(drive))?;
                elapsed_ms += SLOW_STEP_MS;
                after_slow = true;
                if !sim.drive_pinned
                    && let Some((drive, rate_drive)) = sim.drives_now()
                    && model.left(drive, rate_drive)
                {
                    break;
                }
            }
            sim.gas.as_mut()?.shift_phase(&offsets, 1.0);
            sim.copy_drive_inputs();
            lead_marks = LEAD_IN_MARKS;
        }
        // 最後の区間: 大きな刻みの後は、つなぎを流してから。区間の直後なら、そのまま続ける
        let lead_ms = sim.advance_marks(if after_slow { LEAD_IN_MARKS } else { 0 })?;
        let run = sim.run_window(FINAL_WINDOW_MIN_MS)?;
        fine_ticks += lead_ms + run.window.ticks_ms;
        sim.settled_from(&run, windows, fine_ticks)
    }

    /// 1 ms だけで `PROJECTION_TICKS` 進め、同じ定義(最後の区間の平均)で採点の値を出す(簡素な先読みの確かめ用)
    fn project_settled_reference(&self, reseed: Option<u64>) -> Option<Projection> {
        self.gas.as_ref()?;
        let mut sim = self.projection_copy(reseed);
        for _ in 0..PROJECTION_TICKS {
            sim.advance_quiet()?;
        }
        let ticks = sim.advance_marks(1)?;
        let run = sim.run_window(FINAL_WINDOW_MIN_MS)?;
        sim.settled_from(&run, 0, PROJECTION_TICKS + ticks + run.window.ticks_ms)
    }

    fn test_lung(&self) -> bool {
        self.scenario.patient.kind == PatientKind::TestLung
    }

    fn require_patient(&self, what: &str) -> Result<(), SimError> {
        if self.test_lung() {
            return reject(&format!("テスト肺では{what}はできません"));
        }
        Ok(())
    }

    fn require_test_lung(&self, what: &str) -> Result<(), SimError> {
        if !self.test_lung() {
            return reject(&format!("{what}のは、始業点検(テスト肺)だけです"));
        }
        Ok(())
    }

    fn check_site(&self, site: Site) -> Result<(), SimError> {
        if self.test_lung() && site.on_patient() {
            return reject("テスト肺には、その箇所がありません");
        }
        let masked = self.scenario.mask.is_some();
        // マスクは NPPV だけ。NPPV にはチューブ(カフ・固定の位置)・呼気の枝・呼気の側のフィルターが無い
        if (site == Site::Mask && !masked && !self.test_lung())
            || (masked
                && matches!(
                    site,
                    Site::CuffPilot | Site::TubeDepth | Site::ExpLimb | Site::ExpFilter
                ))
        {
            return reject("この症例には、その箇所がありません");
        }
        Ok(())
    }

    /// 時間のかかる操作を始める(同時に 1 つだけ)
    fn start_running(&mut self, action: Action) -> Result<(), SimError> {
        if self.bedside.running.is_some() {
            return reject("ほかの操作(吸引・診察・点検・直す)の途中です");
        }
        self.bedside.running = Some(Running {
            action,
            start_clock: self.clock,
            done_clock: self.clock + action.duration_ms(),
            inflow_mlpm_ms: [0; 2],
        });
        self.bedside.record(self.tick(), action);
        Ok(())
    }

    /// 報告(すぐ)。緊張性気胸・片肺挿管を正しく報告したら、そこで終える
    fn report(&mut self, finding: Finding, side: Option<Side>) -> Result<(), SimError> {
        match (finding, side) {
            (Finding::TensionPneumothorax, None) => {
                return reject("緊張性気胸は、側(side)も報告してください");
            }
            (Finding::TensionPneumothorax, Some(_)) | (_, None) => {}
            (_, Some(_)) => return reject("側(side)を書けるのは、緊張性気胸だけです"),
        }
        let tick = self.tick();
        self.bedside.reports.push(ReportRecord {
            tick,
            finding,
            side,
        });
        self.bedside.record(tick, Action::Report);
        let clock = self.clock;
        let mut ends = false;
        for incident in &mut self.incidents.list {
            if incident.started() && report_matches(&incident.config.change, finding, side) {
                incident.reported_clock.get_or_insert(clock);
                ends |= matches!(
                    incident.config.change,
                    Change::TensionPneumothorax { .. } | Change::MainstemIntubation { .. }
                );
            }
        }
        if ends {
            self.finish_now();
        }
        Ok(())
    }

    /// 機器の外の操作を進める(刻みの始め)。吸引でつなぐ刻みに、痰が取れる
    fn advance_bedside(&mut self, clock: u64) {
        if let Some(running) = self.bedside.running
            && running.action == Action::Suction
            && clock == running.start_clock + SUCTION_CLOSE_AT_MS
        {
            self.incidents.suction(clock);
        }
    }

    /// 時間のかかる操作が終わったら、結果を出す(刻みの終わり。`clock` は進めた後の刻み)。
    /// 結果の刻みは `done_tick` と同じなので、画面は `done_tick` まで早送りすれば結果を受け取れる
    fn complete_bedside(&mut self, clock: u64) {
        let Some(running) = self.bedside.running else {
            return;
        };
        if clock < running.done_clock {
            return;
        }
        let tick = clock.saturating_sub(self.start_clock);
        let window_ms = running.done_clock - running.start_clock;
        let weights: Vec<f64> = self.plant.lung.compartments.iter().map(|c| c.w).collect();
        let result = match running.action {
            Action::Suction => {
                let sucked = self.incidents.list.iter().any(|incident| {
                    matches!(incident.config.change, Change::Secretions { .. })
                        && incident.resolved_clock
                            == Some(running.start_clock + SUCTION_CLOSE_AT_MS)
                });
                BedsideResult::Suction {
                    tick,
                    secretion: if sucked {
                        SuctionYield::Moderate
                    } else {
                        SuctionYield::None
                    },
                }
            }
            Action::Examine {
                exam: Exam::Auscultation,
            } => {
                let (right, left) = side_grades(&weights, &running.inflow_mlpm_ms, window_ms);
                let air = self.pleural_air_permil();
                let right = right.max(pneumothorax_sound_grade(air[0]));
                let left = left.max(pneumothorax_sound_grade(air[1]));
                let secretions = self
                    .incidents
                    .active_changes()
                    .any(|change| matches!(change, Change::Secretions { .. }));
                let conductance: f64 = self
                    .plant
                    .lung
                    .compartments
                    .iter()
                    .map(|c| 1.0 / c.airway.rex_cpls)
                    .sum();
                let added = if secretions {
                    AddedSound::CoarseCrackles
                } else if 1.0 / conductance >= WHEEZE_REX_CPLS {
                    AddedSound::Wheeze
                } else {
                    AddedSound::None
                };
                BedsideResult::Auscultation {
                    tick,
                    right: breath_sound(right),
                    left: breath_sound(left),
                    added,
                }
            }
            Action::Examine {
                exam: Exam::ChestMotion,
            } => {
                let (right, left) = side_grades(&weights, &running.inflow_mlpm_ms, window_ms);
                let air = self.pleural_air_permil();
                let right = right.max(pneumothorax_motion_grade(air[0]));
                let left = left.max(pneumothorax_motion_grade(air[1]));
                let rise = self.plant.lung.pleural_air_cmh2o(&self.state.vpx_l);
                BedsideResult::ChestMotion {
                    tick,
                    right: motion(right),
                    left: motion(left),
                    trachea: trachea(rise),
                }
            }
            Action::Inspect { site } => {
                let (status, value, reference) = self.inspect_site(site);
                let abnormal = match status {
                    Status::Normal => false,
                    Status::Value => match site {
                        Site::CuffPilot => value.is_some_and(|ccm| ccm < LOW_CUFF_CCM as i32),
                        _ => value != reference,
                    },
                    _ => true,
                };
                self.tracker.inspections.push((tick, site, abnormal));
                if abnormal {
                    for incident in &mut self.incidents.list {
                        if incident.active() && incident.config.change.fix_site() == Some(site) {
                            incident.found_clock.get_or_insert(clock);
                        }
                    }
                }
                BedsideResult::Inspect {
                    tick,
                    site,
                    status,
                    value,
                    reference,
                }
            }
            Action::Fix { site } => {
                let has_static_cuff = self
                    .scenario
                    .tube
                    .as_ref()
                    .is_some_and(|tube| tube.cuff_leak.is_some());
                let has_static_circuit = self.scenario.circuit.leak.is_some();
                let changed = self
                    .incidents
                    .fix(clock, site, has_static_cuff, has_static_circuit);
                BedsideResult::Fix {
                    tick,
                    site,
                    changed,
                }
            }
            // すぐ終わる操作は、ここに来ない
            _ => return,
        };
        self.bedside.complete(tick, result);
        self.events.push(Event::BedsideResult { tick, result });
    }

    /// 左右の胸腔の空気の割合 `Vpx_i ÷ (w_i × FRC)`(千分率。右・左)。1 区画の肺は、左右とも同じ値
    fn pleural_air_permil(&self) -> [i64; 2] {
        let lung = &self.plant.lung;
        let ratio = |index: usize| -> i64 {
            let Some(compartment) = lung.compartments.get(index) else {
                return 0;
            };
            let relaxed_l = compartment.w * lung.frc_l;
            if relaxed_l <= 0.0 {
                return 0;
            }
            crate::units::round_i64(self.state.vpx_l[index] / relaxed_l * 1000.0)
        };
        if lung.compartments.len() == 1 {
            return [ratio(0), ratio(0)];
        }
        [ratio(0), ratio(1)]
    }

    /// 点検した箇所の状態(いま起きている出来事と、症例に書いた静的なリークから)
    fn inspect_site(&self, site: Site) -> (Status, Option<i32>, Option<i32>) {
        let changes: Vec<&Change> = self.incidents.active_changes().collect();
        let leak_at = |at: Site| {
            changes
                .iter()
                .any(|change| matches!(change, Change::CircuitLeak { site, .. } if *site == at))
                || self.incidents.static_circuit_leaking() == Some(at)
        };
        let water_at = |at: Site| {
            changes
                .iter()
                .any(|change| matches!(change, Change::CircuitWater { site, .. } if *site == at))
        };
        let any = |pred: &dyn Fn(&Change) -> bool| changes.iter().any(|change| pred(change));
        let to_i32 = |value: u32| i32::try_from(value).unwrap_or(i32::MAX);
        let status = match site {
            Site::InspLimb | Site::ExpLimb => {
                if leak_at(site) {
                    Status::Loose
                } else if water_at(site) {
                    Status::Water
                } else {
                    Status::Normal
                }
            }
            Site::WaterTrap => {
                if leak_at(site) {
                    Status::Loose
                } else if water_at(site) {
                    Status::WaterFull
                } else {
                    Status::Normal
                }
            }
            Site::Humidifier => {
                if any(&|c| {
                    matches!(
                        c,
                        Change::HmeClog {
                            with_heated: true,
                            ..
                        }
                    )
                }) {
                    Status::HmeOnHeated
                } else if any(&|c| matches!(c, Change::Misconnection { .. })) {
                    Status::Misconnected
                } else if any(&|c| matches!(c, Change::HmeClog { .. })) {
                    Status::Clogged
                } else if leak_at(site) {
                    Status::Loose
                } else {
                    Status::Normal
                }
            }
            Site::ExpFilter => {
                if any(&|c| matches!(c, Change::FilterClog { .. })) {
                    Status::Clogged
                } else {
                    Status::Normal
                }
            }
            Site::YPiece => {
                if any(&|c| matches!(c, Change::Disconnection {})) {
                    Status::Open
                } else if leak_at(site) {
                    Status::Loose
                } else {
                    Status::Normal
                }
            }
            Site::CuffPilot => {
                let Some(tube) = &self.scenario.tube else {
                    return (Status::Normal, None, None);
                };
                let cuff_ccm = match self.incidents.leaking_cuff_ccm() {
                    Some(ccm) => ccm,
                    // 症例に書いたカフ漏れを直した後は、ふつうのカフ圧
                    None if tube.cuff_leak.is_some() && !self.incidents.static_cuff_leaking() => {
                        tube.cuff_ccm.max(NORMAL_CUFF_CCM)
                    }
                    None => tube.cuff_ccm,
                };
                return (Status::Value, Some(to_i32(cuff_ccm)), None);
            }
            Site::TubeDepth => {
                let Some(tube) = &self.scenario.tube else {
                    return (Status::Normal, None, None);
                };
                let depth = to_i32(tube.depth_mm);
                let advance = to_i32(self.incidents.tube_advance_mm());
                return (Status::Value, Some(depth + advance), Some(depth));
            }
            Site::Mask => {
                if any(&|c| matches!(c, Change::MaskLeak { .. })) {
                    Status::Displaced
                } else {
                    Status::Normal
                }
            }
            // 停電は、非常用でない(白い)コンセントにつながっていることが分かる。配管の外れは「外れている」
            Site::GasSupply => {
                if self.incidents.power_failure().is_some() {
                    Status::NonEmergencyOutlet
                } else if self.incidents.o2_supply_lost() {
                    Status::Open
                } else {
                    Status::Normal
                }
            }
        };
        (status, None, None)
    }

    pub fn view(&self) -> View {
        let alarms = self.machine.alarms();
        View {
            tick: self.tick(),
            finished: self.finished_tick.is_some(),
            phase: self.machine.phase(),
            settings: self.machine.settings().clone(),
            alarm_limits: self.machine.limits().clone(),
            pbw_g: self.scenario.pbw_g(),
            last_breath: self.machine.last_breath(),
            trend: self.machine.trend(self.clock),
            backup: self.machine.in_backup(),
            alarm_status: alarms
                .iter()
                .map(|&alarm| AlarmStatus {
                    alarm,
                    priority: alarm.priority(),
                })
                .collect(),
            alarms,
            silence_left_ms: self.machine.silence_left_ms(self.clock),
            maneuver: self.machine.maneuver(),
            measured: self.machine.measured(),
            settings_flow_lpm: self.machine.settings().square_flow_lpm(),
            regulated_ccm: self.machine.regulated_ccm(),
            power: self.power_state(),
            battery_left_ms: self.battery_left_ms(self.clock),
            fio2_delivered_pct: u32::try_from(to_int(self.effective_fio2(self.clock) * 100.0))
                .unwrap_or(21),
            inspect_sites: Site::ALL
                .into_iter()
                .filter(|&site| self.check_site(site).is_ok())
                .collect(),
            visible: crate::visible::visible(&self.incidents, self.clock),
            bedside: self.bedside.running.map(|running| BedsideProgress {
                action: running.action,
                started_tick: running.start_clock.saturating_sub(self.start_clock),
                done_tick: running.done_clock.saturating_sub(self.start_clock),
            }),
            bedside_results: self.bedside.results.clone(),
            o2_boost_left_ms: self.bedside.o2_boost_left_ms(self.clock),
            y_occluded: self.bedside.y_occluded,
            circuit_connected: !self.bedside.circuit_open,
            etco2_dmmhg: self.gas.as_ref().and_then(Gas::etco2_dmmhg),
            monitor: self.gas.as_ref().map(|gas| {
                let track = &self.tracker.gas;
                let (sbp_mmhg, dbp_mmhg) = gas
                    .params
                    .circulation
                    .systolic_diastolic(track.map_mmhg, track.hr_bpm);
                MonitorView {
                    spo2_permil: gas.spo2_permil(),
                    map_mmhg: track.map_mmhg,
                    sbp_mmhg,
                    dbp_mmhg,
                    hr_bpm: track.hr_bpm,
                }
            }),
            patient: self.patient_view(),
            blood_gases: self.records.blood_gases.clone(),
            chest_xrays: self.records.xray_summaries(),
            abg_done_tick: self
                .records
                .abg_done_clock()
                .map(|clock| clock.saturating_sub(self.start_clock)),
            xray_done_tick: self
                .records
                .xray_done_clock()
                .map(|clock| clock.saturating_sub(self.start_clock)),
            questions: self.questions.view(&self.scenario.questions),
        }
    }

    pub fn metrics(&self) -> Metrics {
        let tracker = &self.tracker;
        let counts = self.asynchrony.counts();
        let count = |kind: AlarmKind| tracker.alarm_count[kind.index()];
        let ms = |kind: AlarmKind| tracker.alarm_ms[kind.index()];
        Metrics {
            final_settings: self.machine.settings().clone(),
            settings_changes: tracker.settings_changes,
            breaths: tracker.breaths,
            spontaneous_breaths: tracker.spontaneous_breaths,
            pressure_limit_breaths: tracker.pressure_limit_breaths,
            max_peak_ccm: tracker.max_peak_ccm,
            rsbi: self.machine.trend(self.clock).and_then(|trend| trend.rsbi),
            aprv_release_end_pct: self.aprv_release_end_pct(),
            nppv_patient_leak_mlpm: self.nppv_patient_leak_mlpm(),
            sync: SyncMetrics {
                ineffective_efforts: counts.ineffective_efforts,
                double_triggers: counts.double_triggers,
                auto_triggers: counts.auto_triggers,
                early_cycles: counts.early_cycles,
                late_cycles: counts.late_cycles,
                flow_starvations: counts.flow_starvations,
                machine_breaths: counts.machine_breaths,
                index_permil: counts.index_permil(),
                last_index_permil: self.asynchrony.last_index_permil(),
                backup_entries: tracker.backup_entries,
            },
            alarms: AlarmMetrics {
                paw_high_count: count(AlarmKind::PawHigh),
                paw_high_ms: ms(AlarmKind::PawHigh),
                paw_low_count: count(AlarmKind::PawLow),
                paw_low_ms: ms(AlarmKind::PawLow),
                mv_high_count: count(AlarmKind::MvHigh),
                mv_high_ms: ms(AlarmKind::MvHigh),
                mv_low_count: count(AlarmKind::MvLow),
                mv_low_ms: ms(AlarmKind::MvLow),
                apnea_count: count(AlarmKind::Apnea),
                apnea_ms: ms(AlarmKind::Apnea),
                vt_high_count: count(AlarmKind::VtHigh),
                vt_high_ms: ms(AlarmKind::VtHigh),
                vt_low_count: count(AlarmKind::VtLow),
                vt_low_ms: ms(AlarmKind::VtLow),
                rate_high_count: count(AlarmKind::RateHigh),
                rate_high_ms: ms(AlarmKind::RateHigh),
                spo2_low_count: count(AlarmKind::Spo2Low),
                spo2_low_ms: ms(AlarmKind::Spo2Low),
                etco2_high_count: count(AlarmKind::Etco2High),
                etco2_high_ms: ms(AlarmKind::Etco2High),
                etco2_low_count: count(AlarmKind::Etco2Low),
                etco2_low_ms: ms(AlarmKind::Etco2Low),
                hr_high_count: count(AlarmKind::HrHigh),
                hr_high_ms: ms(AlarmKind::HrHigh),
                hr_low_count: count(AlarmKind::HrLow),
                hr_low_ms: ms(AlarmKind::HrLow),
                abp_high_count: count(AlarmKind::AbpHigh),
                abp_high_ms: ms(AlarmKind::AbpHigh),
                abp_low_count: count(AlarmKind::AbpLow),
                abp_low_ms: ms(AlarmKind::AbpLow),
                limit_changes: u32::try_from(tracker.limit_change_ticks.len()).unwrap_or(u32::MAX),
                limit_change_ticks: tracker.limit_change_ticks.clone(),
                silences: tracker.silences,
            },
            protection: self.protection.metrics(),
            measured: MeasuredMetrics {
                last: self.machine.measured(),
                insp_hold_ticks: tracker.insp_hold_ticks.clone(),
                exp_hold_ticks: tracker.exp_hold_ticks.clone(),
                p01_ticks: tracker.p01_ticks.clone(),
            },
            bedside: self
                .bedside
                .metrics(tracker.suction_alarm_count, tracker.suction_alarm_ms),
            gas: self.gas_metrics(),
            exams: self.records.metrics(),
            incidents: self.finished_tick.map(|_| self.incident_debrief()),
            findings: self.scenario.debrief.findings.as_ref().map(|truth| {
                FindingsMetrics::new(
                    tracker.findings_answer.as_ref(),
                    truth,
                    self.finished_tick.is_some(),
                )
            }),
            questions: self
                .questions
                .metrics(&self.scenario.questions, self.finished_tick.is_some()),
            finished_tick: self.finished_tick,
            wait_ms: self.wait_ms(),
        }
    }

    /// APRV の低圧相の終わりの流量の割合(最後の 60 秒の平均。%)
    fn aprv_release_end_pct(&self) -> Option<u32> {
        let recent: Vec<u32> = self
            .tracker
            .releases
            .iter()
            .filter(|&&(clock, _)| clock + LAST_WINDOW_MS > self.clock)
            .map(|&(_, pct)| pct)
            .collect();
        if recent.is_empty() {
            return None;
        }
        let sum: i64 = recent.iter().map(|&pct| i64::from(pct)).sum();
        u32::try_from(crate::units::div_round(sum, recent.len() as i64)).ok()
    }

    /// 患者の様子(テスト肺は無い)
    fn patient_view(&self) -> Option<PatientView> {
        let gas = self.gas.as_ref()?;
        let track = &self.tracker.gas;
        let last_effort_ccm = self.patient.as_ref().and_then(|patient| {
            let start = patient.last_effort_start()?;
            appearance::effort_is_recent(start, self.clock)
                .then(|| to_int(self.state.pk_cmh2o * 100.0))
        });
        Some(appearance::appearance(&AppearanceInput {
            interface: if self.scenario.mask.is_some() {
                Interface::Mask
            } else {
                Interface::Tube
            },
            sigma_permil: self.patient.as_ref().map(Patient::sigma_permil),
            last_effort_ccm,
            drive_e4: crate::patient::drive::drive_e4(self.state.drive),
            asynchrony_permil: self.asynchrony.last_index_permil(),
            spo2_permil: gas.spo2_permil(),
            paco2_dmmhg: track.paco2_dmmhg,
            map_mmhg: track.map_mmhg,
            patient_leak_mlpm: self.nppv_patient_leak_mlpm(),
        }))
    }

    fn nppv_patient_leak_mlpm(&self) -> Option<i32> {
        let recent: Vec<i64> = self
            .tracker
            .patient_leaks
            .iter()
            .filter(|&&(clock, _)| clock + LAST_WINDOW_MS > self.clock)
            .map(|&(_, mlpm)| i64::from(mlpm))
            .collect();
        if recent.is_empty() {
            return None;
        }
        let sum: i64 = recent.iter().sum();
        i32::try_from(crate::units::div_round(sum, recent.len() as i64)).ok()
    }

    /// ガス交換と循環の指標
    fn gas_metrics(&self) -> Option<GasMetrics> {
        let gas = self.gas.as_ref()?;
        let track = &self.tracker.gas;
        let vco2_ratio = self.vco2_ratio();
        let steady_paco2 = gas.steady_paco2_mmhg(vco2_ratio);
        let steady_ph = steady_paco2.map(|paco2| {
            acid_base::ph(paco2, acid_base::hco3_mmol(paco2, gas.params.hco3_40_mmol))
        });
        Some(GasMetrics {
            last_ph_milli: track.ph_milli,
            last_paco2_dmmhg: track.paco2_dmmhg,
            last_pao2_dmmhg: track.pao2_dmmhg,
            last_spo2_permil: gas.spo2_permil(),
            last_fio2_pct: u32::try_from(to_int(self.effective_fio2(self.clock) * 100.0))
                .unwrap_or(21),
            last_map_mmhg: track.map_mmhg,
            min_spo2_permil: track.min_spo2_permil,
            min_ph_milli: track.min_ph_milli,
            min_map_mmhg: track.min_map_mmhg,
            spo2_below_88_ms: track.spo2_below_88_ms,
            ph_below_720_ms: track.ph_below_720_ms,
            map_below_65_ms: track.map_below_65_ms,
            alveolar_ventilation_mlpm: to_int(gas.alveolar_ventilation_mlpm()),
            steady_paco2_dmmhg: steady_paco2.map(|value| to_int(value * 10.0)),
            steady_ph_milli: steady_ph.map(|value| to_int(value * 1000.0)),
            settled_paco2_dmmhg: track.settled_paco2_dmmhg,
            settled_failed: track.settled_failed,
            settled_ph_milli: track.settled_ph_milli,
            settled_spo2_permil: track.settled_spo2_permil,
        })
    }

    /// 出来事の記録と報告の正誤
    fn incident_debrief(&self) -> IncidentDebrief {
        let external = |clock: u64| self.external(clock);
        let incidents = self
            .incidents
            .list
            .iter()
            .map(|incident| IncidentRecord {
                id: incident.config.id.clone(),
                kind: incident.config.change.name().to_string(),
                started_tick: incident.started_clock.map(external),
                resolved_tick: incident.resolved_clock.map(external),
                found_tick: incident.found_clock.map(external),
                reported_tick: incident.reported_clock.map(external),
            })
            .collect();
        let reports = self
            .bedside
            .reports
            .iter()
            .map(|report| {
                let clock = report.tick + self.start_clock;
                let correct = self.incidents.list.iter().any(|incident| {
                    incident.started_clock.is_some_and(|at| at <= clock)
                        && report_matches(&incident.config.change, report.finding, report.side)
                });
                ReportOutcome {
                    tick: report.tick,
                    finding: report.finding,
                    side: report.side,
                    correct,
                }
            })
            .collect();
        IncidentDebrief { incidents, reports }
    }

    /// 胸部の状態の写し(いまの刻み)。レントゲンの記録は、撮った後の最初の吸気の終わりにこれを取る
    pub(crate) fn chest_snapshot(&self) -> ChestView {
        let shadow = self.gas_reading().map(|reading| {
            let mut aerated_permil = [1000; crate::lung::MAX_COMPARTMENTS];
            for (permil, value) in aerated_permil.iter_mut().zip(reading.aerated) {
                *permil = crate::units::round_i64(value * 1000.0);
            }
            GasShadow {
                aerated_permil,
                shunt_permil: crate::units::round_i64(reading.shunt * 1000.0),
            }
        });
        chest_view::snapshot(
            &self.scenario,
            &self.plant.lung,
            &self.state,
            self.plant.applied(),
            self.incidents.tube_advance_mm(),
            shadow,
        )
    }

    /// レントゲンの記録の中身(`View::chest_xrays` の番号)。プレイ中も読める(撮った時点の写しだけ)
    pub fn chest_record(&self, index: usize) -> Result<ChestView, SimError> {
        match self.records.xrays.get(index) {
            Some(record) => Ok(record.chest.clone()),
            None => reject("その番号のレントゲンはありません"),
        }
    }

    /// 胸部の状態。終えた後だけ(プレイ中はエラー。隠れた原因が分かるため)
    pub fn chest_view(&self) -> Result<ChestView, SimError> {
        if self.finished_tick.is_none() {
            return reject("胸部の状態は、終えた後だけ読めます");
        }
        Ok(self.chest_snapshot())
    }

    /// 解説用の口: 起きた出来事・報告の正誤・胸部の状態。終えた後だけ
    pub fn debrief(&self) -> Result<Debrief, SimError> {
        let chest = self.chest_view()?;
        Ok(Debrief {
            incidents: self.incident_debrief(),
            chest,
        })
    }

    /// 状態のハッシュ。整数の状態と、決まった単位で整数に丸めた連続量を、決まった順に入れる(波形は入れない)
    pub fn state_hash(&self) -> String {
        let mut h = Fnv::default();
        h.write_u64(self.clock);
        h.write_opt(self.finished_tick);
        h.write_bool(self.failure.is_some());
        self.machine.hash_into(&mut h);
        self.state.hash_into(&mut h);
        self.plant.hash_into(&mut h);
        h.write_u64(i64::from(self.sensed.py_ccm) as u64);
        h.write_u64(i64::from(self.sensed.q_y_mlpm) as u64);
        h.write_u64(i64::from(self.sensed.q_in_mlpm) as u64);
        h.write_u64(i64::from(self.sensed.q_ex_mlpm) as u64);
        h.write_u64(i64::from(self.sensed.q_lung_mlpm) as u64);
        self.rng.hash_into(&mut h);
        h.write_u64(self.breath_lung_permil.into());
        h.write_bool(self.patient.is_some());
        if let Some(patient) = &self.patient {
            patient.hash_into(&mut h);
        }
        self.asynchrony.hash_into(&mut h);
        self.protection.hash_into(&mut h);
        let tracker = &self.tracker;
        h.write_u64(tracker.settings_changes.into());
        h.write_u64(tracker.breaths.into());
        h.write_u64(tracker.spontaneous_breaths.into());
        h.write_u64(tracker.pressure_limit_breaths.into());
        h.write_opt(tracker.max_peak_ccm.map(|peak| i64::from(peak) as u64));
        h.write_u64(tracker.backup_entries.into());
        // 後から足したアラームの種類は、鳴ったことがあるときだけ入れる(足す前の状態のハッシュを変えないため)
        for index in 0..ALARM_KINDS {
            let legacy = index < LEGACY_ALARM_KINDS;
            if !legacy && tracker.alarm_count[index] == 0 && tracker.alarm_ms[index] == 0 {
                continue;
            }
            h.write_u64(tracker.alarm_count[index].into());
            h.write_u64(tracker.alarm_ms[index]);
        }
        h.write_u64(tracker.silences.into());
        for (index, &flag) in tracker.alarm_in_suction.iter().enumerate() {
            if index >= LEGACY_ALARM_KINDS && !flag {
                continue;
            }
            h.write_bool(flag);
        }
        h.write_u64(tracker.suction_alarm_count.into());
        h.write_u64(tracker.suction_alarm_ms);
        h.write_u64(tracker.releases.len() as u64);
        for &(clock, pct) in &tracker.releases {
            h.write_u64(clock);
            h.write_u64(pct.into());
        }
        h.write_u64(tracker.patient_leaks.len() as u64);
        for &(clock, mlpm) in &tracker.patient_leaks {
            h.write_u64(clock);
            h.write_u64(i64::from(mlpm) as u64);
        }
        self.questions.hash_into(&mut h);
        h.write_u64(tracker.insp_hold_occluded.len() as u64);
        for &(tick, occluded) in &tracker.insp_hold_occluded {
            h.write_u64(tick);
            h.write_bool(occluded);
        }
        h.write_opt(tracker.last_leak_hold.map(|hold| {
            (i64::from(hold.delivered_ml) as u64) ^ ((i64::from(hold.pplat_ccm) as u64) << 32)
        }));
        h.write_u64(tracker.inspections.len() as u64);
        for &(tick, site, abnormal) in &tracker.inspections {
            h.write_u64(tick);
            h.write_u64(site.code());
            h.write_bool(abnormal);
        }
        h.write_opt(tracker.findings_answer.as_ref().map(|answer| answer.tick));
        if let Some(answer) = &tracker.findings_answer {
            answer.findings.hash_into(&mut h);
        }
        self.incidents.hash_into(&mut h);
        self.bedside.hash_into(&mut h);
        h.write_bool(self.debug_disconnected);
        h.write_bool(self.drive_pinned);
        h.write_bool(self.gas.is_some());
        if let Some(gas) = &self.gas {
            gas.hash_into(&mut h);
        }
        self.records.hash_into(&mut h);
        // 最後に設定を確定した刻み(`last_settings_tick`)は入れない: 同じ呼気の中で確定を 1 刻みずらしても、
        // 機械の状態は変わらない(次の吸気から効く)。指標に効くのは血液ガスを採ったときで、そのときの値は記録に入る
        tracker.gas.hash_into(&mut h);
        for ticks in [
            &tracker.limit_change_ticks,
            &tracker.insp_hold_ticks,
            &tracker.exp_hold_ticks,
            &tracker.p01_ticks,
        ] {
            h.write_u64(ticks.len() as u64);
            for &tick in ticks {
                h.write_u64(tick);
            }
        }
        h.hex()
    }

    /// ここまでのリプレイ(コアが持つ部分)
    pub fn replay(&self) -> ReplayCore {
        ReplayCore {
            seed: self.seed.to_string(),
            commands: self.log.clone(),
            end_tick: self.tick(),
            checkpoints: self.checkpoints.clone(),
        }
    }

    /// テスト用: 連続量の状態を読む(解析解との突き合わせ)
    #[doc(hidden)]
    pub fn debug_state(&self) -> &Continuous {
        &self.state
    }

    /// テスト用: 前の刻みの整数の測定値を読む
    #[doc(hidden)]
    pub fn debug_sensed(&self) -> Sensed {
        self.sensed
    }

    /// テスト用: 患者と回路の係数を読む
    #[doc(hidden)]
    pub fn debug_plant(&self) -> &Plant {
        &self.plant
    }

    /// テスト用: NPPV の、機械が見積もった意図しないリークの係数(µL/s/√cmH2O)と、最後の刻みの患者の流量(mL/min)。
    /// NPPV でなければ無い
    #[doc(hidden)]
    pub fn debug_nppv_estimate(&self) -> Option<(u32, i32)> {
        Some((
            self.machine.nppv_ku_ulps()?,
            self.machine.nppv_patient_mlpm()?,
        ))
    }

    /// テスト用: 最後に進めた刻みの流量(L/s。刻みの平均)。リークの量の保存を確かめる
    #[doc(hidden)]
    pub fn debug_flows(&self) -> TickFlows {
        self.last_flows
    }

    /// テスト用: 回路が外れている状態に入る・戻る(出来事・吸引とは別に、次の刻みから効く)。リプレイには残らない
    #[doc(hidden)]
    pub fn debug_set_disconnected(&mut self, disconnected: bool) {
        self.debug_disconnected = disconnected;
    }

    /// テスト用: 胸部の状態をプレイ中に読む(力学の確かめ用。画面には渡さない)
    #[doc(hidden)]
    pub fn debug_chest(&self) -> ChestView {
        self.chest_snapshot()
    }

    /// テスト用: 圧の制御の数値を変える(数値を決め直すための試し)。リプレイには残らない
    #[doc(hidden)]
    pub fn debug_set_gains(&mut self, kp: f64, ki: f64) {
        self.machine.debug_set_gains(Gains { kp, ki });
    }

    /// テスト用: 駆動が見る PaCO2(0.1 mmHg)と SpO2(0.1 %)を差し替えて固定する(ガス交換から写さなくなる)。
    /// 駆動の動き(努力が止まる・戻る・強くなる)を、ガス交換と切り離して確かめる。リプレイには残らない
    #[doc(hidden)]
    pub fn debug_set_drive_inputs(&mut self, paco2d_dmmhg: u32, spo2_permil: u32) {
        self.drive_pinned = true;
        self.state.paco2d_mmhg = f64::from(paco2d_dmmhg) / 10.0;
        self.state.spo2_ratio = f64::from(spo2_permil) / 1000.0;
    }

    /// テスト用: ガス交換を読む
    #[doc(hidden)]
    pub fn debug_gas(&self) -> Option<&Gas> {
        self.gas.as_ref()
    }

    /// テスト用: いまの動脈血・循環の値
    #[doc(hidden)]
    pub fn debug_gas_reading(&self) -> Option<GasReading> {
        self.gas_reading()
    }

    /// テスト用: 最後に進めた刻みの `Pmus`(cmH2O)。努力の無い症例は 0
    #[doc(hidden)]
    pub fn debug_pmus_cmh2o(&self) -> f64 {
        match &self.patient {
            Some(patient) => patient.pmus_cmh2o(self.clock.saturating_sub(1), &self.state),
            None => 0.0,
        }
    }

    /// テスト用: いま(か最後)の努力の、始まりと神経の吸気の終わりの刻み(外に見せる刻み。準備の間に始まった努力は負)
    #[doc(hidden)]
    pub fn debug_effort(&self) -> Option<(i64, i64)> {
        let effort = self.patient.as_ref()?.current()?;
        Some((
            self.external(effort.start_tick),
            self.external(effort.ti_end_tick),
        ))
    }

    /// テスト用: 刻み 0 の通しの刻み(準備の時間の長さ)
    #[doc(hidden)]
    pub fn debug_start_clock(&self) -> u64 {
        self.start_clock
    }

    /// テスト用: 準備の間の、機械の呼吸の始まりごとの呼気の終わりの肺の量と総 PEEP
    #[doc(hidden)]
    pub fn debug_warmup_marks(&self) -> &[WarmupMark] {
        &self.warmup_marks
    }

    /// テスト用: 終えたときの先読み(簡素な先読み)を、終えずに流す
    #[doc(hidden)]
    pub fn debug_project_settled(&self) -> Option<Projection> {
        self.project_settled(None)
    }

    #[doc(hidden)]
    pub fn debug_project_settled_seeded(&self, reseed: Option<u64>) -> Option<Projection> {
        self.project_settled(reseed)
    }

    /// テスト用: 1 ms だけの先読みを流す。`reseed` があれば、写しの努力の乱数をその seed で引き直す
    #[doc(hidden)]
    pub fn debug_project_settled_reference(&self, reseed: Option<u64>) -> Option<Projection> {
        self.project_settled_reference(reseed)
    }

    /// テスト用: この症例で、PaCO2(mmHg)から出る pH(0.001)。テスト肺は無い
    #[doc(hidden)]
    pub fn debug_ph_for_paco2(&self, paco2_mmhg: f64) -> Option<i32> {
        let hco3_40 = self.gas.as_ref()?.params.hco3_40_mmol;
        let ph = acid_base::ph(paco2_mmhg, acid_base::hco3_mmol(paco2_mmhg, hco3_40));
        Some(to_int(ph * 1000.0))
    }

    /// テスト用: 連続量を有限でない値にする(数値の異常で止まることを確かめる)。リプレイには残らない
    #[doc(hidden)]
    pub fn debug_corrupt(&mut self) {
        self.state.py_cmh2o = f64::NAN;
    }
}
