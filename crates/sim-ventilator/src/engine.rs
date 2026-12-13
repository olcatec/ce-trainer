//! シミュレーションの本体。患者(肺・回路)と人工呼吸器を 1 刻み(1 ms)ずつ進め、出来事と指標を記録する。
//!
//! 1 刻みの中の順番(`Sim::advance_one`)。後の手順は、この順番の決まった場所に足す。
//!
//! 1. 予定された出来事(気胸・痰・リークなど。まだ無い)
//! 2. 患者の吸気努力 `Pmus`: 駆動 → 努力を始めるか(整数の刻みと、整数に丸めた駆動で決める)→ 呼気の努力の項 → `Pmus`。
//!    機械の相は、前の刻みまでに決まったもの(この刻みに効いている相)を見る。続けて、非同調の数えのうち刻みで決まるもの
//!    (収縮の終わりの「無効な吸気努力」・判定から 100 ms 後の「オートトリガー」)
//! 3. 機械の制御: 弁への指令を作る(**前の刻みの**整数の測定値と、整数の時刻から)。呼気相は、基礎流と PEEP を保つ分
//! 4. 力学: 1 刻みを 4 回(0.25 ms)に分けて解く(吸気弁の遅れ → 気管の圧 → Y ピースの圧 → 区画の量)
//! 5. 測定値を作る: 浮動小数の状態を整数(`Sensed`)に丸める。有限でなければ、ここでエラーにして止める
//! 6. 測定の積み上げと呼吸の区切り(整数だけで決める。決めた相は次の刻みから効く)。
//!    トリガーの判定・吸気の終わり(PSV の終了基準)・SIMV の窓・無呼吸とバックアップ換気・アラームもここ。
//!    区切りを、出来事・指標・非同調の数えに渡す
//! 7. 10 ms ごとの波形(表示用。ハッシュに入れない)
//!
//! その後に刻みを 1 つ進め、10,000 刻みごとに状態のハッシュを残す。
//!
//! 時計: 機械と力学は、準備の時間(`WARMUP_TICKS`)を含めた通しの刻み(`clock`)で動く。
//! 外に見せる刻み(`tick`・出来事・リプレイ)は、準備の時間が終わった所を 0 とする。

use serde::{Deserialize, Serialize};

use crate::asynchrony;
use crate::error::SimError;
use crate::hash::Fnv;
use crate::machine::backup::AlarmKind;
use crate::machine::measure::{BreathMeasure, Trend};
use crate::machine::pressure::Gains;
use crate::machine::settings::{AlarmLimits, Settings, SettingsChange};
use crate::machine::{BreathKind, CycledBy, Machine, Phase, Trigger};
use crate::patient::Patient;
use crate::plant::{Continuous, Plant, Sensed, TickFlows};
use crate::replay::{Checkpoint, LoggedCommand, ReplayCore};
use crate::rng::Rng;
use crate::scenario::Scenario;
use crate::units::{ccm_to_cmh2o, mlpm_to_lps};
use crate::wave::{SAMPLE_INTERVAL_MS, Wave, WaveSample};

/// コアの版。コアの動きが変わるたびに上げる。
pub const ENGINE_VERSION: &str = env!("CARGO_PKG_VERSION");

/// 準備の時間(刻み)。`Sim::new` の中で、最初の設定のままこれだけ進めてから、刻み 0 にする。
/// 開始の状態(吐ききれずに残った量 = 内因性 PEEP を含む)を、落ち着いた状態にするため
pub const WARMUP_TICKS: u64 = 60_000;

/// この刻みごとに状態のハッシュを残す
const CHECKPOINT_INTERVAL: u64 = 10_000;

/// 利用者の操作
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "type", rename_all = "snake_case", deny_unknown_fields)]
pub enum Command {
    /// 設定をまとめて確定する。書いた項目だけが変わる
    SetSettings(SettingsChange),
    /// 終える。この後は刻みが進まず、操作も受け付けない
    Finish,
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
    /// アラームが鳴り始めた
    AlarmStarted {
        tick: u64,
        alarm: AlarmKind,
    },
    /// アラームが止んだ
    AlarmEnded {
        tick: u64,
        alarm: AlarmKind,
    },
    SettingsChanged {
        tick: u64,
    },
    Finished {
        tick: u64,
    },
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

/// アラームの指標(種類ごとの回数と、鳴っていた時間)。いまあるのは、無呼吸と 1 回換気量の下限だけ
#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
pub struct AlarmMetrics {
    pub apnea_count: u32,
    pub apnea_ms: u64,
    pub vt_low_count: u32,
    pub vt_low_ms: u64,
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
    /// 鳴っているアラーム
    pub alarms: Vec<AlarmKind>,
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
    apnea_count: u32,
    apnea_ms: u64,
    vt_low_count: u32,
    vt_low_ms: u64,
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
    /// 吸気努力のゆらぎで引く(後の手順で、出来事の時刻・選択肢の並びでも使う)
    rng: Rng,
    tracker: Tracker,
    /// 非同調の数え
    asynchrony: asynchrony::Tracker,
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
        let plant = Plant::from_scenario(&scenario);
        let mut state = plant.initial(ccm_to_cmh2o(settings.peep_ccm));
        let patient = Patient::from_scenario(&scenario);
        if let Some(patient) = &patient {
            patient.init_state(&mut state);
        }
        let sensed = Sensed::measure(&state, &TickFlows::default())?;
        let machine = Machine::new(
            settings,
            scenario.machine.alarm_limits.clone(),
            scenario.circuit.cc_ulpc,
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
            tracker: Tracker::default(),
            asynchrony: asynchrony::Tracker::default(),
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
        // 症例に書かなかったアラームの上下限を、症例の始めの値(準備の時間の最後の呼吸)から決める
        sim.machine.resolve_default_limits();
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

        // 1. 予定された出来事(まだ無い)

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
        self.asynchrony.tick(clock);

        // 3. 機械の制御(前の刻みの測定値から)
        let valves = self
            .machine
            .control(clock, &self.sensed, &mut self.state.pc_integral_cmh2o);

        // 4. 力学(1 刻みを 4 回に分ける)
        let flows = self.plant.advance(&mut self.state, &valves, pmus_cmh2o);

        // 5. 測定値を作る(有限でなければ、ここで止まる)
        self.sensed = Sensed::measure(&self.state, &flows)?;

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
        }
        if boundary.flow_starved {
            self.asynchrony.on_flow_starved();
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
            self.events.push(Event::BreathEnd {
                tick,
                cycled_by,
                measure,
            });
        }
        if let Some(alarming) = boundary.vt_low_alarm {
            let alarm = AlarmKind::VtLow;
            if alarming {
                self.tracker.vt_low_count += 1;
                self.events.push(Event::AlarmStarted { tick, alarm });
            } else {
                self.events.push(Event::AlarmEnded { tick, alarm });
            }
        }
        // バックアップ換気の出入り。無呼吸のアラームも、同じ時に始まり、終わる
        if let Some(entered) = boundary.backup {
            let alarm = AlarmKind::Apnea;
            if entered {
                self.tracker.backup_entries += 1;
                self.tracker.apnea_count += 1;
                self.events.push(Event::AlarmStarted { tick, alarm });
                self.events.push(Event::BackupStarted { tick });
            } else {
                self.events.push(Event::BackupEnded { tick });
                self.events.push(Event::AlarmEnded { tick, alarm });
            }
        }
        if let Some(started) = boundary.started {
            self.asynchrony.on_breath_start(
                self.clock,
                started.decided_tick,
                self.machine.mean_insp_ms(self.clock),
            );
            self.events.push(Event::BreathStart {
                tick,
                kind: started.kind,
                trigger: started.trigger,
            });
        }
        // アラームが鳴っていた時間
        if self.machine.in_backup() {
            self.tracker.apnea_ms += 1;
        }
        if self.machine.vt_low_alarming() {
            self.tracker.vt_low_ms += 1;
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

    fn wave_sample(&self, pmus_cmh2o: f64) -> WaveSample {
        let volumes_l = self.state.volumes_l();
        let lung = &self.plant.lung;
        WaveSample {
            paw_cmh2o: ccm_to_cmh2o(self.sensed.py_ccm) as f32,
            flow_lpm: (mlpm_to_lps(self.sensed.q_y_mlpm) * 60.0) as f32,
            volume_ml: self.machine.volume_ml(),
            co2_mmhg: 0.0,
            pes_cmh2o: lung.mean_ppl_cmh2o(volumes_l, pmus_cmh2o) as f32,
            pmus_cmh2o: pmus_cmh2o as f32,
            palv_cmh2o: lung.mean_palv_cmh2o(volumes_l, pmus_cmh2o) as f32,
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
                    .set_settings(change)
                    .map_err(SimError::Command)?;
                self.tracker.settings_changes += 1;
                self.events.push(Event::SettingsChanged { tick });
                Ok(())
            }
            Command::Finish => {
                self.finished_tick = Some(tick);
                self.events.push(Event::Finished { tick });
                Ok(())
            }
        }
    }

    pub fn view(&self) -> View {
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
            alarms: self.machine.alarms(),
        }
    }

    pub fn metrics(&self) -> Metrics {
        let tracker = &self.tracker;
        let counts = self.asynchrony.counts();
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
                apnea_count: tracker.apnea_count,
                apnea_ms: tracker.apnea_ms,
                vt_low_count: tracker.vt_low_count,
                vt_low_ms: tracker.vt_low_ms,
            },
            finished_tick: self.finished_tick,
        }
    }

    /// 状態のハッシュ。整数の状態と、決まった単位で整数に丸めた連続量を、決まった順に入れる(波形は入れない)
    pub fn state_hash(&self) -> String {
        let mut h = Fnv::default();
        h.write_u64(self.clock);
        h.write_opt(self.finished_tick);
        h.write_bool(self.failure.is_some());
        self.machine.hash_into(&mut h);
        self.state.hash_into(&mut h);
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
        let tracker = &self.tracker;
        h.write_u64(tracker.settings_changes.into());
        h.write_u64(tracker.breaths.into());
        h.write_u64(tracker.spontaneous_breaths.into());
        h.write_u64(tracker.pressure_limit_breaths.into());
        h.write_opt(tracker.max_peak_ccm.map(|peak| i64::from(peak) as u64));
        h.write_u64(tracker.backup_entries.into());
        h.write_u64(tracker.apnea_count.into());
        h.write_u64(tracker.apnea_ms);
        h.write_u64(tracker.vt_low_count.into());
        h.write_u64(tracker.vt_low_ms);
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
