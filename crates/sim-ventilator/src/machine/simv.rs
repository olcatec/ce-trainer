//! SIMV の強制換気の予定(docs/models/ventilator.md「SIMV」)。
//!
//! 周期 = 60 ÷ 回数。次の強制換気の予定時刻の手前に、同期の窓(周期の 30 %。最大 3 秒)を置く。
//! 窓の中のトリガーで強制換気を前倒しし、窓の中にトリガーが無ければ予定時刻に強制換気を出す。
//! 前倒ししても次の予定時刻は動かさないので、平均の回数は変わらない。窓の外のトリガーは PS の自発呼吸。
//! 1 周期に強制換気は 1 回。予定時刻に PS の自発呼吸の吸気が続いていたら、その吸気が終わって 300 ms 過ぎてから
//! 強制換気を出す(予定は動かさない)。
//!
//! 時刻は整数の刻みだけで持つ。

use crate::hash::Fnv;

/// 同期の窓の長さ(周期に対する %)
const WINDOW_PCT: u64 = 30;
/// 同期の窓の長さの上限(ms)
const WINDOW_MAX_MS: u64 = 3000;
/// 予定時刻に PS の吸気が続いていたとき、その吸気の終わりから強制換気までの時間(ms)
pub const AFTER_SUPPORT_MS: u64 = 300;

/// 同期の窓の長さ(ms)
pub fn window_ms(period_ms: u32) -> u64 {
    (u64::from(period_ms) * WINDOW_PCT / 100).min(WINDOW_MAX_MS)
}

/// いまの刻みが、SIMV の周期のどこにあるか
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Slot {
    /// この予定の強制換気は、もう出した(前倒しした)。トリガーは PS の自発呼吸
    Delivered,
    /// 窓の外。トリガーは PS の自発呼吸
    Outside,
    /// 窓の中。トリガーで強制換気を前倒しする
    Window,
    /// 予定時刻を過ぎた。強制換気を出す
    Due,
}

/// 強制換気の予定
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct Schedule {
    /// 次の強制換気の予定時刻(刻み)
    pub due_tick: u64,
    /// その予定の強制換気を、もう出した(窓の中のトリガーで前倒しした)
    delivered: bool,
}

impl Schedule {
    /// 次の予定時刻を決めて始める
    pub fn starting_at(due_tick: u64) -> Self {
        Schedule {
            due_tick,
            delivered: false,
        }
    }

    /// 刻みごとに呼ぶ。前倒しした強制換気の予定時刻が過ぎたら、次の予定へ進める
    pub fn roll(&mut self, tick: u64, period_ms: u32) {
        if self.delivered && tick >= self.due_tick {
            self.advance_past(tick, period_ms);
            self.delivered = false;
        }
    }

    pub fn slot(&self, tick: u64, period_ms: u32) -> Slot {
        if self.delivered {
            Slot::Delivered
        } else if tick >= self.due_tick {
            Slot::Due
        } else if tick + window_ms(period_ms) >= self.due_tick {
            Slot::Window
        } else {
            Slot::Outside
        }
    }

    /// 強制換気の吸気が、刻み `tick` に始まった
    pub fn mandatory_started(&mut self, tick: u64, period_ms: u32) {
        if tick >= self.due_tick {
            // 予定時刻かその後に出した: 予定は動かさず、次の予定へ
            self.advance_past(tick, period_ms);
            self.delivered = false;
        } else {
            // 前倒しした: 予定時刻が過ぎるまで、この周期の強制換気は出さない
            self.delivered = true;
        }
    }

    /// 予定の並びを、`ms` だけ後ろへずらす(吸気ホールドの間は、周期を止めておく)
    pub fn delay(&mut self, ms: u64) {
        self.due_tick += ms;
    }

    /// 予定の並び(周期ごと)を保ったまま、`tick` より後の最初の予定へ進める。
    /// 強制換気が大きく遅れたときに、過ぎた予定を続けて出さないため
    fn advance_past(&mut self, tick: u64, period_ms: u32) {
        let period = u64::from(period_ms.max(1));
        let missed = (tick - self.due_tick) / period;
        self.due_tick += (missed + 1) * period;
    }

    pub fn hash_into(&self, h: &mut Fnv) {
        h.write_u64(self.due_tick);
        h.write_bool(self.delivered);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// 窓は周期の 30 %、最大 3 秒
    #[test]
    fn window_length() {
        assert_eq!(window_ms(5000), 1500);
        assert_eq!(window_ms(6000), 1800);
        assert_eq!(window_ms(10_000), 3000);
        assert_eq!(window_ms(30_000), 3000);
        assert_eq!(window_ms(1000), 300);
    }

    /// 周期 5 秒・予定 10,000: 窓は 8,500 から。予定時刻からは「出す」
    #[test]
    fn slots_around_the_due_time() {
        let schedule = Schedule::starting_at(10_000);
        assert_eq!(schedule.slot(8499, 5000), Slot::Outside);
        assert_eq!(schedule.slot(8500, 5000), Slot::Window);
        assert_eq!(schedule.slot(9999, 5000), Slot::Window);
        assert_eq!(schedule.slot(10_000, 5000), Slot::Due);
        assert_eq!(schedule.slot(12_000, 5000), Slot::Due);
    }

    /// 前倒ししても、次の予定時刻は動かない。予定時刻が過ぎるまでは、強制換気をもう出さない
    #[test]
    fn early_delivery_keeps_the_grid() {
        let mut schedule = Schedule::starting_at(10_000);
        schedule.mandatory_started(9000, 5000);
        assert_eq!(schedule.due_tick, 10_000);
        assert_eq!(schedule.slot(9500, 5000), Slot::Delivered);
        schedule.roll(9999, 5000);
        assert_eq!(schedule.slot(9999, 5000), Slot::Delivered);
        schedule.roll(10_000, 5000);
        assert_eq!(schedule.due_tick, 15_000);
        assert_eq!(schedule.slot(10_000, 5000), Slot::Outside);
        assert_eq!(schedule.slot(13_500, 5000), Slot::Window);
    }

    /// 予定時刻かその後に出したら、次の予定へ(遅れても並びは保つ)。大きく遅れたら、過ぎた予定は飛ばす
    #[test]
    fn late_delivery_keeps_the_grid() {
        let mut schedule = Schedule::starting_at(10_000);
        schedule.mandatory_started(10_000, 5000);
        assert_eq!(schedule.due_tick, 15_000);
        schedule.mandatory_started(16_200, 5000);
        assert_eq!(schedule.due_tick, 20_000);
        assert_eq!(schedule.slot(16_300, 5000), Slot::Outside);
        // 周期 1 秒で 3.4 秒遅れた: 過ぎた 3 つの予定を飛ばす
        let mut fast = Schedule::starting_at(10_000);
        fast.mandatory_started(13_400, 1000);
        assert_eq!(fast.due_tick, 14_000);
    }
}
