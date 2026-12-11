//! 心室ペーシング抑制(右室ペーシングを減らす機能)。メーカーの名前を出さない、学習用の 2 つの型。
//!
//! - AV 延長サーチ型: DDD のまま、ときどき AV/PV ディレイを延ばして自己の房室伝導を探す。
//!   延ばした AV ディレイの中で心室を感知すれば延ばしたまま。延ばしても心室を刺激する拍が続けば戻す。
//! - 心房優先型: 心房を刺激・感知し、心室は感知だけ(ADI)。心室に伝わらない心房の拍が続けば DDD へ切り替え、
//!   一定時間ごとに心房優先へ戻れるかを試す。
//!
//! 実機の各社の機能は、判定の回数・窓・戻り方がそれぞれ違う。ここでは仕様を 1 つに決めた単純化である
//! (docs/models/pacemaker.md)。

use serde::{Deserialize, Serialize};

use crate::hash::Fnv;

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum VpMin {
    #[default]
    Off,
    /// AV 延長サーチ型
    AvSearch,
    /// 心房優先型
    AtrialPriority,
}

impl VpMin {
    pub fn code(self) -> u64 {
        self as u64
    }
}

/// 延ばした AV ディレイで心室を刺激する拍がこの数だけ続いたら、元の AV ディレイに戻す
const SEARCH_GIVE_UP: u32 = 2;
/// 心房優先: 直近のこの数の心房の拍のうち
const PRIORITY_WINDOW: usize = 4;
/// これだけ心室に伝わらなければ DDD へ切り替える
const PRIORITY_BLOCKED: usize = 2;
/// 心房優先: 伝わらなかった心房の拍の次の心房の拍から、補充の心室の刺激までの時間
pub const PRIORITY_BACKUP_MS: u32 = 80;

/// 心房優先型の、心房の拍での判定
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum PriorityAction {
    None,
    /// 前の心房の拍が伝わらなかった。この心房の拍から `PRIORITY_BACKUP_MS` で心室を補充で刺激する
    Backup,
    /// 伝わらない拍が続いたので DDD へ切り替えた
    SwitchToDdd,
}

/// 心室ペーシング抑制の状態
#[derive(Clone, Debug)]
pub struct VpMinState {
    /// AV 延長サーチ型: いま AV ディレイを延ばしているか
    pub extended: bool,
    /// AV 延長サーチ型: 延ばしていない間に数えた心室の拍
    beats: u32,
    /// AV 延長サーチ型: 延ばした AV ディレイで続けて心室を刺激した数
    paced_in_row: u32,
    /// 心房優先型: いま心房優先(ADI)で動いているか。false なら DDD
    pub priority: bool,
    /// 心房優先型: 直近の心房の拍が心室に伝わらなかったか(古い順)
    blocked: Vec<bool>,
    /// 心房優先型: 前の心房の拍の後に、まだ心室を感知していないか
    cycle_open: bool,
    /// 心房優先型: DDD へ切り替えた刻み
    ddd_since: u64,
}

impl Default for VpMinState {
    fn default() -> Self {
        VpMinState {
            extended: true,
            beats: 0,
            paced_in_row: 0,
            priority: true,
            blocked: Vec::new(),
            cycle_open: false,
            ddd_since: 0,
        }
    }
}

impl VpMinState {
    /// 設定を変えた・テストが終わったときに、初めの状態に戻す
    pub fn reset(&mut self) {
        *self = VpMinState::default();
    }

    /// 心室の出来事。AV 延長サーチ型の判定に使う。心房優先型では、心室を感知したら心房の周期を閉じる
    pub fn on_ventricle(&mut self, kind: VpMin, paced: bool, search_interval_beats: u32) {
        match kind {
            VpMin::Off => {}
            VpMin::AvSearch => {
                if self.extended {
                    self.paced_in_row = if paced { self.paced_in_row + 1 } else { 0 };
                    if self.paced_in_row >= SEARCH_GIVE_UP {
                        self.extended = false;
                        self.beats = 0;
                    }
                } else {
                    self.beats += 1;
                    if self.beats >= search_interval_beats {
                        self.extended = true;
                        self.paced_in_row = 0;
                    }
                }
            }
            VpMin::AtrialPriority => {
                // 心房優先で心室を刺激するのは補充の刺激だけ。補充を入れた周期も心室の拍があった周期として閉じる
                // (1 拍だけ伝わらないときは心房優先のまま。伝わらない拍が続けば DDD へ)
                let _ = paced;
                self.cycle_open = false;
            }
        }
    }

    /// 心房優先型: 心房の拍(刺激か不応期の外の感知)。前の心房の拍が心室に伝わらなかったら数え、
    /// 補充の心室の刺激を入れる。伝わらない拍が続けば DDD へ切り替える
    pub fn on_atrium(&mut self, t: u64) -> PriorityAction {
        if !self.priority {
            return PriorityAction::None;
        }
        let dropped = self.cycle_open;
        self.blocked.push(dropped);
        if self.blocked.len() > PRIORITY_WINDOW {
            self.blocked.remove(0);
        }
        self.cycle_open = true;
        if self.blocked.iter().filter(|&&b| b).count() >= PRIORITY_BLOCKED {
            self.switch_to_ddd(t);
            return PriorityAction::SwitchToDdd;
        }
        if dropped {
            PriorityAction::Backup
        } else {
            PriorityAction::None
        }
    }

    pub fn switch_to_ddd(&mut self, t: u64) {
        self.priority = false;
        self.blocked.clear();
        self.cycle_open = false;
        self.ddd_since = t;
    }

    /// 心房優先型: DDD に切り替えてから `check_s` 秒たったら、心房優先に戻して確かめる。戻したら true
    pub fn try_priority(&mut self, t: u64, check_s: u32) -> bool {
        if self.priority || t < self.ddd_since + u64::from(check_s) * 1000 {
            return false;
        }
        self.priority = true;
        self.blocked.clear();
        self.cycle_open = false;
        true
    }

    pub fn hash_into(&self, h: &mut Fnv) {
        h.write_bool(self.extended);
        h.write_u64(u64::from(self.beats));
        h.write_u64(u64::from(self.paced_in_row));
        h.write_bool(self.priority);
        h.write_u64(self.blocked.len() as u64);
        for &b in &self.blocked {
            h.write_bool(b);
        }
        h.write_bool(self.cycle_open);
        h.write_u64(self.ddd_since);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn priority_backs_up_one_dropped_beat_and_switches_after_two() {
        let mut state = VpMinState::default();
        assert_eq!(state.on_atrium(0), PriorityAction::None);
        state.on_ventricle(VpMin::AtrialPriority, false, 0);
        // 1 拍伝わらない: 次の心房の拍で補充の心室の刺激。補充を入れた周期は閉じる
        assert_eq!(state.on_atrium(1000), PriorityAction::None);
        assert_eq!(state.on_atrium(2000), PriorityAction::Backup);
        state.on_ventricle(VpMin::AtrialPriority, true, 0);
        assert!(state.priority);
        // 4 拍のうち 2 拍伝わらなければ DDD へ
        assert_eq!(state.on_atrium(3000), PriorityAction::None);
        assert_eq!(state.on_atrium(4000), PriorityAction::SwitchToDdd);
        assert!(!state.priority);
    }
}
