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
//!    力学の側の整数の状態(呼気の始まりの刻み)も、この測定値で進める
//! 6. 測定の積み上げと呼吸の区切り(整数だけで決める。決めた相は次の刻みから効く)。
//!    トリガーの判定・吸気の終わり(PSV の終了基準)・SIMV の窓・無呼吸とバックアップ換気・アラーム・
//!    ホールドと P0.1 もここ。区切りを、出来事・指標・非同調の数え・肺保護の指標に渡す
//! 7. 10 ms ごとの波形(表示用。ハッシュに入れない)
//!
//! その後に刻みを 1 つ進め、10,000 刻みごとに状態のハッシュを残す。
//!
//! 時計: 機械と力学は、準備の時間(`WARMUP_TICKS`)を含めた通しの刻み(`clock`)で動く。
//! 外に見せる刻み(`tick`・出来事・リプレイ)は、準備の時間が終わった所を 0 とする。

use serde::{Deserialize, Serialize};

use crate::asynchrony;
use crate::bedside::{
    Action, AddedSound, Bedside, BedsideMetrics, BedsideProgress, BedsideResult, Exam, Finding,
    ReportRecord, Running, SUCTION_CLOSE_AT_MS, Status, SuctionYield, WHEEZE_REX_CPLS,
    breath_sound, motion, side_grades, trachea,
};
use crate::chest_view::{self, ChestView};
use crate::error::SimError;
use crate::hash::Fnv;
use crate::incident::Incidents;
use crate::incident::config::Change;
use crate::lung::MAX_COMPARTMENTS;
use crate::machine::alarm::{ALARM_KINDS, AlarmChanges, AlarmKind, Priority};
use crate::machine::maneuver::{
    ExpHoldResult, InspHoldResult, ManeuverKind, ManeuverResult, Measured,
};
use crate::machine::measure::{BreathMeasure, Trend};
use crate::machine::pressure::Gains;
use crate::machine::settings::{AlarmLimits, AlarmLimitsChange, Settings, SettingsChange};
use crate::machine::{BreathKind, CycledBy, Machine, Phase, Trigger};
use crate::modifiers::PatientMods;
use crate::patient::Patient;
use crate::plant::{Continuous, Plant, Sensed, TickFlows};
use crate::protection::{self, EndedBreath, ProtectionMetrics};
use crate::replay::{Checkpoint, LoggedCommand, ReplayCore};
use crate::rng::Rng;
use crate::scenario::{PatientKind, Scenario, Side, Site};
use crate::units::{ccm_to_cmh2o, lps_to_mlpm, mlpm_to_lps, round_i32};
use crate::wave::{SAMPLE_INTERVAL_MS, Wave, WaveSample};

/// コアの版。コアの動きが変わるたびに上げる。
pub const ENGINE_VERSION: &str = env!("CARGO_PKG_VERSION");

/// 準備の時間(刻み)。`Sim::new` の中で、最初の設定のままこれだけ進めてから、刻み 0 にする。
/// 開始の状態(吐ききれずに残った量 = 内因性 PEEP を含む)を、落ち着いた状態にするため
pub const WARMUP_TICKS: u64 = 60_000;

/// この刻みごとに状態のハッシュを残す
const CHECKPOINT_INTERVAL: u64 = 10_000;

/// カフ圧がこれ未満(0.01 cmH2O)なら、点検で「漏れている」とみなす(指標の「見つけた」用)
const LOW_CUFF_CCM: u32 = 2000;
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
    /// 100 % 酸素(2 分)を始める(`on: true`)・やめる(`false`)。酸素の効きは、ガス交換を足す手順で入れる
    O2Boost { on: bool },
    /// 始業点検(テスト肺)だけ: Y ピースをふさぐ・離す
    OccludeY { occluded: bool },
    /// 始業点検(テスト肺)だけ: 回路を外す(`connected: false`)・つなぐ
    SetCircuit { connected: bool },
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

/// アラームの指標(種類ごとの回数と、鳴っていた時間 ms)。EtCO2 と SpO2 は、鳴るようになる手順で足す。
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
    pub sync: SyncMetrics,
    pub alarms: AlarmMetrics,
    /// 肺保護の指標(最後の 60 秒と、全体の最悪)
    pub protection: ProtectionMetrics,
    /// 操作者がホールドで測った値
    pub measured: MeasuredMetrics,
    /// 機器の外の操作(行った操作の時刻・回数・吸引で外していた時間・吸引中のアラーム)
    pub bedside: BedsideMetrics,
    /// 出来事の記録と報告の正誤。終えた後だけ(プレイ中は無い)
    pub incidents: Option<IncidentDebrief>,
    /// 終えた刻み。終えていなければ無い
    pub finished_tick: Option<u64>,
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
    /// 操作者がホールドで測った値(最後の値)
    pub measured: Measured,
    /// 進んでいる機器の外の操作(結果が出る刻み `done_tick` まで早送りする)
    pub bedside: Option<BedsideProgress>,
    /// 行った診察・点検の結果(時刻の順)
    pub bedside_results: Vec<BedsideResult>,
    /// 100 % 酸素の残り(ms)。していなければ無い
    pub o2_boost_left_ms: Option<u64>,
    /// 始業点検: Y ピースをふさいでいる・回路がつながっている
    pub y_occluded: bool,
    pub circuit_connected: bool,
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
}

#[derive(Clone, Debug)]
pub struct Sim {
    scenario: Scenario,
    seed: u64,
    /// 準備の時間を含めた通しの刻み
    clock: u64,
    plant: Plant,
    /// 連続量の状態(f64 はここだけ)
    state: Continuous,
    /// 前の刻みの整数の測定値
    sensed: Sensed,
    machine: Machine,
    /// 患者の吸気努力。症例に `effort` が無ければ無い
    patient: Option<Patient>,
    /// 吸気努力のゆらぎで引く(出来事の時刻と揺れは、別の列。`Incidents::from_scenario`)
    rng: Rng,
    /// 途中の出来事
    incidents: Incidents,
    /// 機器の外の操作
    bedside: Bedside,
    /// いま患者に効いている値(変わったときだけ `Patient::apply`)
    patient_mods: PatientMods,
    /// テスト用に回路を外している(`debug_set_disconnected`)
    debug_disconnected: bool,
    tracker: Tracker,
    /// 非同調の数え
    asynchrony: asynchrony::Tracker,
    /// 肺保護の指標
    protection: protection::Tracker,
    /// 最後に進めた刻みの流量(テストの量の保存の確かめ用。次の刻みには使わない・ハッシュに入れない)
    last_flows: TickFlows,
    finished_tick: Option<u64>,
    /// 数値の異常で止まった理由
    failure: Option<String>,
    events: Vec<Event>,
    wave: Wave,
    log: Vec<LoggedCommand>,
    checkpoints: Vec<Checkpoint>,
}

fn reject<T>(message: &str) -> Result<T, SimError> {
    Err(SimError::Command(message.to_string()))
}

impl Sim {
    /// 症例(JSON)と seed から作る。中で準備の時間(`WARMUP_TICKS`)を黙って進める。
    /// 準備の間の出来事・波形・指標・リプレイの記録は残さない。最後の呼吸の測定値と、測定の積み上げは残す
    pub fn new(scenario_json: &str, seed: u64) -> Result<Self, SimError> {
        let scenario = Scenario::from_json(scenario_json)?;
        let settings = scenario.initial_settings()?;
        // 始めからの出来事(`initial`)は、開始の状態を作る前に効かせる
        let mut incidents = Incidents::from_scenario(&scenario, seed, WARMUP_TICKS);
        incidents.advance(0);
        let (modifiers, patient_mods) = incidents.modifiers(0);
        let mut plant = Plant::from_scenario(&scenario);
        plant.apply(&modifiers);
        let mut state = plant.initial(ccm_to_cmh2o(settings.peep_ccm));
        let mut patient = Patient::from_scenario(&scenario);
        if let Some(patient) = &mut patient {
            patient.apply(&patient_mods);
            patient.init_state(&mut state);
        }
        let sensed = Sensed::measure(&state, &TickFlows::default())?;
        let machine = Machine::new(
            settings,
            scenario.machine.alarm_limits.clone(),
            scenario.circuit.cc_ulpc,
            scenario.circuit.rexv_cres,
        );
        let mut sim = Sim {
            scenario,
            seed,
            clock: 0,
            plant,
            state,
            sensed,
            machine,
            patient,
            rng: Rng::new(seed),
            incidents,
            bedside: Bedside::default(),
            patient_mods,
            debug_disconnected: false,
            tracker: Tracker::default(),
            asynchrony: asynchrony::Tracker::default(),
            protection: protection::Tracker::default(),
            last_flows: TickFlows::default(),
            finished_tick: None,
            failure: None,
            events: Vec::new(),
            wave: Wave::default(),
            log: Vec::new(),
            checkpoints: Vec::new(),
        };
        for _ in 0..WARMUP_TICKS {
            sim.advance_one()?;
        }
        // 準備の間の出来事・波形・指標は残さない。非同調は、ここから数える
        sim.events.clear();
        sim.wave.clear();
        sim.tracker = Tracker::default();
        sim.asynchrony.start_counting();
        sim.protection.start_counting();
        // 症例に書かなかったアラームの上下限を、既定(症例の始めの値 = 準備の時間の最後の呼吸から)に決める
        sim.machine.resolve_default_limits(sim.clock);
        Ok(sim)
    }

    /// 外に見せる刻み(準備の時間が終わった所が 0)
    pub fn tick(&self) -> u64 {
        self.clock.saturating_sub(WARMUP_TICKS)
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
                self.asynchrony
                    .on_effort(effort.start_tick, effort.ti_end_tick, effort.counted);
            }
        }
        self.asynchrony
            .set_suppressed(self.machine.sync_suppressed());
        self.asynchrony.tick(clock);
        self.protection.tick(clock);

        // 3. 機械の制御(前の刻みの測定値から)
        let valves = self
            .machine
            .control(clock, &self.sensed, &mut self.state.pc_integral_cmh2o);

        // 4. 力学(1 刻みを 4 回に分ける)
        let flows = self
            .plant
            .advance(clock, &mut self.state, &valves, pmus_cmh2o);

        // 5. 測定値を作る(有限でなければ、ここで止まる)。呼気の始まり(流量の頭打ちの尖り)も、この測定値で決める
        self.sensed = Sensed::measure(&self.state, &flows)?;
        self.plant.observe(clock, &self.sensed);
        self.last_flows = flows;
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
            let extra = lung.pleural_extra_cmh2o(&self.state.vpx_l);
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
            if self.clock > WARMUP_TICKS {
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
            let extra = lung.pleural_extra_cmh2o(&self.state.vpx_l);
            let total_peep_ccm = round_i32(
                "総 PEEP",
                lung.mean_palv_with_cmh2o(self.state.volumes_l(), 0.0, &extra) * 100.0,
            )?;
            let ended = boundary.ended.map(|(_, measure)| EndedBreath {
                vte_ml: measure.vte_ml,
                peak_ccm: measure.peak_ccm,
                set_peep_ccm: self.machine.settings().peep_ccm,
                pbw_g: self.scenario.pbw_g(),
            });
            self.protection.on_breath_start(total_peep_ccm, ended);
            self.events.push(Event::BreathStart {
                tick,
                kind: started.kind,
                trigger: started.trigger,
            });
        }
        // 時間のかかる操作の結果
        self.complete_bedside(self.clock);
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
        }

        if self.clock > WARMUP_TICKS && tick.is_multiple_of(CHECKPOINT_INTERVAL) {
            let state_hash = self.state_hash();
            self.checkpoints.push(Checkpoint { tick, state_hash });
        }
        Ok(())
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
        let extra = lung.pleural_extra_cmh2o(&self.state.vpx_l);
        WaveSample {
            paw_cmh2o: ccm_to_cmh2o(self.sensed.py_ccm) as f32,
            flow_lpm: (mlpm_to_lps(self.sensed.q_y_mlpm) * 60.0) as f32,
            volume_ml: self.machine.volume_ml(),
            co2_mmhg: 0.0,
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
        self.execute(&command)?;
        self.log.push(LoggedCommand {
            tick: self.tick(),
            cmd: command,
        });
        Ok(())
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
            Command::Finish {} => {
                self.finish_now();
                Ok(())
            }
        }
    }

    fn finish_now(&mut self) {
        let tick = self.tick();
        self.finished_tick = Some(tick);
        self.events.push(Event::Finished { tick });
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
        let tick = clock.saturating_sub(WARMUP_TICKS);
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
                let mut rise = [0.0; MAX_COMPARTMENTS];
                for ((rise, compartment), &air_l) in rise
                    .iter_mut()
                    .zip(&self.plant.lung.compartments)
                    .zip(&self.state.vpx_l)
                {
                    *rise = compartment.chest.ecw_cpl * air_l;
                }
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
                if water_at(site) {
                    Status::WaterFull
                } else {
                    Status::Normal
                }
            }
            Site::Humidifier => {
                if any(&|c| matches!(c, Change::HmeClog { .. })) {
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
            Site::Mask | Site::GasSupply => Status::Normal,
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
            bedside: self.bedside.running.map(|running| BedsideProgress {
                action: running.action,
                started_tick: running.start_clock.saturating_sub(WARMUP_TICKS),
                done_tick: running.done_clock.saturating_sub(WARMUP_TICKS),
            }),
            bedside_results: self.bedside.results.clone(),
            o2_boost_left_ms: self.bedside.o2_boost_left_ms(self.clock),
            y_occluded: self.bedside.y_occluded,
            circuit_connected: !self.bedside.circuit_open,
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
            incidents: self.finished_tick.map(|_| self.incident_debrief()),
            finished_tick: self.finished_tick,
        }
    }

    /// 出来事の記録と報告の正誤
    fn incident_debrief(&self) -> IncidentDebrief {
        let external = |clock: u64| clock as i64 - WARMUP_TICKS as i64;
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
                let clock = report.tick + WARMUP_TICKS;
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

    /// 胸部の状態の写し(いまの刻み)。レントゲンの記録(手順 5)は、これを撮った刻みに取る
    pub(crate) fn chest_snapshot(&self) -> ChestView {
        chest_view::snapshot(
            &self.scenario,
            &self.plant.lung,
            &self.state,
            self.plant.applied(),
            self.incidents.tube_advance_mm(),
        )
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
        for index in 0..ALARM_KINDS {
            h.write_u64(tracker.alarm_count[index].into());
            h.write_u64(tracker.alarm_ms[index]);
        }
        h.write_u64(tracker.silences.into());
        for &flag in &tracker.alarm_in_suction {
            h.write_bool(flag);
        }
        h.write_u64(tracker.suction_alarm_count.into());
        h.write_u64(tracker.suction_alarm_ms);
        self.incidents.hash_into(&mut h);
        self.bedside.hash_into(&mut h);
        h.write_bool(self.debug_disconnected);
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

    /// テスト用: 駆動が見る PaCO2(0.1 mmHg)と SpO2(0.1 %)を差し替える。ガス交換を足す手順までは、
    /// 症例の開始の値のままなので、駆動の動き(努力が止まる・戻る・強くなる)はこれで確かめる。リプレイには残らない
    #[doc(hidden)]
    pub fn debug_set_drive_inputs(&mut self, paco2d_dmmhg: u32, spo2_permil: u32) {
        self.state.paco2d_mmhg = f64::from(paco2d_dmmhg) / 10.0;
        self.state.spo2_ratio = f64::from(spo2_permil) / 1000.0;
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
        let external = |clock: u64| clock as i64 - WARMUP_TICKS as i64;
        Some((external(effort.start_tick), external(effort.ti_end_tick)))
    }

    /// テスト用: 連続量を有限でない値にする(数値の異常で止まることを確かめる)。リプレイには残らない
    #[doc(hidden)]
    pub fn debug_corrupt(&mut self) {
        self.state.py_cmh2o = f64::NAN;
    }
}
