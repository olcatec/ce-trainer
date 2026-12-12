//! シミュレーションの本体。患者(肺・回路)と人工呼吸器を 1 刻み(1 ms)ずつ進め、出来事と指標を記録する。
//!
//! 1 刻みの中の順番(`Sim::advance_one`)。後の手順は、この順番の決まった場所に足す。
//!
//! 1. 予定された出来事(気胸・痰・リークなど。まだ無い)
//! 2. 患者の吸気努力 `Pmus`(まだ無い。0)
//! 3. 機械の制御: 弁への指令を作る(**前の刻みの**整数の測定値と、整数の時刻から)
//! 4. 力学: 1 刻みを 4 回(0.25 ms)に分けて解く(吸気弁の遅れ → 気管の圧 → Y ピースの圧 → 区画の量)
//! 5. 測定値を作る: 浮動小数の状態を整数(`Sensed`)に丸める。有限でなければ、ここでエラーにして止める
//! 6. 測定の積み上げと呼吸の区切り(整数だけで決める。決めた相は次の刻みから効く)
//! 7. 10 ms ごとの波形(表示用。ハッシュに入れない)
//!
//! その後に刻みを 1 つ進め、10,000 刻みごとに状態のハッシュを残す。
//!
//! 時計: 機械と力学は、準備の時間(`WARMUP_TICKS`)を含めた通しの刻み(`clock`)で動く。
//! 外に見せる刻み(`tick`・出来事・リプレイ)は、準備の時間が終わった所を 0 とする。

use serde::{Deserialize, Serialize};

use crate::error::SimError;
use crate::hash::Fnv;
use crate::machine::measure::{BreathMeasure, Trend};
use crate::machine::pressure::Gains;
use crate::machine::settings::{AlarmLimits, Settings, SettingsChange};
use crate::machine::{BreathKind, CycledBy, Machine, Phase, Trigger};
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
    /// 呼吸の始まり(吸気が始まった刻み)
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
    SettingsChanged {
        tick: u64,
    },
    Finished {
        tick: u64,
    },
}

/// 採点の材料になる生の指標(点ではない)。準備の時間の分は入れない
#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
pub struct Metrics {
    pub final_settings: Settings,
    /// 設定を確定した回数
    pub settings_changes: u32,
    /// 終わった呼吸の数
    pub breaths: u32,
    /// 気道内圧の上限で吸気を打ち切った呼吸の数
    pub pressure_limit_breaths: u32,
    /// ピーク圧の最高(0.01 cmH2O)。終わった呼吸が無ければ無い
    pub max_peak_ccm: Option<i32>,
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
    /// 分時換気量と呼吸回数
    pub trend: Option<Trend>,
}

/// 指標のための数え
#[derive(Clone, Debug, Default)]
struct Tracker {
    settings_changes: u32,
    breaths: u32,
    pressure_limit_breaths: u32,
    max_peak_ccm: Option<i32>,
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
    /// いまは引く所が無い(吸気努力のゆらぎ・出来事の時刻・選択肢の並びで使う)
    rng: Rng,
    tracker: Tracker,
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
        let state = plant.initial(ccm_to_cmh2o(settings.peep_ccm));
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
            rng: Rng::new(seed),
            tracker: Tracker::default(),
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
        sim.events.clear();
        sim.wave.clear();
        sim.tracker = Tracker::default();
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

        // 2. 患者の吸気努力(まだ無い)
        let pmus_cmh2o = 0.0;

        // 3. 機械の制御(前の刻みの測定値から)
        let valves = self
            .machine
            .control(clock, &self.sensed, &mut self.state.pc_integral_cmh2o);

        // 4. 力学(1 刻みを 4 回に分ける)
        let flows = self.plant.advance(&mut self.state, &valves, pmus_cmh2o);

        // 5. 測定値を作る(有限でなければ、ここで止まる)
        self.sensed = Sensed::measure(&self.state, &flows)?;

        // 6. 測定の積み上げと呼吸の区切り。区切りは次の刻みから効くので、出来事の刻みも次の刻み
        let boundary = self.machine.observe(clock, &self.sensed);
        self.clock = clock + 1;
        let tick = self.tick();
        if let Some((cycled_by, measure)) = boundary.ended {
            let tracker = &mut self.tracker;
            tracker.breaths += 1;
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
        if let Some((kind, trigger)) = boundary.started {
            self.events.push(Event::BreathStart {
                tick,
                kind,
                trigger,
            });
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
        }
    }

    pub fn metrics(&self) -> Metrics {
        Metrics {
            final_settings: self.machine.settings().clone(),
            settings_changes: self.tracker.settings_changes,
            breaths: self.tracker.breaths,
            pressure_limit_breaths: self.tracker.pressure_limit_breaths,
            max_peak_ccm: self.tracker.max_peak_ccm,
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
        let tracker = &self.tracker;
        h.write_u64(tracker.settings_changes.into());
        h.write_u64(tracker.breaths.into());
        h.write_u64(tracker.pressure_limit_breaths.into());
        h.write_opt(tracker.max_peak_ccm.map(|peak| i64::from(peak) as u64));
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

    /// テスト用: 連続量を有限でない値にする(数値の異常で止まることを確かめる)。リプレイには残らない
    #[doc(hidden)]
    pub fn debug_corrupt(&mut self) {
        self.state.py_cmh2o = f64::NAN;
    }
}
