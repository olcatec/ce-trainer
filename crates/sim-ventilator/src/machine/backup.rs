//! 無呼吸のバックアップ換気と、いまあるアラーム(無呼吸・1 回換気量の下限)。
//!
//! 吸気の始まり(強制・自発とも)から無呼吸時間が過ぎても次の吸気が無いと、アラームを出してバックアップ換気
//! (圧規定。回数 12・吸気圧 15・吸気時間 1.2 秒)に入る。患者のトリガーが 3 回続き、その 3 回の呼気の量が
//! どれも「1 回換気量の下限」のアラームの値以上なら、元に戻る。
//!
//! 3 回目は、呼気の量が下限に届いた刻みに戻る(次の吸気の始まりを待たない。元のモードの決まりで次の吸気を待つため)。
//! アラームの一覧の全部(優先度・消音・ほかの項目)は、アラームを足す手順で足す。

use serde::Serialize;

use crate::hash::Fnv;

/// バックアップ換気の周期(ms)。回数 12 /分
pub const BACKUP_PERIOD_MS: u32 = 5000;
/// バックアップ換気の吸気圧(0.01 cmH2O。PEEP からの高さ)
pub const BACKUP_PINSP_CCM: i32 = 1500;
/// バックアップ換気の吸気時間(ms)
pub const BACKUP_TI_MS: u32 = 1200;
/// 元に戻るのに要る、続けての患者のトリガーの数
const RETURN_BREATHS: u32 = 3;
/// 1 回換気量の下限のアラームが鳴るまでの、続けての呼吸の数
const VT_LOW_BREATHS: u32 = 3;
/// 流量(mL/min)を 1 ms ずつ足した合計を mL に直す割る数
const MLPM_MS_PER_ML: i64 = 60_000;

/// アラームの種類
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum AlarmKind {
    /// 無呼吸(バックアップ換気に入っている間)
    Apnea,
    /// 1 回換気量の下限(呼気の量が 3 呼吸続けて下回った)
    VtLow,
}

/// バックアップ換気の状態
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct Backup {
    /// バックアップ換気に入っている
    pub active: bool,
    /// 続けて「患者のトリガーで始まり、呼気の量が下限以上」だった呼吸の数
    good: u32,
    /// いまの呼吸が、患者のトリガーで始まった
    patient_triggered: bool,
    /// いまの呼吸の呼気の量が、もう下限に届いた
    reached: bool,
}

impl Backup {
    /// バックアップ換気の吸気が始まった。入った所なら `true` を返す
    pub fn breath_started(&mut self, patient_triggered: bool) -> bool {
        let entered = !self.active;
        if entered {
            *self = Backup {
                active: true,
                ..Backup::default()
            };
        }
        // 前の呼吸が下限に届かなかった・時間で始まった呼吸をはさんだら、数え直す
        if (self.patient_triggered && !self.reached) || !patient_triggered {
            self.good = 0;
        }
        self.patient_triggered = patient_triggered;
        self.reached = false;
        entered
    }

    /// 呼気相の刻みごとに呼ぶ。`exhaled_mlpm_ms` はこの呼気で吐いた量(mL/min × ms)。
    /// 元に戻る条件がそろったら、状態を戻して `true` を返す
    pub fn observe_expiration(&mut self, exhaled_mlpm_ms: i64, vt_low_ml: u32) -> bool {
        if !self.active || !self.patient_triggered || self.reached {
            return false;
        }
        if exhaled_mlpm_ms < i64::from(vt_low_ml) * MLPM_MS_PER_ML {
            return false;
        }
        self.reached = true;
        self.good += 1;
        if self.good < RETURN_BREATHS {
            return false;
        }
        self.leave();
        true
    }

    /// バックアップ換気をやめる
    pub fn leave(&mut self) {
        *self = Backup::default();
    }

    pub fn hash_into(&self, h: &mut Fnv) {
        h.write_bool(self.active);
        h.write_u64(self.good.into());
        h.write_bool(self.patient_triggered);
        h.write_bool(self.reached);
    }
}

/// 1 回換気量の下限のアラーム
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct VtLowAlarm {
    /// 鳴っている
    pub active: bool,
    /// 続けて下限を下回った呼吸の数
    run: u32,
}

impl VtLowAlarm {
    /// 呼吸が終わるたびに呼ぶ。鳴り始めたら `Some(true)`、止んだら `Some(false)` を返す。
    /// 下限が決まっていない(準備の時間の間)・0 のときは鳴らない
    pub fn breath_ended(&mut self, vte_ml: i32, vt_low_ml: Option<u32>) -> Option<bool> {
        let below = vt_low_ml.is_some_and(|limit| i64::from(vte_ml) < i64::from(limit));
        if below {
            self.run = (self.run + 1).min(VT_LOW_BREATHS);
            if self.run >= VT_LOW_BREATHS && !self.active {
                self.active = true;
                return Some(true);
            }
            return None;
        }
        self.run = 0;
        if self.active {
            self.active = false;
            return Some(false);
        }
        None
    }

    pub fn hash_into(&self, h: &mut Fnv) {
        h.write_bool(self.active);
        h.write_u64(self.run.into());
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const ML: i64 = MLPM_MS_PER_ML;

    /// 患者のトリガーが 3 回続き、どれも呼気の量が下限以上なら戻る。3 回目は、下限に届いた刻みに戻る
    #[test]
    fn returns_after_three_good_patient_breaths() {
        let mut backup = Backup::default();
        assert!(backup.breath_started(false));
        assert!(backup.active);
        assert!(!backup.observe_expiration(500 * ML, 300));
        for _ in 0..2 {
            assert!(!backup.breath_started(true));
            assert!(!backup.observe_expiration(299 * ML, 300));
            assert!(!backup.observe_expiration(300 * ML, 300));
            // 同じ呼吸を 2 度は数えない
            assert!(!backup.observe_expiration(400 * ML, 300));
        }
        assert!(!backup.breath_started(true));
        assert!(!backup.observe_expiration(200 * ML, 300));
        assert!(backup.observe_expiration(300 * ML, 300));
        assert!(!backup.active);
        assert_eq!(backup, Backup::default());
    }

    /// 時間で始まった呼吸・下限に届かなかった呼吸をはさむと、数え直す
    #[test]
    fn count_restarts_after_a_timed_or_small_breath() {
        let mut backup = Backup::default();
        backup.breath_started(false);
        for _ in 0..2 {
            backup.breath_started(true);
            backup.observe_expiration(400 * ML, 300);
        }
        // 時間で始まった呼吸
        backup.breath_started(false);
        backup.observe_expiration(400 * ML, 300);
        for _ in 0..2 {
            backup.breath_started(true);
            assert!(!backup.observe_expiration(400 * ML, 300));
        }
        // 下限に届かなかった呼吸
        backup.breath_started(true);
        assert!(!backup.observe_expiration(100 * ML, 300));
        for n in 0..3 {
            backup.breath_started(true);
            assert_eq!(backup.observe_expiration(400 * ML, 300), n == 2);
        }
        assert!(!backup.active);
    }

    /// 1 回換気量の下限: 3 呼吸続けて下回ると鳴り、下限以上の呼吸で止む
    #[test]
    fn vt_low_alarm_needs_three_breaths() {
        let mut alarm = VtLowAlarm::default();
        assert_eq!(alarm.breath_ended(200, Some(300)), None);
        assert_eq!(alarm.breath_ended(200, Some(300)), None);
        assert_eq!(alarm.breath_ended(300, Some(300)), None);
        assert_eq!(alarm.breath_ended(299, Some(300)), None);
        assert_eq!(alarm.breath_ended(100, Some(300)), None);
        assert_eq!(alarm.breath_ended(100, Some(300)), Some(true));
        assert_eq!(alarm.breath_ended(100, Some(300)), None);
        assert!(alarm.active);
        assert_eq!(alarm.breath_ended(350, Some(300)), Some(false));
        assert!(!alarm.active);
        // 下限が決まっていない・0 のときは鳴らない
        for _ in 0..5 {
            assert_eq!(alarm.breath_ended(10, None), None);
            assert_eq!(alarm.breath_ended(10, Some(0)), None);
        }
    }
}
