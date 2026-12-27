//! シミュレーションの本体。心臓とペースメーカを 1 刻みずつ進め、出来事と指標を記録する。

use serde::{Deserialize, Serialize};

pub use crate::device::Chamber;
use crate::device::{
    Device, Output, ProgramChange, SenseResult, SensingParams, SensingTest, Settings, TestParams,
    ThresholdTest,
};
use crate::error::SimError;
use crate::findings::Rhythm;
use crate::hash::Fnv;
use crate::heart::{AOrigin, AtrialSource, AvOutcome, Heart, PaceOutcome, VOrigin};
use crate::replay::{Checkpoint, LoggedCommand, ReplayCore};
use crate::rng::Rng;
use crate::scenario::{HeartPatch, Lead, LeadPatch, Mode, Scenario};
use crate::wave::{Shape, WaveSynth};

/// クロストーク: 心房の刺激のアーチファクトが消えるまでの時間(ms)と、`crosstalk_uv` の基準の出力
const CROSSTALK_DECAY_MS: u64 = 60;
const CROSSTALK_REFERENCE_CV: u64 = 350;
const CROSSTALK_REFERENCE_US: u64 = 400;

mod sensing;

/// コアの版。コアの動きが変わるたびに上げる。
pub const ENGINE_VERSION: &str = env!("CARGO_PKG_VERSION");

/// この刻みごとに状態のハッシュを残す
const CHECKPOINT_INTERVAL: u64 = 10_000;

/// 利用者の操作
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "type", rename_all = "snake_case", deny_unknown_fields)]
pub enum Command {
    StartThresholdTest(TestParams),
    StopThresholdTest,
    ReportThreshold {
        chamber: Chamber,
        amplitude_cv: u32,
    },
    /// 恒久の設定(モードを含む)を変える。書いた項目だけが変わる。
    Program(ProgramChange),
    /// 波高(感度)テストを始める。自己の拍を決まった数だけ測ると、自動で終わる
    StartSensingTest(SensingParams),
    StopSensingTest,
    /// 見分けた自己調律を記録する
    ReportRhythm(Rhythm),
    /// 患者の活動を変える(0: 安静・1: 歩行・2: 速歩)。レート応答の確かめに使う
    SetActivity {
        level: u32,
    },
    /// 心臓の設定の一部を変える(エピソードの保存波形を作るとき・バーチャルペースメーカプログラマの心臓のパネル)
    PatchHeart(HeartPatch),
    /// リードの性質を変える(エンジン 0.11.0。バーチャルペースメーカプログラマの心臓のパネル)
    PatchLead(LeadPatch),
}

/// コアが出す出来事。`Pace` の `outcome` は正解なので、プレイ中の画面には出さない。
#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(tag = "type", rename_all = "snake_case")]
pub enum Event {
    /// 心房の興奮のもとと、房室結節での行方(エンジン 0.11.0。バーチャルペースメーカプログラマの刺激伝導系の絵のため)。
    /// 同じ刻みの `Beat`(心房)と対になる。`av_due` は心室へ着く刻み(伝わるときだけ)
    AtrialActivation {
        tick: u64,
        source: AtrialSource,
        av: AvOutcome,
        #[serde(skip_serializing_if = "Option::is_none")]
        av_due: Option<u64>,
    },
    /// 興奮。心室のときだけ `origin` を持つ
    Beat {
        tick: u64,
        chamber: Chamber,
        #[serde(skip_serializing_if = "Option::is_none")]
        origin: Option<VOrigin>,
    },
    Pace {
        tick: u64,
        chamber: Chamber,
        amplitude_cv: u32,
        pulse_width_us: u32,
        outcome: PaceOutcome,
    },
    Sense {
        tick: u64,
        chamber: Chamber,
        refractory: bool,
    },
    TestStarted {
        tick: u64,
        chamber: Chamber,
        mode: Mode,
        rate_bpm: u32,
        amplitude_cv: u32,
        pulse_width_us: u32,
    },
    TestStep {
        tick: u64,
        chamber: Chamber,
        amplitude_cv: u32,
    },
    TestStopped {
        tick: u64,
    },
    ThresholdReported {
        tick: u64,
        chamber: Chamber,
        amplitude_cv: u32,
    },
    SettingsChanged {
        tick: u64,
    },
    SensingTestStarted {
        tick: u64,
        chamber: Chamber,
        mode: Mode,
        rate_bpm: u32,
    },
    /// 波高テストの中で、自己の拍の波高を測った
    SensingMeasured {
        tick: u64,
        chamber: Chamber,
        amplitude_uv: u32,
    },
    /// 波高テストが終わった。自己の拍が無ければ `measured_uv` は無い
    SensingTestStopped {
        tick: u64,
        chamber: Chamber,
        #[serde(skip_serializing_if = "Option::is_none")]
        measured_uv: Option<u32>,
    },
    RhythmReported {
        tick: u64,
    },
    /// オートモードスイッチが入った(`active`)・戻った
    ModeSwitch {
        tick: u64,
        active: bool,
    },
    /// 心室ペーシング抑制の状態が変わった(AV ディレイを延ばした・心房優先になった)
    VpMinState {
        tick: u64,
        av_extended: bool,
        atrial_priority: bool,
    },
}

/// 1 つの部屋(リード)の指標
#[derive(Clone, Debug, Default, PartialEq, Eq, Serialize)]

pub struct ChamberMetrics {
    pub tests_run: u32,
    pub reported_threshold_cv: Option<u32>,
    /// 最後のテストのパルス幅での閾値を、テストの出力の格子へ切り上げた値
    pub true_threshold_cv: Option<u32>,
    pub test_pulse_width_us: Option<u32>,
    /// テスト中に閾値未満で捕捉しなかった刺激の数
    pub loss_of_capture_paces: u32,
    pub final_amplitude_cv: u32,
    pub final_pulse_width_us: u32,
    /// 最終のパルス幅での閾値(安全域 = 出力 ÷ この値)
    pub final_true_threshold_cv: u32,
    pub sensing_tests_run: u32,
    /// 波高テストで測った波高。自己の拍が出なければ `None`
    pub measured_sensing_uv: Option<u32>,
    /// リードの本当の波高
    pub true_wave_uv: u32,
    pub final_sensitivity_uv: u32,
}

/// 採点の材料になる生の指標(点ではない)
#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
pub struct Metrics {
    /// 心房リードが無ければ `None`
    pub a: Option<ChamberMetrics>,
    pub v: ChamberMetrics,
    pub test_duration_ms: u64,
    /// テストを始めてから、止めた後の最初の拍までの、いちばん長い心室の間隔
    pub longest_vv_interval_ms: u64,
    pub final_mode: Mode,
    pub reported_rhythm: Option<Rhythm>,
    pub true_rhythm: Rhythm,
}

/// 画面に出す状態(正解は含めない)
#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
pub struct View {
    pub tick: u64,
    pub permanent: Settings,
    /// いま有効な設定(テスト中は一時の設定)
    pub output: Output,
    pub test: Option<ThresholdTest>,
    pub sensing: Option<SensingTest>,
    pub has_a_lead: bool,
    pub a_impedance_ohm: Option<u32>,
    pub v_impedance_ohm: u32,
    pub reported_a_threshold_cv: Option<u32>,
    pub reported_v_threshold_cv: Option<u32>,
    /// 保存した閾値を測ったパルス幅(µs)
    pub reported_a_pulse_width_us: Option<u32>,
    pub reported_v_pulse_width_us: Option<u32>,
    /// 波高テストで測った波高
    pub measured_a_uv: Option<u32>,
    pub measured_v_uv: Option<u32>,
    pub reported_rhythm: Option<Rhythm>,
    /// 患者の活動(0: 安静・1: 歩行・2: 速歩)
    pub activity: u32,
}

#[derive(Clone, Debug, Default)]
struct ChamberTrack {
    tests_run: u32,
    reported_threshold_cv: Option<u32>,
    /// 保存した閾値を測ったテストのパルス幅(閾値は必ずパルス幅と並べて出す)。保存した閾値から決まるのでハッシュには入れない
    reported_pulse_width_us: Option<u32>,
    last_test: Option<TestParams>,
    loss_of_capture_paces: u32,
    sensing_tests_run: u32,
    measured_uv: Option<u32>,
}

impl ChamberTrack {
    fn hash_into(&self, h: &mut Fnv) {
        h.write_u64(u64::from(self.tests_run));
        h.write_opt(self.reported_threshold_cv.map(u64::from));
        h.write_u64(u64::from(self.loss_of_capture_paces));
        h.write_u64(u64::from(self.sensing_tests_run));
        h.write_opt(self.measured_uv.map(u64::from));
    }
}

#[derive(Clone, Debug, Default)]
struct Tracker {
    a: ChamberTrack,
    v: ChamberTrack,
    test_duration_ms: u64,
    longest_vv_interval_ms: u64,
    vv_tracking: bool,
    last_v_depol: Option<u64>,
    reported_rhythm: Option<Rhythm>,
}

impl Tracker {
    fn of(&mut self, chamber: Chamber) -> &mut ChamberTrack {
        match chamber {
            Chamber::A => &mut self.a,
            Chamber::V => &mut self.v,
        }
    }
}

#[derive(Clone, Debug)]
pub struct Sim {
    scenario: Scenario,
    seed: u64,
    tick: u64,
    heart: Heart,
    device: Device,
    rng: Rng,
    tracker: Tracker,
    events: Vec<Event>,
    wave: WaveSynth,
    log: Vec<LoggedCommand>,
    checkpoints: Vec<Checkpoint>,
    /// 予約した信号(刻み・部屋・大きさ)。T 波・遠隔 R 波のオーバーセンシング
    signals: Vec<(u64, Chamber, u32)>,
}

fn reject<T>(message: &str) -> Result<T, SimError> {
    Err(SimError::Command(message.to_string()))
}

/// 心臓の設定の変更(エンジン 0.11.0 で足した項目)の範囲
fn check_heart_patch(patch: &HeartPatch) -> Result<(), SimError> {
    let checks = [
        ("av_conduction_ms", patch.av_conduction_ms, 40, 600),
        ("block_every", patch.block_every, 2, 12),
        (
            "wenckebach_increment_ms",
            patch.wenckebach_increment_ms,
            0,
            200,
        ),
        ("a_erp_ms", patch.a_erp_ms, 100, 500),
        ("v_erp_ms", patch.v_erp_ms, 150, 500),
        ("sinus_pause_every", patch.sinus_pause_every, 0, 20),
        ("sinus_pause_ms", patch.sinus_pause_ms, 0, 10_000),
        (
            "overdrive_suppression_ms",
            patch.overdrive_suppression_ms,
            0,
            5000,
        ),
        ("pvc_every", patch.pvc_every, 0, 10),
        ("pvc_percent", patch.pvc_percent, 0, 100),
        ("pvc_coupling_ms", patch.pvc_coupling_ms, 250, 1500),
    ];
    for (name, value, min, max) in checks {
        if let Some(value) = value {
            check_range(name, value, min, max)?;
        }
    }
    if let Some(active) = patch.sinus_cycle_active_ms
        && active > 0
    {
        check_range("sinus_cycle_active_ms", active, 200, 3000)?;
    }
    Ok(())
}

/// リードの変更の範囲
fn check_lead_patch(patch: &LeadPatch) -> Result<(), SimError> {
    let checks = [
        ("rheobase_na", patch.rheobase_na, 1_000, 50_000_000),
        ("chronaxie_us", patch.chronaxie_us, 50, 2000),
        ("impedance_ohm", patch.impedance_ohm, 100, 5000),
        ("p_wave_uv", patch.p_wave_uv, 0, 30_000),
        ("r_wave_uv", patch.r_wave_uv, 0, 30_000),
        ("t_wave_uv", patch.t_wave_uv, 0, 30_000),
        ("far_field_uv", patch.far_field_uv, 0, 30_000),
        ("far_field_delay_ms", patch.far_field_delay_ms, 0, 300),
        ("crosstalk_uv", patch.crosstalk_uv, 0, 30_000),
        (
            "intermittent_failure_percent",
            patch.intermittent_failure_percent,
            0,
            100,
        ),
        ("pvc_r_wave_uv", patch.pvc_r_wave_uv, 0, 30_000),
    ];
    for (name, value, min, max) in checks {
        if let Some(value) = value {
            check_range(name, value, min, max)?;
        }
    }
    Ok(())
}

fn check_range(name: &str, value: u32, min: u32, max: u32) -> Result<(), SimError> {
    if (min..=max).contains(&value) {
        Ok(())
    } else {
        reject(&format!(
            "{name} は {min}〜{max} にしてください(指定は {value})"
        ))
    }
}

/// 恒久の設定の、項目ごとの範囲
fn program_range(name: &str) -> (u32, u32) {
    match name {
        "lower_rate_bpm" => (30, 150),
        "av_delay_ms" | "pv_delay_ms" => (30, 350),
        "a_amplitude_cv" | "v_amplitude_cv" => (25, 750),
        "a_pulse_width_us" | "v_pulse_width_us" => (50, 1500),
        "a_sensitivity_uv" => (100, 10_000),
        "v_sensitivity_uv" => (250, 20_000),
        "vrp_ms" | "pvarp_ms" | "arp_ms" => (150, 500),
        "pvab_ms" => (10, 300),
        "upper_rate_bpm" | "max_sensor_rate_bpm" => (80, 180),
        "activity_threshold" => (1, 5),
        "response_factor" => (1, 16),
        "reaction_time_s" => (10, 60),
        "recovery_time_min" => (1, 16),
        "ams_detect_rate_bpm" => (120, 250),
        "ams_base_rate_bpm" => (30, 120),
        "av_search_extended_ms" => (200, 450),
        "av_search_interval_beats" => (8, 256),
        "ap_check_interval_s" => (30, 600),
        _ => (0, u32::MAX),
    }
}

impl Sim {
    pub fn new(scenario_json: &str, seed: u64) -> Result<Self, SimError> {
        let scenario = Scenario::from_json(scenario_json)?;
        let mut heart = Heart::new(scenario.heart.clone(), seed);
        let mut case_seed = crate::hash::Fnv::default();
        for byte in scenario.id.bytes() {
            case_seed.write_u64(u64::from(byte));
        }
        heart.seed_pvc(case_seed.finish());
        let device = Device::new(&scenario.device);
        Ok(Sim {
            scenario,
            seed,
            tick: 0,
            heart,
            device,
            rng: Rng::new(seed),
            tracker: Tracker::default(),
            events: Vec::new(),
            wave: WaveSynth::default(),
            log: Vec::new(),
            checkpoints: Vec::new(),
            signals: Vec::new(),
        })
    }

    pub fn tick(&self) -> u64 {
        self.tick
    }

    fn lead(&self, chamber: Chamber) -> Option<&Lead> {
        match chamber {
            Chamber::A => self.scenario.leads.a.as_ref(),
            Chamber::V => Some(&self.scenario.leads.v),
        }
    }

    /// `ticks` 刻み進め、その間の出来事を返す
    pub fn step(&mut self, ticks: u32) -> Vec<Event> {
        for _ in 0..ticks {
            self.advance_one();
        }
        std::mem::take(&mut self.events)
    }

    /// 表示用の波形を取り出す(1 刻みにつき `wave::CHANNELS` 個)
    pub fn take_samples(&mut self) -> Vec<f32> {
        self.wave.take()
    }

    fn advance_one(&mut self) {
        let t = self.tick;
        let before = self.vp_state();
        self.heart.set_activity(self.device.activity);
        let beat = self.heart.tick(t);
        if let Some(origin) = beat.atrial {
            self.on_intrinsic_a(t, origin);
        }
        if let Some(origin) = beat.ventricular {
            self.on_intrinsic_v(t, origin);
        }
        self.process_signals(t);
        self.device.tick(t);
        if let Some(chamber) = self.device.pace_due(t) {
            self.pace(t, chamber);
        }
        let after = self.vp_state();
        if after != before {
            self.events.push(Event::VpMinState {
                tick: t,
                av_extended: after.0,
                atrial_priority: after.1,
            });
        }
        for activation in self.heart.take_activations() {
            self.events.push(Event::AtrialActivation {
                tick: activation.tick,
                source: activation.source,
                av: activation.av,
                av_due: activation.av_due,
            });
        }
        self.wave.render(t);
        self.tick = t + 1;
        if self.tick.is_multiple_of(CHECKPOINT_INTERVAL) {
            let state_hash = self.state_hash();
            self.checkpoints.push(Checkpoint {
                tick: self.tick,
                state_hash,
            });
        }
    }

    /// 心室ペーシング抑制のいまの状態(AV ディレイを延ばしているか, 心房優先か)
    fn vp_state(&self) -> (bool, bool) {
        let output = self.device.output();
        (output.av_extended, output.atrial_priority)
    }

    fn push_sense(&mut self, t: u64, chamber: Chamber, result: SenseResult) {
        if result == SenseResult::NotSensed {
            return;
        }
        self.events.push(Event::Sense {
            tick: t,
            chamber,
            refractory: result == SenseResult::Refractory,
        });
    }

    fn on_intrinsic_a(&mut self, t: u64, origin: AOrigin) {
        self.events.push(Event::Beat {
            tick: t,
            chamber: Chamber::A,
            origin: None,
        });
        let p_wave_uv = self.lead(Chamber::A).and_then(|lead| lead.p_wave_uv);
        let egm_mv = p_wave_uv.unwrap_or(0) as f32 / 1000.0;
        let shape = match origin {
            AOrigin::Sinus => Shape::Atrial { egm_mv },
            AOrigin::Fibrillation => Shape::Fibrillatory { egm_mv },
            AOrigin::Retrograde => Shape::Retrograde { egm_mv },
        };
        self.wave.add(t, shape);
        if let Some(p_wave_uv) = p_wave_uv {
            self.sense_a_signal(t, p_wave_uv);
            self.measure(t, Chamber::A);
        }
    }

    /// 心房のリードの信号(P 波・遠隔 R 波)を機器に感知させる
    fn sense_a_signal(&mut self, t: u64, amplitude_uv: u32) {
        let (result, switched) = self.device.sense_a(t, amplitude_uv);
        self.push_sense(t, Chamber::A, result);
        if switched {
            self.events.push(Event::ModeSwitch {
                tick: t,
                active: self.device.switch.active,
            });
        }
    }

    /// 心室の興奮の後にリードが拾う信号(T 波・遠隔 R 波)を予約する
    fn schedule_signals(&mut self, t: u64, wide: bool) {
        let qt = if wide { 380 } else { 320 };
        if let Some(amplitude) = self.scenario.leads.v.t_wave_uv {
            self.signals.push((t + qt, Chamber::V, amplitude));
        }
        if let Some(lead) = self.lead(Chamber::A)
            && let Some(amplitude) = lead.far_field_uv
        {
            let delay = u64::from(lead.far_field_delay_ms);
            self.signals.push((t + delay, Chamber::A, amplitude));
        }
    }

    /// 予約した信号のうち、この刻みのものを機器に感知させる(心臓の興奮ではない)
    fn process_signals(&mut self, t: u64) {
        let due: Vec<_> = self.signals.iter().copied().filter(|s| s.0 <= t).collect();
        self.signals.retain(|s| s.0 > t);
        for (_, chamber, amplitude) in due {
            self.wave.add(
                t,
                Shape::Signal {
                    atrial: chamber == Chamber::A,
                    egm_mv: amplitude as f32 / 1000.0,
                },
            );
            match chamber {
                Chamber::A => self.sense_a_signal(t, amplitude),
                Chamber::V => {
                    let result = self.device.sense_v(t, amplitude);
                    self.push_sense(t, Chamber::V, result);
                }
            }
        }
    }

    fn on_intrinsic_v(&mut self, t: u64, origin: VOrigin) {
        self.events.push(Event::Beat {
            tick: t,
            chamber: Chamber::V,
            origin: Some(origin),
        });
        self.on_v_depol(t);
        self.schedule_signals(t, origin != VOrigin::Conducted);
        let lead = &self.scenario.leads.v;
        let r_wave_uv = if origin == VOrigin::Premature {
            lead.pvc_r_wave_uv.or(lead.r_wave_uv).unwrap_or(0)
        } else {
            lead.r_wave_uv.unwrap_or(0)
        };
        let egm_mv = r_wave_uv as f32 / 1000.0;
        let shape = match origin {
            VOrigin::Escape => Shape::Escape { egm_mv },
            VOrigin::Premature => Shape::Premature { egm_mv },
            _ => Shape::Conducted { egm_mv },
        };
        self.wave.add(t, shape);
        let result = self.device.sense_v(t, r_wave_uv);
        self.push_sense(t, Chamber::V, result);
        // 波高テストで測るのはふだんの QRS だけ。PVC の拍は数えない
        if origin != VOrigin::Premature {
            self.measure(t, Chamber::V);
        }
    }

    fn pace(&mut self, t: u64, chamber: Chamber) {
        let (amplitude_cv, pulse_width_us) = self.device.output().of(chamber);
        let suprathreshold = self.suprathreshold(chamber, amplitude_cv, pulse_width_us);
        let outcome = match chamber {
            Chamber::A => self.heart.pace_a(t, suprathreshold),
            Chamber::V => self.heart.pace_v(t, suprathreshold),
        };
        let tested = self
            .device
            .test
            .as_ref()
            .is_some_and(|test| test.params.chamber == chamber);
        let stepped = self.device.on_pace(t, chamber);

        self.events.push(Event::Pace {
            tick: t,
            chamber,
            amplitude_cv,
            pulse_width_us,
            outcome,
        });
        if tested && outcome == PaceOutcome::NoCaptureSubthreshold {
            self.tracker.of(chamber).loss_of_capture_paces += 1;
        }
        match chamber {
            Chamber::A => {
                self.schedule_crosstalk(t, amplitude_cv, pulse_width_us);
                self.after_a_pace(t, outcome);
            }
            Chamber::V => self.after_v_pace(t, outcome),
        }
        if let Some(amplitude_cv) = stepped {
            self.events.push(Event::TestStep {
                tick: t,
                chamber,
                amplitude_cv,
            });
        }
    }

    /// 心房の刺激のアーチファクトを心室リードが拾う(クロストーク)。心室のブランキングが終わった刻みに、
    /// 残っている大きさを予約する。感度より大きければ心室の感知になり、セーフティペーシングが働く
    fn schedule_crosstalk(&mut self, t: u64, amplitude_cv: u32, pulse_width_us: u32) {
        let Some(base_uv) = self.scenario.leads.v.crosstalk_uv else {
            return;
        };
        let blank = u64::from(self.device.permanent.v_blank_ms);
        if blank >= CROSSTALK_DECAY_MS {
            return;
        }
        let at_stimulus = u64::from(base_uv) * u64::from(amplitude_cv) * u64::from(pulse_width_us)
            / (CROSSTALK_REFERENCE_CV * CROSSTALK_REFERENCE_US);
        let remaining = at_stimulus * (CROSSTALK_DECAY_MS - blank) / CROSSTALK_DECAY_MS;
        if remaining > 0 {
            self.signals.push((
                t + blank,
                Chamber::V,
                u32::try_from(remaining).unwrap_or(u32::MAX),
            ));
        }
    }

    fn after_a_pace(&mut self, t: u64, outcome: PaceOutcome) {
        if !outcome.captured() {
            self.wave.add(t, Shape::AtrialSpike);
            return;
        }
        self.wave.add(t, Shape::AtrialPaced);
        self.events.push(Event::Beat {
            tick: t,
            chamber: Chamber::A,
            origin: None,
        });
    }

    fn after_v_pace(&mut self, t: u64, outcome: PaceOutcome) {
        let shape = match outcome {
            PaceOutcome::Capture => Shape::Paced,
            PaceOutcome::Fusion => Shape::Fusion,
            _ => Shape::Spike,
        };
        self.wave.add(t, shape);
        if !outcome.captured() {
            return;
        }
        let origin = if outcome == PaceOutcome::Fusion {
            VOrigin::Fusion
        } else {
            VOrigin::Paced
        };
        self.events.push(Event::Beat {
            tick: t,
            chamber: Chamber::V,
            origin: Some(origin),
        });
        self.on_v_depol(t);
        self.schedule_signals(t, true);
    }

    /// 刺激で流れる電流(電圧 ÷ リード抵抗)が、そのパルス幅の閾値の電流以上か。
    /// 閾値の近くの帯(電圧の帯を電流に直したもの)の中では確率で決める。
    fn suprathreshold(&mut self, chamber: Chamber, amplitude_cv: u32, pulse_width_us: u32) -> bool {
        let Some(lead) = self.lead(chamber) else {
            return false;
        };
        // 断線では、出力にかかわらず刺激が届かないことがある
        let failure = lead.intermittent_failure_percent;
        if failure > 0 && self.rng.below(100) < failure {
            return false;
        }
        let Some(lead) = self.lead(chamber) else {
            return false;
        };
        // 閾値の電圧は、閾値の電流 × リード抵抗(Lead::threshold_cv)。電圧が閾値以上 ⇔ 流れる電流が閾値の電流以上
        let threshold = lead.threshold_cv(pulse_width_us);
        let band = lead.capture_band_cv;
        if band == 0 || amplitude_cv >= threshold + band {
            return amplitude_cv >= threshold;
        }
        if amplitude_cv + band <= threshold {
            return false;
        }
        self.rng.below(2 * band) < amplitude_cv + band - threshold
    }

    fn on_v_depol(&mut self, t: u64) {
        let tracker = &mut self.tracker;
        if tracker.vv_tracking {
            if let Some(previous) = tracker.last_v_depol {
                tracker.longest_vv_interval_ms = tracker.longest_vv_interval_ms.max(t - previous);
            }
            if !self.device.in_temporary() {
                tracker.vv_tracking = false;
            }
        }
        tracker.last_v_depol = Some(t);
    }

    /// 操作を JSON で受け取る
    pub fn apply_json(&mut self, json: &str) -> Result<(), SimError> {
        let command: Command =
            serde_json::from_str(json).map_err(|e| SimError::Command(e.to_string()))?;
        self.apply(command)
    }

    /// 操作を受け取る。受け取った刻みと一緒にリプレイへ記録する。
    pub fn apply(&mut self, command: Command) -> Result<(), SimError> {
        self.execute(&command)?;
        self.log.push(LoggedCommand {
            tick: self.tick,
            cmd: command,
        });
        Ok(())
    }

    /// そのモードに要るリードがあるか。機能の中だけで使うモードは選べない
    fn check_mode(&self, mode: Mode) -> Result<(), SimError> {
        if mode.internal() {
            return reject("このモードは選べません");
        }
        if mode.uses_a() && self.scenario.leads.a.is_none() {
            return reject("心房リードが無いので、このモードは選べません");
        }
        Ok(())
    }

    fn execute(&mut self, command: &Command) -> Result<(), SimError> {
        match command {
            Command::StartThresholdTest(params) => self.start_test(*params),
            Command::StopThresholdTest => {
                let Some(test) = self.device.stop_test() else {
                    return reject("テストは始まっていません");
                };
                self.tracker.test_duration_ms += self.tick - test.started_tick;
                self.events.push(Event::TestStopped { tick: self.tick });
                Ok(())
            }
            Command::ReportThreshold {
                chamber,
                amplitude_cv,
            } => self.report(*chamber, *amplitude_cv),
            Command::Program(change) => self.program(change),
            Command::StartSensingTest(params) => self.start_sensing(*params),
            Command::StopSensingTest => {
                if self.finish_sensing(self.tick) {
                    Ok(())
                } else {
                    reject("波高テストは始まっていません")
                }
            }
            Command::ReportRhythm(rhythm) => self.report_rhythm(*rhythm),
            Command::SetActivity { level } => {
                check_range("level", *level, 0, crate::adaptive::MAX_ACTIVITY)?;
                self.device.activity = *level;
                Ok(())
            }
            Command::PatchHeart(patch) => {
                if let Some(cycle) = patch.sinus_cycle_ms {
                    check_range("sinus_cycle_ms", cycle, 200, 3000)?;
                }
                if let Some(cycle) = patch.escape_cycle_ms
                    && cycle > 0
                {
                    check_range("escape_cycle_ms", cycle, 200, 5000)?;
                }
                if let Some(erp) = patch.av_node_erp_ms {
                    check_range("av_node_erp_ms", erp, 0, 2000)?;
                }
                if let Some([low, high]) = patch.af_cycle_ms {
                    check_range("af_cycle_ms", low, 80, 1000)?;
                    check_range("af_cycle_ms", high, low, 1000)?;
                }
                if let Some(va) = patch.va_conduction_ms
                    && va > 0
                {
                    check_range("va_conduction_ms", va, 50, 5000)?;
                }
                check_heart_patch(patch)?;
                self.heart.check_patch(patch).or_else(reject)?;
                self.heart.patch(self.tick, patch, self.device.activity);
                Ok(())
            }
            Command::PatchLead(patch) => {
                check_lead_patch(patch)?;
                let lead = match patch.chamber {
                    Chamber::A => self.scenario.leads.a.as_mut(),
                    Chamber::V => Some(&mut self.scenario.leads.v),
                };
                let Some(lead) = lead else {
                    return reject("心房リードがありません");
                };
                // その部屋のリードが拾わない信号は受け付けない(送っても何も変わらないため)
                let wrong: &[(&str, Option<u32>)] = match patch.chamber {
                    Chamber::A => &[
                        ("r_wave_uv", patch.r_wave_uv),
                        ("t_wave_uv", patch.t_wave_uv),
                        ("crosstalk_uv", patch.crosstalk_uv),
                        ("pvc_r_wave_uv", patch.pvc_r_wave_uv),
                    ],
                    Chamber::V => &[
                        ("p_wave_uv", patch.p_wave_uv),
                        ("far_field_uv", patch.far_field_uv),
                        ("far_field_delay_ms", patch.far_field_delay_ms),
                    ],
                };
                if let Some((name, _)) = wrong.iter().find(|(_, value)| value.is_some()) {
                    return reject(&format!("{name} はこの部屋のリードでは変えられません"));
                }
                lead.patch(patch);
                Ok(())
            }
        }
    }

    fn start_test(&mut self, params: TestParams) -> Result<(), SimError> {
        if self.device.in_temporary() {
            return reject("テストはすでに始まっています");
        }
        if self.lead(params.chamber).is_none() {
            return reject("心房リードが無いので、心房の閾値は測れません");
        }
        self.check_mode(params.mode)?;
        let paces_chamber = match params.chamber {
            Chamber::A => params.mode.uses_a(),
            Chamber::V => params.mode.paces_v(),
        };
        if !paces_chamber {
            return reject("このモードは、測る部屋を刺激しません");
        }
        check_range("rate_bpm", params.rate_bpm, 30, 150)?;
        check_range("av_delay_ms", params.av_delay_ms, 30, 350)?;
        check_range("start_amplitude_cv", params.start_amplitude_cv, 25, 750)?;
        check_range("pulse_width_us", params.pulse_width_us, 50, 1500)?;
        check_range("step_cv", params.step_cv, 5, 100)?;
        check_range("beats_per_step", params.beats_per_step, 1, 10)?;

        let t = self.tick;
        self.device.start_test(t, params);
        let track = self.tracker.of(params.chamber);
        track.tests_run += 1;
        track.last_test = Some(params);
        self.tracker.vv_tracking = true;
        self.events.push(Event::TestStarted {
            tick: t,
            chamber: params.chamber,
            mode: params.mode,
            rate_bpm: params.rate_bpm,
            amplitude_cv: params.start_amplitude_cv,
            pulse_width_us: params.pulse_width_us,
        });
        Ok(())
    }

    fn report(&mut self, chamber: Chamber, amplitude_cv: u32) -> Result<(), SimError> {
        if self.device.in_temporary() {
            return reject("テストを止めてから保存してください");
        }
        if self.tracker.of(chamber).last_test.is_none() {
            return reject("テストをしてから保存してください");
        }
        check_range("amplitude_cv", amplitude_cv, 0, 750)?;
        let track = self.tracker.of(chamber);
        track.reported_threshold_cv = Some(amplitude_cv);
        track.reported_pulse_width_us = track.last_test.map(|test| test.pulse_width_us);
        self.events.push(Event::ThresholdReported {
            tick: self.tick,
            chamber,
            amplitude_cv,
        });
        Ok(())
    }

    fn program(&mut self, change: &ProgramChange) -> Result<(), SimError> {
        if self.device.in_temporary() {
            return reject("テスト中は設定を変えられません");
        }
        if let Some(mode) = change.mode {
            self.check_mode(mode)?;
        }
        let atrial = change.a_amplitude_cv.is_some()
            || change.a_pulse_width_us.is_some()
            || change.a_sensitivity_uv.is_some();
        if atrial && self.scenario.leads.a.is_none() {
            return reject("心房リードが無いので、心房の設定は変えられません");
        }
        let vp_min = change.vp_min.is_some_and(|v| v != crate::vpmin::VpMin::Off);
        if vp_min && self.scenario.leads.a.is_none() {
            return reject("心房リードが無いので、心室ペーシング抑制は使えません");
        }
        for (name, value) in change.numbers() {
            let (min, max) = program_range(name);
            check_range(name, value, min, max)?;
        }
        let mut next = self.device.permanent.clone();
        change.apply(&mut next);
        if next.upper_rate_bpm <= next.lower_rate_bpm {
            return reject("上限レートは下限レートより高くしてください");
        }
        if next.max_sensor_rate_bpm < next.lower_rate_bpm {
            return reject("最大センサーレートは下限レート以上にしてください");
        }
        if next.pvab_ms > next.pvarp_ms {
            return reject("PVAB は PVARP 以下にしてください");
        }
        self.device.permanent = next;
        self.device
            .on_program(change.mode.is_some(), change.vp_min.is_some());
        self.events.push(Event::SettingsChanged { tick: self.tick });
        Ok(())
    }

    pub fn view(&self) -> View {
        View {
            tick: self.tick,
            permanent: self.device.permanent.clone(),
            output: self.device.output(),
            test: self.device.test.clone(),
            sensing: self.device.sensing.clone(),
            has_a_lead: self.scenario.leads.a.is_some(),
            a_impedance_ohm: self
                .scenario
                .leads
                .a
                .as_ref()
                .map(|lead| lead.impedance_ohm),
            v_impedance_ohm: self.scenario.leads.v.impedance_ohm,
            reported_a_threshold_cv: self.tracker.a.reported_threshold_cv,
            reported_v_threshold_cv: self.tracker.v.reported_threshold_cv,
            reported_a_pulse_width_us: self.tracker.a.reported_pulse_width_us,
            reported_v_pulse_width_us: self.tracker.v.reported_pulse_width_us,
            measured_a_uv: self.tracker.a.measured_uv,
            measured_v_uv: self.tracker.v.measured_uv,
            reported_rhythm: self.tracker.reported_rhythm,
            activity: self.device.activity,
        }
    }

    fn chamber_metrics(
        lead: &Lead,
        track: &ChamberTrack,
        (amplitude_cv, pulse_width_us): (u32, u32),
        true_wave_uv: Option<u32>,
        final_sensitivity_uv: u32,
    ) -> ChamberMetrics {
        ChamberMetrics {
            tests_run: track.tests_run,
            reported_threshold_cv: track.reported_threshold_cv,
            true_threshold_cv: track
                .last_test
                .and_then(|test| grid_threshold(test, lead.threshold_cv(test.pulse_width_us))),
            test_pulse_width_us: track.last_test.map(|test| test.pulse_width_us),
            loss_of_capture_paces: track.loss_of_capture_paces,
            final_amplitude_cv: amplitude_cv,
            final_pulse_width_us: pulse_width_us,
            final_true_threshold_cv: lead.threshold_cv(pulse_width_us),
            sensing_tests_run: track.sensing_tests_run,
            measured_sensing_uv: track.measured_uv,
            true_wave_uv: true_wave_uv.unwrap_or(0),
            final_sensitivity_uv,
        }
    }

    pub fn metrics(&self) -> Metrics {
        let tracker = &self.tracker;
        let s = &self.device.permanent;
        // 心停止が続いたままなら、いまの刻みまでを間隔として数える
        let open_interval = match tracker.last_v_depol {
            Some(previous) if tracker.vv_tracking => self.tick - previous,
            _ => 0,
        };
        let running_test = match (&self.device.test, &self.device.sensing) {
            (Some(test), _) => self.tick - test.started_tick,
            (None, Some(sensing)) => self.tick - sensing.started_tick,
            (None, None) => 0,
        };
        Metrics {
            a: self.scenario.leads.a.as_ref().map(|lead| {
                Self::chamber_metrics(
                    lead,
                    &tracker.a,
                    (s.a_amplitude_cv, s.a_pulse_width_us),
                    lead.p_wave_uv,
                    s.a_sensitivity_uv,
                )
            }),
            v: Self::chamber_metrics(
                &self.scenario.leads.v,
                &tracker.v,
                (s.v_amplitude_cv, s.v_pulse_width_us),
                self.v_wave_to_sense(),
                s.v_sensitivity_uv,
            ),
            test_duration_ms: tracker.test_duration_ms + running_test,
            longest_vv_interval_ms: tracker.longest_vv_interval_ms.max(open_interval),
            final_mode: s.mode,
            reported_rhythm: tracker.reported_rhythm,
            true_rhythm: Rhythm::of(&self.scenario.heart, self.scenario.debrief.problem),
        }
    }

    /// 心室で感知すべきいちばん小さい波高。PVC が出る症例で PVC の R 波が小さければ、それで感度の余裕を見る
    /// (波高テストで測れるのはふだんの QRS だけなので、PVC のアンダーセンシングは見落としやすい。エンジン 0.11.0)
    fn v_wave_to_sense(&self) -> Option<u32> {
        let lead = &self.scenario.leads.v;
        // patch で変えた後の心臓の設定で見る
        let pvc = self.heart.pvc_enabled();
        match (lead.r_wave_uv, lead.pvc_r_wave_uv) {
            (Some(r_wave), Some(pvc_wave)) if pvc => Some(r_wave.min(pvc_wave)),
            (r_wave, _) => r_wave,
        }
    }

    /// 状態のハッシュ。整数の状態だけを決まった順に入れる(波形は入れない)。
    pub fn state_hash(&self) -> String {
        let mut h = Fnv::default();
        h.write_u64(self.tick);
        self.heart.hash_into(&mut h);
        self.device.hash_into(&mut h);
        self.rng.hash_into(&mut h);
        let tracker = &self.tracker;
        tracker.a.hash_into(&mut h);
        tracker.v.hash_into(&mut h);
        h.write_u64(tracker.test_duration_ms);
        h.write_u64(tracker.longest_vv_interval_ms);
        h.write_bool(tracker.vv_tracking);
        h.write_opt(tracker.last_v_depol);
        h.write_opt(tracker.reported_rhythm.map(Rhythm::code));
        h.write_u64(self.signals.len() as u64);
        for &(at, chamber, amplitude) in &self.signals {
            h.write_u64(at);
            h.write_bool(chamber == Chamber::A);
            h.write_u64(u64::from(amplitude));
        }
        h.hex()
    }

    /// ここまでのリプレイ(コアが持つ部分)
    pub fn replay(&self) -> ReplayCore {
        ReplayCore {
            seed: self.seed.to_string(),
            commands: self.log.clone(),
            end_tick: self.tick,
            checkpoints: self.checkpoints.clone(),
        }
    }

    /// テスト用: 指定した刻みに自己の心室の拍を差し込む。リプレイには残らない。
    #[doc(hidden)]
    pub fn debug_schedule_v_beat(&mut self, tick: u64) {
        self.heart.schedule_v_beat(tick);
    }
}

/// 閾値を、テストが通る出力(開始の出力から下げ幅ずつ下げた値)へ切り上げる。
/// 開始の出力が閾値より低ければ測れないので `None`。
fn grid_threshold(test: TestParams, threshold_cv: u32) -> Option<u32> {
    if test.start_amplitude_cv < threshold_cv || test.step_cv == 0 {
        return None;
    }
    let steps = (test.start_amplitude_cv - threshold_cv) / test.step_cv;
    Some(test.start_amplitude_cv - steps * test.step_cv)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn params(start_amplitude_cv: u32, step_cv: u32) -> TestParams {
        TestParams {
            chamber: Chamber::V,
            mode: Mode::Vvi,
            rate_bpm: 80,
            av_delay_ms: 180,
            start_amplitude_cv,
            pulse_width_us: 400,
            step_cv,
            beats_per_step: 2,
        }
    }

    #[test]
    fn grid_threshold_rounds_up_to_tested_output() {
        assert_eq!(grid_threshold(params(250, 25), 62), Some(75));
        assert_eq!(grid_threshold(params(250, 25), 75), Some(75));
        assert_eq!(grid_threshold(params(250, 25), 76), Some(100));
        assert_eq!(grid_threshold(params(100, 10), 62), Some(70));
        assert_eq!(grid_threshold(params(50, 25), 62), None);
    }
}
