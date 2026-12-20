//! ペースメーカー(AAI・VVI・DDD・DDI と、非同期の AOO・VOO・DOO)と閾値テスト。仕様は docs/models/pacemaker.md。
//!
//! DDD は心室の出来事を基準に時間を計る。
//! 心室の出来事 →(下限レートの周期 − AV ディレイ)→ 心房の刺激 →(AV ディレイ)→ 心室の刺激。
//! 途中で心房を感知すれば PV ディレイを始め、心室を感知すれば心室の刺激をやめる。
//! DDI は心房を感知しても追従せず、その周期の心房の刺激だけをやめる。

use serde::{Deserialize, Serialize};

use crate::adaptive::{MAX_ACTIVITY, ModeSwitch, Sensor};
use crate::hash::Fnv;
use crate::scenario::{DeviceConfig, Mode};
use crate::vpmin::{PRIORITY_BACKUP_MS, PriorityAction, VpMin, VpMinState};

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Chamber {
    A,
    V,
}

/// 恒久の設定
#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
pub struct Settings {
    pub mode: Mode,
    pub lower_rate_bpm: u32,
    pub av_delay_ms: u32,
    pub a_amplitude_cv: u32,
    pub a_pulse_width_us: u32,
    pub a_sensitivity_uv: u32,
    pub v_amplitude_cv: u32,
    pub v_pulse_width_us: u32,
    pub v_sensitivity_uv: u32,
    pub vrp_ms: u32,
    pub v_blank_ms: u32,
    pub pvarp_ms: u32,
    /// 心室の出来事の後の心房のブランキング(PVAB)
    pub pvab_ms: u32,
    pub arp_ms: u32,
    pub a_blank_ms: u32,
    pub upper_rate_bpm: u32,
    pub pv_delay_ms: u32,
    pub rate_response: bool,
    pub max_sensor_rate_bpm: u32,
    pub activity_threshold: u32,
    pub response_factor: u32,
    pub reaction_time_s: u32,
    pub recovery_time_min: u32,
    pub mode_switch: bool,
    /// PVC 応答: PVC(心房の出来事を挟まない心室の感知)の後だけ PVARP を延ばす(エンジン 0.11.0)
    pub pvc_response: bool,
    /// PMT の停止: AS に追従した上限レートの VP が続いたら、1 拍だけ PVARP を延ばして止める(エンジン 0.11.0)
    pub pmt_intervention: bool,
    pub ams_detect_rate_bpm: u32,
    pub ams_base_rate_bpm: u32,
    pub vp_min: VpMin,
    pub av_search_extended_ms: u32,
    pub av_search_interval_beats: u32,
    pub ap_check_interval_s: u32,
}

/// 恒久の設定の変更を作る。数の項目は `$num`、真偽の項目は `$flag` に並べる
macro_rules! program_change {
    ($($num:ident),* ; $($flag:ident),*) => {
        /// 恒久の設定の変更。書いた項目だけが変わる。
        #[derive(Clone, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
        #[serde(deny_unknown_fields)]
        pub struct ProgramChange {
            #[serde(default, skip_serializing_if = "Option::is_none")]
            pub mode: Option<Mode>,
            #[serde(default, skip_serializing_if = "Option::is_none")]
            pub vp_min: Option<VpMin>,
            $(
                #[serde(default, skip_serializing_if = "Option::is_none")]
                pub $num: Option<u32>,
            )*
            $(
                #[serde(default, skip_serializing_if = "Option::is_none")]
                pub $flag: Option<bool>,
            )*
        }

        impl ProgramChange {
            /// 書いた数の項目(名前と値)
            pub fn numbers(&self) -> Vec<(&'static str, u32)> {
                let mut out = Vec::new();
                $(if let Some(value) = self.$num { out.push((stringify!($num), value)); })*
                out
            }

            pub fn apply(&self, s: &mut Settings) {
                s.mode = self.mode.unwrap_or(s.mode);
                s.vp_min = self.vp_min.unwrap_or(s.vp_min);
                $(s.$num = self.$num.unwrap_or(s.$num);)*
                $(s.$flag = self.$flag.unwrap_or(s.$flag);)*
            }
        }
    };
}

program_change!(
    lower_rate_bpm, av_delay_ms, pv_delay_ms, a_amplitude_cv, a_pulse_width_us, a_sensitivity_uv,
    v_amplitude_cv, v_pulse_width_us, v_sensitivity_uv, vrp_ms, pvarp_ms, pvab_ms, arp_ms, upper_rate_bpm,
    max_sensor_rate_bpm, activity_threshold, response_factor, reaction_time_s, recovery_time_min,
    ams_detect_rate_bpm, ams_base_rate_bpm, av_search_extended_ms, av_search_interval_beats,
    ap_check_interval_s;
    rate_response, mode_switch, pvc_response, pmt_intervention
);

/// 閾値テストの指定。テストの間だけ、モード・レート・房室遅延と、測る部屋の出力を置き換える。
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct TestParams {
    /// 閾値を測る部屋
    pub chamber: Chamber,
    /// テストの間のモード
    pub mode: Mode,
    pub rate_bpm: u32,
    /// テストの間の房室遅延(DDD のときだけ使う)
    pub av_delay_ms: u32,
    pub start_amplitude_cv: u32,
    pub pulse_width_us: u32,
    /// 1 段で下げる幅
    pub step_cv: u32,
    /// 1 段あたりの刺激の数
    pub beats_per_step: u32,
}

/// 波高(感度)テストの指定。テストの間だけ、モード・レート・房室遅延を置き換えて、自己の拍を出す
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct SensingParams {
    /// 波高を測る部屋
    pub chamber: Chamber,
    /// テストの間のモード(測る部屋を感知するもの)
    pub mode: Mode,
    pub rate_bpm: u32,
    /// テストの間の房室遅延(DDD のときだけ使う)
    pub av_delay_ms: u32,
}

/// 進行中の波高テスト
#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
pub struct SensingTest {
    pub params: SensingParams,
    pub started_tick: u64,
    /// ここまでに測った自己の拍の数
    pub beats: u32,
}

/// 進行中の閾値テスト
#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
pub struct ThresholdTest {
    pub params: TestParams,
    /// いまの出力
    pub amplitude_cv: u32,
    /// いまの段で出した刺激の数
    pub paces_in_step: u32,
    pub started_tick: u64,
}

/// いま有効な設定(テスト中は一時の設定)
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
pub struct Output {
    pub mode: Mode,
    pub rate_bpm: u32,
    pub av_delay_ms: u32,
    pub pv_delay_ms: u32,
    /// レート応答で働いているか(テスト中は働かない)
    pub rate_response: bool,
    /// モードスイッチで DDI に切り替わっているか
    pub mode_switched: bool,
    /// 心室ペーシング抑制(AV 延長サーチ型)で AV ディレイを延ばしているか
    pub av_extended: bool,
    /// 心室ペーシング抑制(心房優先型)で心房優先(ADI)になっているか
    pub atrial_priority: bool,
    pub a_amplitude_cv: u32,
    pub a_pulse_width_us: u32,
    pub v_amplitude_cv: u32,
    pub v_pulse_width_us: u32,
}

impl Output {
    /// その部屋の(出力, パルス幅)
    pub fn of(&self, chamber: Chamber) -> (u32, u32) {
        match chamber {
            Chamber::A => (self.a_amplitude_cv, self.a_pulse_width_us),
            Chamber::V => (self.v_amplitude_cv, self.v_pulse_width_us),
        }
    }
}

/// 自己の興奮を感知した結果
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum SenseResult {
    /// 感度未満、ブランキングの中、またはその部屋を見ないモード
    NotSensed,
    /// 不応期の中で感知(タイマーは動かさない)
    Refractory,
    /// 感知(タイマーを動かす)
    Sensed,
}

#[derive(Clone, Debug)]
pub struct Device {
    pub permanent: Settings,
    pub test: Option<ThresholdTest>,
    pub sensing: Option<SensingTest>,
    pub sensor: Sensor,
    pub switch: ModeSwitch,
    pub vpmin: VpMinState,
    /// 患者の活動(0: 安静・1: 歩行・2: 速歩)
    pub activity: u32,
    /// DDI: 前の心室の出来事の後に、心房を感知したか
    a_sensed_since_v: bool,
    last_a_event: u64,
    last_v_event: u64,
    a_blank_until: u64,
    a_refractory_until: u64,
    v_blank_until: u64,
    vrp_until: u64,
    /// DDD: 房室遅延が終わって心室を刺激する刻み
    av_due: Option<u64>,
    /// 二腔: いまの周期の心房の刺激の刻み(心室のセーフティペーシングの窓の起点)。心室の出来事で消す
    last_ap: Option<u64>,
    /// 前の心室の出来事の後に、心房の出来事(AS・AR・AP)があったか。無いまま心室を感知したら PVC と数える
    a_event_since_v: bool,
    /// いまの房室遅延が AS への追従か(PMT の停止の数えに使う)
    tracking: bool,
    /// AS に追従した上限レートの VP が続いた数
    pmt_count: u32,
}

/// PVC 応答・PMT の停止で延ばした PVARP(多くの機種で 400 ms。いまの PVARP のほうが長ければそのまま)
pub const PVC_RESPONSE_PVARP_MS: u32 = 400;

/// PMT の停止: AS に追従した上限レートの VP がこの数だけ続いたら、次の VP の後の PVARP を延ばす
pub const PMT_DETECT_BEATS: u32 = 8;

/// 上限レートの VP と見なす、心室の間隔の上限レートの周期からのゆとり(ms)
const PMT_RATE_TOLERANCE_MS: u64 = 20;

/// 心房の刺激の後、この時間の中で心室に何かを感知したら、心室の刺激をやめずにこの時間で刺激する(心室のセーフティペーシング)。
/// クロストーク(心房の刺激を心室が拾う)で心室の刺激が止まり、心室が止まるのを防ぐ。実機はおおむね 100〜110 ms
pub const SAFETY_PACE_MS: u32 = 110;

impl Device {
    pub fn new(cfg: &DeviceConfig) -> Self {
        Device {
            permanent: Settings {
                mode: cfg.mode,
                lower_rate_bpm: cfg.lower_rate_bpm,
                av_delay_ms: cfg.av_delay_ms,
                a_amplitude_cv: cfg.a_amplitude_cv,
                a_pulse_width_us: cfg.a_pulse_width_us,
                a_sensitivity_uv: cfg.a_sensitivity_uv,
                v_amplitude_cv: cfg.v_amplitude_cv,
                v_pulse_width_us: cfg.v_pulse_width_us,
                v_sensitivity_uv: cfg.v_sensitivity_uv,
                vrp_ms: cfg.vrp_ms,
                v_blank_ms: cfg.v_blank_ms,
                pvarp_ms: cfg.pvarp_ms,
                pvab_ms: cfg.pvab_ms,
                arp_ms: cfg.arp_ms,
                a_blank_ms: cfg.a_blank_ms,
                upper_rate_bpm: cfg.upper_rate_bpm,
                pv_delay_ms: cfg.pv_delay_ms,
                rate_response: cfg.rate_response,
                max_sensor_rate_bpm: cfg.max_sensor_rate_bpm,
                activity_threshold: cfg.activity_threshold,
                response_factor: cfg.response_factor,
                reaction_time_s: cfg.reaction_time_s,
                recovery_time_min: cfg.recovery_time_min,
                mode_switch: cfg.mode_switch,
                pvc_response: cfg.pvc_response,
                pmt_intervention: cfg.pmt_intervention,
                ams_detect_rate_bpm: cfg.ams_detect_rate_bpm,
                ams_base_rate_bpm: cfg.ams_base_rate_bpm,
                vp_min: cfg.vp_min,
                av_search_extended_ms: cfg.av_search_extended_ms,
                av_search_interval_beats: cfg.av_search_interval_beats,
                ap_check_interval_s: cfg.ap_check_interval_s,
            },
            test: None,
            sensing: None,
            sensor: Sensor::new(cfg.lower_rate_bpm),
            switch: ModeSwitch::default(),
            vpmin: VpMinState::default(),
            activity: 0,
            a_sensed_since_v: false,
            last_a_event: 0,
            last_v_event: 0,
            a_blank_until: 0,
            a_refractory_until: 0,
            v_blank_until: 0,
            vrp_until: 0,
            av_due: None,
            last_ap: None,
            a_event_since_v: true,
            tracking: false,
            pmt_count: 0,
        }
    }

    pub fn output(&self) -> Output {
        let s = &self.permanent;
        let switched = self.switch.active;
        let base_rate = if switched {
            s.ams_base_rate_bpm
        } else {
            s.lower_rate_bpm
        };
        let mut output = Output {
            mode: if switched { Mode::Ddi } else { s.mode },
            rate_bpm: if s.rate_response {
                base_rate.max(self.sensor.rate_bpm())
            } else {
                base_rate
            },
            av_delay_ms: s.av_delay_ms,
            pv_delay_ms: s.pv_delay_ms,
            rate_response: s.rate_response,
            mode_switched: switched,
            av_extended: false,
            atrial_priority: false,
            a_amplitude_cv: s.a_amplitude_cv,
            a_pulse_width_us: s.a_pulse_width_us,
            v_amplitude_cv: s.v_amplitude_cv,
            v_pulse_width_us: s.v_pulse_width_us,
        };
        if !switched && s.mode == Mode::Ddd {
            match s.vp_min {
                VpMin::AtrialPriority if self.vpmin.priority => {
                    output.mode = Mode::Adi;
                    output.atrial_priority = true;
                }
                VpMin::AvSearch if self.vpmin.extended => {
                    output.av_delay_ms = s.av_search_extended_ms;
                    output.pv_delay_ms = s.av_search_extended_ms;
                    output.av_extended = true;
                }
                _ => {}
            }
        }
        if let Some(test) = &self.test {
            output.mode = test.params.mode;
            output.av_extended = false;
            output.atrial_priority = false;
            output.rate_bpm = test.params.rate_bpm;
            output.rate_response = false;
            output.mode_switched = false;
            if test.params.mode.is_dual() {
                output.av_delay_ms = test.params.av_delay_ms;
                output.pv_delay_ms = test.params.av_delay_ms;
            }
            match test.params.chamber {
                Chamber::A => {
                    output.a_amplitude_cv = test.amplitude_cv;
                    output.a_pulse_width_us = test.params.pulse_width_us;
                }
                Chamber::V => {
                    output.v_amplitude_cv = test.amplitude_cv;
                    output.v_pulse_width_us = test.params.pulse_width_us;
                }
            }
        }
        if let Some(sensing) = &self.sensing {
            output.mode = sensing.params.mode;
            output.av_extended = false;
            output.atrial_priority = false;
            output.rate_bpm = sensing.params.rate_bpm;
            output.rate_response = false;
            output.mode_switched = false;
            if sensing.params.mode.is_dual() {
                output.av_delay_ms = sensing.params.av_delay_ms;
                output.pv_delay_ms = sensing.params.av_delay_ms;
            }
        }
        output
    }

    /// 一時の設定(閾値テスト・波高テスト)で動いているか
    pub fn in_temporary(&self) -> bool {
        self.test.is_some() || self.sensing.is_some()
    }

    /// 1 刻みごとに呼ぶ。センサーのレートを進める
    pub fn tick(&mut self, t: u64) {
        self.sensor
            .tick(t, &self.permanent, self.activity.min(MAX_ACTIVITY));
        if !self.priority_applies() {
            return;
        }
        if self.vpmin.priority {
            // 心室の休止が下限レートの周期の 2 倍を超えたら、すぐ DDD にして心室を刺激する
            let limit = 2 * Self::interval_ms(&self.output());
            if t >= self.last_v_event + limit {
                self.vpmin.switch_to_ddd(t);
                self.av_due = Some(t);
            }
        } else if self
            .vpmin
            .try_priority(t, self.permanent.ap_check_interval_s)
        {
            self.av_due = None;
            self.last_ap = None;
        }
    }

    /// 心室ペーシング抑制(心房優先型)が働く状態か
    fn priority_applies(&self) -> bool {
        let s = &self.permanent;
        s.mode == Mode::Ddd
            && s.vp_min == VpMin::AtrialPriority
            && !self.in_temporary()
            && !self.switch.active
    }

    /// 心房優先型で、心房の拍を数える。DDD へ切り替えたら、この心房の拍から AV(PV)ディレイで心室を刺激する。
    /// 前の心房の拍が伝わらなかったら、この心房の拍から `PRIORITY_BACKUP_MS` で補充の心室の刺激を入れる
    fn priority_atrium(&mut self, t: u64, delay_ms: u32) {
        if !self.priority_applies() {
            return;
        }
        match self.vpmin.on_atrium(t) {
            PriorityAction::SwitchToDdd => self.av_due = Some(t + u64::from(delay_ms)),
            PriorityAction::Backup => self.av_due = Some(t + u64::from(PRIORITY_BACKUP_MS)),
            PriorityAction::None => {}
        }
    }

    /// 設定を変えた後。モードスイッチが働けない設定になったら解く
    pub fn on_program(&mut self, mode_changed: bool, vp_changed: bool) {
        if !ModeSwitch::eligible(&self.permanent) {
            self.switch.reset();
        }
        if mode_changed || vp_changed {
            self.vpmin.reset();
        }
        if mode_changed {
            self.on_mode_change();
        }
    }

    fn interval_ms(output: &Output) -> u64 {
        60_000 / u64::from(output.rate_bpm.max(1))
    }

    /// PMT の停止: この VP が AS に追従した上限レートの VP なら数え、続いた数に届いたら true(数えは初めに戻す)
    fn count_pmt(&mut self, t: u64, output: &Output) -> bool {
        if !self.permanent.pmt_intervention || output.mode != Mode::Ddd || self.in_temporary() {
            self.pmt_count = 0;
            return false;
        }
        let upper = 60_000 / u64::from(self.permanent.upper_rate_bpm.max(1));
        let at_upper = t <= self.last_v_event + upper + PMT_RATE_TOLERANCE_MS;
        if !(self.tracking && at_upper) {
            self.pmt_count = 0;
            return false;
        }
        self.pmt_count += 1;
        if self.pmt_count > PMT_DETECT_BEATS {
            self.pmt_count = 0;
            return true;
        }
        false
    }

    /// 心室の出来事(刺激・感知)の後の更新
    fn on_v_event(&mut self, t: u64, mode: Mode, paced: bool) {
        if self.permanent.mode == Mode::Ddd && !self.in_temporary() && !self.switch.active {
            let s = &self.permanent;
            self.vpmin
                .on_ventricle(s.vp_min, paced, s.av_search_interval_beats);
        }
        self.last_v_event = t;
        self.vrp_until = t + u64::from(self.permanent.vrp_ms);
        self.av_due = None;
        self.last_ap = None;
        self.a_sensed_since_v = false;
        self.a_event_since_v = false;
        self.tracking = false;
        // 心房優先(ADI)も、心室の拍の後の逆行性の P 波を心房の拍と数えないように PVARP を置く
        if mode.is_dual() || mode == Mode::Adi {
            self.a_refractory_until = t + u64::from(self.permanent.pvarp_ms);
            // PVAB の間は、心房は何も感知しない(遠隔 R 波を AR として数えず、モードスイッチにも数えない)
            self.a_blank_until = self
                .a_blank_until
                .max(t + u64::from(self.permanent.pvab_ms));
        }
    }

    /// 自己の心房の興奮(波高 `p_wave_uv`)を感知する。2 つ目の値は、モードスイッチが切り替わったか
    pub fn sense_a(&mut self, t: u64, p_wave_uv: u32) -> (SenseResult, bool) {
        let result = self.sense_a_inner(t, p_wave_uv);
        if result != SenseResult::NotSensed {
            self.a_event_since_v = true;
        }
        // モードスイッチは、不応期の中の感知も数える(速い心房の興奮は不応期に入りやすい)
        let eligible = result != SenseResult::NotSensed
            && !self.in_temporary()
            && ModeSwitch::eligible(&self.permanent);
        let switched = eligible && self.switch.on_atrial(t, &self.permanent);
        if switched {
            // AP の後の房室遅延の中なら、その VP は DDI でも出す(心房を刺激した周期)。AS に追従する予定だけを捨てる
            if self.last_ap.is_none() {
                self.av_due = None;
            }
            // 切り替えのきっかけの感知(不応期の中も)は、DDI になったこの周期の心房の感知として数える(心房を続けて刺激しない)
            self.a_sensed_since_v = true;
        }
        (result, switched)
    }

    fn sense_a_inner(&mut self, t: u64, p_wave_uv: u32) -> SenseResult {
        let output = self.output();
        if !output.mode.uses_a()
            || !output.mode.senses()
            || p_wave_uv < self.permanent.a_sensitivity_uv
            || t < self.a_blank_until
        {
            return SenseResult::NotSensed;
        }
        // DDD では、房室遅延の間も心房は不応期
        if t < self.a_refractory_until || self.av_due.is_some() {
            return SenseResult::Refractory;
        }
        self.last_a_event = t;
        self.priority_atrium(t, self.permanent.pv_delay_ms);
        if output.mode == Mode::Ddd {
            // 上限のレートより速くは心室を刺激しない
            let upper = 60_000 / u64::from(self.permanent.upper_rate_bpm.max(1));
            let due = (t + u64::from(output.pv_delay_ms)).max(self.last_v_event + upper);
            self.av_due = Some(due);
            self.tracking = true;
        } else if output.mode == Mode::Ddi {
            // 追従しない。この周期の心房の刺激だけをやめる
            self.a_sensed_since_v = true;
        } else {
            self.a_refractory_until = t + u64::from(self.permanent.arp_ms);
        }
        SenseResult::Sensed
    }

    /// 自己の心室の興奮(波高 `r_wave_uv`)を感知する
    pub fn sense_v(&mut self, t: u64, r_wave_uv: u32) -> SenseResult {
        let mode = self.output().mode;
        if !mode.uses_v()
            || !mode.senses()
            || r_wave_uv < self.permanent.v_sensitivity_uv
            || t < self.v_blank_until
        {
            return SenseResult::NotSensed;
        }
        if t < self.vrp_until {
            return SenseResult::Refractory;
        }
        // 心房の刺激の直後の窓で感知したら、心室の刺激をやめずにセーフティペーシングにする
        if let (Some(ap), Some(due)) = (self.last_ap, self.av_due)
            && t < ap + u64::from(SAFETY_PACE_MS)
        {
            self.av_due = Some(due.min(ap + u64::from(SAFETY_PACE_MS)));
            return SenseResult::Sensed;
        }
        // 心房優先(ADI)でも、心房の刺激の直後の窓の感知は伝導と数えない(クロストークを伝導と見て、補充の刺激と
        // DDD への切り替えを止めないため。補充の心室の刺激の予定があれば、上でセーフティペーシングにする)
        if mode == Mode::Adi
            && self
                .last_ap
                .is_some_and(|ap| t < ap + u64::from(SAFETY_PACE_MS))
        {
            return SenseResult::Sensed;
        }
        let pvc = !self.a_event_since_v;
        self.pmt_count = 0;
        self.on_v_event(t, mode, false);
        // PVC 応答: 心房の出来事を挟まない心室の感知の後だけ、逆行性の P 波を追従しないように PVARP を延ばす
        if pvc && self.permanent.pvc_response && mode.is_dual() {
            self.a_refractory_until = self
                .a_refractory_until
                .max(t + u64::from(PVC_RESPONSE_PVARP_MS));
        }
        SenseResult::Sensed
    }

    /// この刻みに刺激する部屋
    pub fn pace_due(&self, t: u64) -> Option<Chamber> {
        let output = self.output();
        let interval = Self::interval_ms(&output);
        match output.mode {
            Mode::Vvi | Mode::Voo => (t >= self.last_v_event + interval).then_some(Chamber::V),
            Mode::Aai | Mode::Aoo => (t >= self.last_a_event + interval).then_some(Chamber::A),
            // 心房優先(ADI)は、補充の心室の刺激の予定があればそれを先に
            Mode::Adi => match self.av_due {
                Some(due) if t >= due => Some(Chamber::V),
                _ => (t >= self.last_a_event + interval).then_some(Chamber::A),
            },
            Mode::Ddd | Mode::Doo | Mode::Ddi => match self.av_due {
                Some(due) => (t >= due).then_some(Chamber::V),
                None => {
                    let va = interval.saturating_sub(u64::from(output.av_delay_ms));
                    if t < self.last_v_event + va {
                        None
                    } else if self.a_sensed_since_v {
                        // DDI で心房を感知した周期は、下限レートの周期で心室だけを刺激する
                        (t >= self.last_v_event + interval).then_some(Chamber::V)
                    } else {
                        Some(Chamber::A)
                    }
                }
            },
        }
    }

    /// 刺激を出した後のタイマーの更新。テストの段が進んだら新しい出力を返す。
    pub fn on_pace(&mut self, t: u64, chamber: Chamber) -> Option<u32> {
        let output = self.output();
        match chamber {
            Chamber::A => {
                self.priority_atrium(t, self.permanent.av_delay_ms);
                self.last_a_event = t;
                self.a_event_since_v = true;
                // PVAB の中の心房の刺激でも、PVAB を短くしない
                self.a_blank_until = self
                    .a_blank_until
                    .max(t + u64::from(self.permanent.a_blank_ms));
                // 心房の刺激を心室が拾わないように、心室もブランキングする
                self.v_blank_until = self
                    .v_blank_until
                    .max(t + u64::from(self.permanent.v_blank_ms));
                if output.mode.is_dual() {
                    self.av_due = Some(t + u64::from(output.av_delay_ms));
                    self.last_ap = Some(t);
                    self.tracking = false;
                } else {
                    self.a_refractory_until = t + u64::from(self.permanent.arp_ms);
                    if output.mode == Mode::Adi {
                        self.last_ap = Some(t);
                    }
                }
            }
            Chamber::V => {
                let pmt_stop = self.count_pmt(t, &output);
                self.on_v_event(t, output.mode, true);
                self.v_blank_until = t + u64::from(self.permanent.v_blank_ms);
                if pmt_stop {
                    self.a_refractory_until = self
                        .a_refractory_until
                        .max(t + u64::from(PVC_RESPONSE_PVARP_MS));
                }
            }
        }

        let test = self.test.as_mut()?;
        if test.params.chamber != chamber {
            return None;
        }
        test.paces_in_step += 1;
        if test.paces_in_step < test.params.beats_per_step {
            return None;
        }
        test.paces_in_step = 0;
        if test.amplitude_cv <= test.params.step_cv {
            return None;
        }
        test.amplitude_cv -= test.params.step_cv;
        Some(test.amplitude_cv)
    }

    pub fn start_test(&mut self, t: u64, params: TestParams) {
        self.test = Some(ThresholdTest {
            params,
            amplitude_cv: params.start_amplitude_cv,
            paces_in_step: 0,
            started_tick: t,
        });
        self.on_mode_change();
    }

    /// テストを止めて恒久の設定へ戻す
    pub fn stop_test(&mut self) -> Option<ThresholdTest> {
        let test = self.test.take();
        self.on_mode_change();
        self.vpmin.reset();
        test
    }

    pub fn start_sensing(&mut self, t: u64, params: SensingParams) {
        self.sensing = Some(SensingTest {
            params,
            started_tick: t,
            beats: 0,
        });
        self.on_mode_change();
    }

    /// 波高テストを止めて恒久の設定へ戻す
    pub fn stop_sensing(&mut self) -> Option<SensingTest> {
        let sensing = self.sensing.take();
        self.on_mode_change();
        self.vpmin.reset();
        sensing
    }

    /// モードが変わりうるとき、途中の房室遅延を捨てる
    pub fn on_mode_change(&mut self) {
        self.av_due = None;
        self.last_ap = None;
    }

    pub fn hash_into(&self, h: &mut Fnv) {
        let s = &self.permanent;
        h.write_u64(s.mode.code());
        for value in [
            s.lower_rate_bpm,
            s.av_delay_ms,
            s.a_amplitude_cv,
            s.a_pulse_width_us,
            s.a_sensitivity_uv,
            s.v_amplitude_cv,
            s.v_pulse_width_us,
            s.v_sensitivity_uv,
            s.vrp_ms,
            s.v_blank_ms,
            s.pvarp_ms,
            s.pvab_ms,
            s.arp_ms,
            s.a_blank_ms,
            s.upper_rate_bpm,
            s.pv_delay_ms,
            s.max_sensor_rate_bpm,
            s.activity_threshold,
            s.response_factor,
            s.reaction_time_s,
            s.recovery_time_min,
            s.ams_detect_rate_bpm,
            s.ams_base_rate_bpm,
            s.av_search_extended_ms,
            s.av_search_interval_beats,
            s.ap_check_interval_s,
        ] {
            h.write_u64(u64::from(value));
        }
        h.write_bool(s.rate_response);
        h.write_bool(s.mode_switch);
        self.sensor.hash_into(h);
        self.switch.hash_into(h);
        h.write_u64(s.vp_min.code());
        self.vpmin.hash_into(h);
        h.write_u64(u64::from(self.activity));
        h.write_bool(self.a_sensed_since_v);
        match &self.test {
            None => h.write_u64(0),
            Some(test) => {
                h.write_u64(1);
                let p = &test.params;
                h.write_u64(match p.chamber {
                    Chamber::A => 1,
                    Chamber::V => 2,
                });
                h.write_u64(p.mode.code());
                for value in [
                    p.rate_bpm,
                    p.av_delay_ms,
                    p.start_amplitude_cv,
                    p.pulse_width_us,
                    p.step_cv,
                    p.beats_per_step,
                    test.amplitude_cv,
                    test.paces_in_step,
                ] {
                    h.write_u64(u64::from(value));
                }
                h.write_u64(test.started_tick);
            }
        }
        match &self.sensing {
            None => h.write_u64(0),
            Some(sensing) => {
                let p = &sensing.params;
                h.write_u64(match p.chamber {
                    Chamber::A => 1,
                    Chamber::V => 2,
                });
                h.write_u64(p.mode.code());
                h.write_u64(u64::from(p.rate_bpm));
                h.write_u64(u64::from(p.av_delay_ms));
                h.write_u64(sensing.started_tick);
                h.write_u64(u64::from(sensing.beats));
            }
        }
        h.write_u64(self.last_a_event);
        h.write_u64(self.last_v_event);
        h.write_u64(self.a_blank_until);
        h.write_u64(self.a_refractory_until);
        h.write_u64(self.v_blank_until);
        h.write_u64(self.vrp_until);
        h.write_opt(self.av_due);
        h.write_opt(self.last_ap);
        // PVC 応答を使わない症例のハッシュは、足す前と同じにする
        if s.pvc_response {
            h.write_bool(true);
            h.write_bool(self.a_event_since_v);
        }
        if s.pmt_intervention {
            h.write_bool(self.tracking);
            h.write_u64(u64::from(self.pmt_count));
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn device(mode: Mode) -> Device {
        Device::new(&DeviceConfig {
            mode,
            lower_rate_bpm: 60,
            v_amplitude_cv: 250,
            v_pulse_width_us: 400,
            v_sensitivity_uv: 2000,
            vrp_ms: 300,
            v_blank_ms: 30,
            a_amplitude_cv: 300,
            a_pulse_width_us: 400,
            a_sensitivity_uv: 500,
            av_delay_ms: 180,
            pvarp_ms: 250,
            pvab_ms: 100,
            arp_ms: 250,
            a_blank_ms: 30,
            upper_rate_bpm: 120,
            pv_delay_ms: 180,
            rate_response: false,
            max_sensor_rate_bpm: 120,
            activity_threshold: 3,
            response_factor: 8,
            reaction_time_s: 30,
            recovery_time_min: 5,
            mode_switch: true,
            pvc_response: false,
            pmt_intervention: false,
            ams_detect_rate_bpm: 170,
            ams_base_rate_bpm: 70,
            vp_min: VpMin::Off,
            av_search_extended_ms: 300,
            av_search_interval_beats: 32,
            ap_check_interval_s: 60,
        })
    }

    fn v_test(start_amplitude_cv: u32) -> TestParams {
        TestParams {
            chamber: Chamber::V,
            mode: Mode::Vvi,
            rate_bpm: 80,
            av_delay_ms: 180,
            start_amplitude_cv,
            pulse_width_us: 400,
            step_cv: 25,
            beats_per_step: 2,
        }
    }

    #[test]
    fn vvi_paces_at_lower_rate_interval() {
        let mut device = device(Mode::Vvi);
        assert_eq!(device.pace_due(999), None);
        assert_eq!(device.pace_due(1000), Some(Chamber::V));
        device.on_pace(1000, Chamber::V);
        assert_eq!(device.pace_due(1999), None);
        assert_eq!(device.pace_due(2000), Some(Chamber::V));
    }

    #[test]
    fn vvi_sense_resets_timer_only_outside_refractory() {
        let mut device = device(Mode::Vvi);
        device.on_pace(1000, Chamber::V);
        assert_eq!(device.sense_v(1020, 8000), SenseResult::NotSensed); // ブランキング
        assert_eq!(device.sense_v(1270, 8000), SenseResult::Refractory);
        assert!(device.pace_due(2000).is_some());
        assert_eq!(device.sense_v(1700, 8000), SenseResult::Sensed);
        assert!(device.pace_due(2000).is_none());
        assert!(device.pace_due(2700).is_some());
        // VVI は心房を見ない
        assert_eq!(device.sense_a(1800, 3000).0, SenseResult::NotSensed);
    }

    #[test]
    fn small_r_wave_is_not_sensed() {
        let mut device = device(Mode::Vvi);
        assert_eq!(device.sense_v(700, 1500), SenseResult::NotSensed);
        assert!(device.pace_due(1000).is_some());
    }

    #[test]
    fn aai_paces_atrium_and_ignores_ventricle() {
        let mut device = device(Mode::Aai);
        assert_eq!(device.pace_due(1000), Some(Chamber::A));
        device.on_pace(1000, Chamber::A);
        assert_eq!(device.sense_v(1160, 8000), SenseResult::NotSensed);
        assert_eq!(device.sense_a(1200, 3000).0, SenseResult::Refractory);
        assert_eq!(device.sense_a(1600, 3000).0, SenseResult::Sensed);
        assert_eq!(device.pace_due(2000), None);
        assert_eq!(device.pace_due(2600), Some(Chamber::A));
    }

    #[test]
    fn ddd_safety_paces_when_ventricle_is_sensed_right_after_atrial_pace() {
        let mut device = device(Mode::Ddd);
        device.on_pace(820, Chamber::A);
        // 心房の刺激から 60 ms(安全の窓の中)の感知では止めず、110 ms で刺激する
        assert_eq!(device.sense_v(880, 8000), SenseResult::Sensed);
        assert_eq!(device.pace_due(929), None);
        assert_eq!(device.pace_due(930), Some(Chamber::V));
        device.on_pace(930, Chamber::V);
        // 窓の外(150 ms)の感知なら、いつもどおり刺激をやめる
        device.on_pace(1750, Chamber::A);
        assert_eq!(device.sense_v(1900, 8000), SenseResult::Sensed);
        assert_eq!(device.pace_due(1930), None);
    }

    #[test]
    fn ddd_paces_atrium_then_ventricle_after_av_delay() {
        let mut device = device(Mode::Ddd);
        // 下限レートの周期 1000 − 房室遅延 180 = 820 に心房
        assert_eq!(device.pace_due(819), None);
        assert_eq!(device.pace_due(820), Some(Chamber::A));
        device.on_pace(820, Chamber::A);
        assert_eq!(device.pace_due(999), None);
        assert_eq!(device.pace_due(1000), Some(Chamber::V));
        device.on_pace(1000, Chamber::V);
        assert_eq!(device.pace_due(1820), Some(Chamber::A));
    }

    #[test]
    fn ddd_tracks_sensed_atrium_and_is_inhibited_by_sensed_ventricle() {
        let mut device = device(Mode::Ddd);
        device.on_pace(1000, Chamber::V);
        // 心室の出来事の後 250 ms は心房の不応期
        assert_eq!(device.sense_a(1200, 3000).0, SenseResult::Refractory);
        assert_eq!(device.sense_a(1500, 3000).0, SenseResult::Sensed);
        // 房室遅延の間は、次の心房の興奮を追わない
        assert_eq!(device.sense_a(1600, 3000).0, SenseResult::Refractory);
        assert_eq!(device.pace_due(1679), None);
        assert_eq!(device.pace_due(1680), Some(Chamber::V));
        // 房室遅延の間に心室を感知すると、心室の刺激をやめる
        assert_eq!(device.sense_v(1650, 8000), SenseResult::Sensed);
        assert_eq!(device.pace_due(1680), None);
        assert_eq!(device.pace_due(1650 + 820), Some(Chamber::A));
    }

    #[test]
    fn ddd_does_not_track_faster_than_upper_rate() {
        let mut device = device(Mode::Ddd);
        device.on_pace(1000, Chamber::V);
        // 上限 120 回/分(500 ms)。1260 の感知なら、心室の刺激は 1440 ではなく 1500
        assert_eq!(device.sense_a(1260, 3000).0, SenseResult::Sensed);
        assert_eq!(device.pace_due(1499), None);
        assert_eq!(device.pace_due(1500), Some(Chamber::V));
    }

    #[test]
    fn asynchronous_modes_pace_at_fixed_rate_and_never_sense() {
        let mut voo = device(Mode::Voo);
        voo.on_pace(1000, Chamber::V);
        assert_eq!(voo.sense_v(1700, 8000), SenseResult::NotSensed);
        assert_eq!(voo.pace_due(1999), None);
        assert_eq!(voo.pace_due(2000), Some(Chamber::V));

        let mut aoo = device(Mode::Aoo);
        aoo.on_pace(1000, Chamber::A);
        assert_eq!(aoo.sense_a(1600, 3000).0, SenseResult::NotSensed);
        assert_eq!(aoo.pace_due(2000), Some(Chamber::A));

        let mut doo = device(Mode::Doo);
        assert_eq!(doo.pace_due(820), Some(Chamber::A));
        doo.on_pace(820, Chamber::A);
        // 房室遅延の間に自己の心室の興奮があっても、心室を刺激する
        assert_eq!(doo.sense_v(950, 8000), SenseResult::NotSensed);
        assert_eq!(doo.pace_due(1000), Some(Chamber::V));
        doo.on_pace(1000, Chamber::V);
        assert_eq!(doo.sense_a(1500, 3000).0, SenseResult::NotSensed);
        assert_eq!(doo.pace_due(1820), Some(Chamber::A));
    }

    #[test]
    fn test_steps_down_and_restores_permanent_output() {
        let mut device = device(Mode::Vvi);
        device.start_test(0, v_test(100));
        assert_eq!(device.output().v_amplitude_cv, 100);
        assert_eq!(device.on_pace(750, Chamber::V), None);
        assert_eq!(device.on_pace(1500, Chamber::V), Some(75));
        assert_eq!(device.on_pace(2250, Chamber::V), None);
        assert_eq!(device.on_pace(3000, Chamber::V), Some(50));
        device.on_pace(3750, Chamber::V);
        assert_eq!(device.on_pace(4500, Chamber::V), Some(25));
        // 下げ幅より下へは下げない
        device.on_pace(5250, Chamber::V);
        assert_eq!(device.on_pace(6000, Chamber::V), None);
        assert_eq!(device.output().v_amplitude_cv, 25);

        assert!(device.stop_test().is_some());
        let output = device.output();
        assert_eq!((output.rate_bpm, output.v_amplitude_cv), (60, 250));
    }

    #[test]
    fn atrial_test_in_ddd_steps_only_on_atrial_paces() {
        let mut device = device(Mode::Vvi);
        device.start_test(
            0,
            TestParams {
                chamber: Chamber::A,
                mode: Mode::Ddd,
                av_delay_ms: 120,
                ..v_test(100)
            },
        );
        let output = device.output();
        assert_eq!((output.mode, output.av_delay_ms), (Mode::Ddd, 120));
        // 心房だけがテストの出力。心室は恒久の出力のまま
        assert_eq!((output.a_amplitude_cv, output.v_amplitude_cv), (100, 250));
        assert_eq!(device.on_pace(630, Chamber::A), None);
        assert_eq!(device.on_pace(750, Chamber::V), None);
        assert_eq!(device.on_pace(1380, Chamber::A), Some(75));
    }
}
