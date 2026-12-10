//! レート応答(センサーのレート)と、オートモードスイッチ。仕様は docs/models/pacemaker.md。

use crate::device::Settings;
use crate::hash::Fnv;
use crate::scenario::Mode;

/// 患者の活動の強さの上限(0: 安静・1: 歩行・2: 速歩)
pub const MAX_ACTIVITY: u32 = 2;

/// この数だけ続けて速い(遅い)心房の間隔を感知すると、モードスイッチが入る(戻る)
const SWITCH_BEATS: u32 = 4;

/// センサーのレート。1 秒ごとに、活動から決まる目標のレートへ近づける
#[derive(Clone, Debug)]
pub struct Sensor {
    /// いまのセンサーのレート(0.01 回/分)
    rate_x100: u32,
}

impl Sensor {
    pub fn new(lower_rate_bpm: u32) -> Self {
        Sensor {
            rate_x100: lower_rate_bpm * 100,
        }
    }

    /// 活動から決まる目標のレート(0.01 回/分)。活動 × 4 が閾値を超えた分に、反応の強さを掛ける
    pub fn target_x100(s: &Settings, activity: u32) -> u32 {
        let lower = s.lower_rate_bpm * 100;
        let max = (s.max_sensor_rate_bpm * 100).max(lower);
        if !s.rate_response {
            return lower;
        }
        let net = (activity * 4).saturating_sub(s.activity_threshold);
        let share = (net * s.response_factor).min(32);
        lower + (max - lower) * share / 32
    }

    pub fn tick(&mut self, t: u64, s: &Settings, activity: u32) {
        if !t.is_multiple_of(1000) {
            return;
        }
        let lower = s.lower_rate_bpm * 100;
        let span = (s.max_sensor_rate_bpm * 100).saturating_sub(lower).max(100);
        let target = Self::target_x100(s, activity);
        self.rate_x100 = if self.rate_x100 < target {
            // 反応時間で、下限から最大まで上がる速さ
            let step = (span / s.reaction_time_s.max(1)).max(1);
            (self.rate_x100 + step).min(target)
        } else {
            // 回復時間で、最大から下限まで下がる速さ
            let step = (span / (s.recovery_time_min.max(1) * 60)).max(1);
            self.rate_x100.saturating_sub(step).max(target)
        };
    }

    pub fn rate_bpm(&self) -> u32 {
        self.rate_x100 / 100
    }

    pub fn hash_into(&self, h: &mut Fnv) {
        h.write_u64(u64::from(self.rate_x100));
    }
}

/// オートモードスイッチの状態。速い心房の興奮が続くと、心房に追従しない DDI へ切り替える
#[derive(Clone, Debug, Default)]
pub struct ModeSwitch {
    last_a: Option<u64>,
    fast: u32,
    slow: u32,
    pub active: bool,
}

impl ModeSwitch {
    /// モードスイッチが働ける設定か(恒久のモードが DDD で、モードスイッチが入っている)
    pub fn eligible(s: &Settings) -> bool {
        s.mode == Mode::Ddd && s.mode_switch
    }

    /// 心房の興奮を感知した(不応期の中を含む)。切り替わったら true
    pub fn on_atrial(&mut self, t: u64, s: &Settings) -> bool {
        let previous = self.last_a.replace(t);
        let Some(previous) = previous else {
            return false;
        };
        let detect_ms = 60_000 / u64::from(s.ams_detect_rate_bpm.max(1));
        if t - previous < detect_ms {
            self.fast += 1;
            self.slow = 0;
        } else {
            self.slow += 1;
            self.fast = 0;
        }
        let next = if self.active {
            self.slow < SWITCH_BEATS
        } else {
            self.fast >= SWITCH_BEATS
        };
        let changed = next != self.active;
        self.active = next;
        changed
    }

    /// モードスイッチを解く(設定を変えたとき)
    pub fn reset(&mut self) {
        *self = ModeSwitch::default();
    }

    pub fn hash_into(&self, h: &mut Fnv) {
        h.write_opt(self.last_a);
        h.write_u64(u64::from(self.fast));
        h.write_u64(u64::from(self.slow));
        h.write_bool(self.active);
    }
}
