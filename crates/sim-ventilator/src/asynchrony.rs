//! 非同調の数え(docs/models/ventilator.md「非同調の数え方」)。
//!
//! 本当の吸気努力(`Pmus` の周期)と機械の呼吸を、整数の刻みだけで照らし合わせる。
//! 種類は、出来事として画面に渡さない(プレイ中に答えが見えるため)。指標にだけ数える。
//!
//! | 種類           | 数える刻み                                                                 |
//! | -------------- | -------------------------------------------------------------------------- |
//! | 無効な吸気努力 | 努力の収縮の終わり(`Ti` の終わり)。収縮の間に、機械が吸気を始めると決めなかった |
//! | ダブルトリガー | 同じ努力の収縮の間に決まった 2 回目の吸気の始まり                          |
//! | オートトリガー | 患者のトリガーの判定から 100 ms 後(その間に始まる努力が無いと確かめてから)  |
//! | 終了が早い・遅い | 機械の吸気の終わり                                                       |
//! | 流量の不足     | 量規定の吸気の中ほど(機械が印を出した刻み)。数える努力の収縮の間だけ       |
//!
//! 「機械の吸気が始まった」刻みは、始めると決めた刻み(患者のトリガーの判定の刻み。吸気弁が開くのはその 30 ms 後。
//! 時間で始まる吸気は、始まりの刻み)で見る。弁の遅れの分で、収縮の終わりぎわのトリガーを無効と数えないため。
//!
//! 強さ `Pk` が 1 cmH2O 未満の努力は、数えない(無効な吸気努力・ダブルトリガー・終了の早い遅いの相手にしない)。
//! ただし、オートトリガーの「どの努力とも重ならない」は、弱い努力も含めて見る(弱い努力で始まった吸気は、オートトリガーではない)。
//!
//! 数えない区間(`set_suppressed`): PEEP を上げた直後(機械がトリガーを受け付けない)と、操作者の測定で両方の弁を閉じている間
//! (ホールド・P0.1)。この間は何も数えず、この間に収縮していた努力は、数える相手から外す(機械の都合で始まらなかった吸気を、
//! 無効な吸気努力にしない)。

use serde::Serialize;

use crate::hash::Fnv;
use crate::units::div_round;

/// オートトリガー: 判定の刻みが、努力の収縮の区間の前後この時間(ms)に入っていれば、その努力の吸気とみなす
const AUTO_MARGIN_MS: u64 = 100;
/// 覚えておく努力の数。判定と照らすのは直近の努力だけ(周期は 0.7 秒以上・収縮は 3 秒以下)
const EFFORTS: usize = 4;
/// 「最後」の指数に使う秒の数
const LAST_SECONDS: usize = 60;

/// 種類ごとの数(準備の時間の後から)
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize)]
pub struct Counts {
    /// 無効な吸気努力
    pub ineffective_efforts: u32,
    /// ダブルトリガー
    pub double_triggers: u32,
    /// オートトリガー
    pub auto_triggers: u32,
    /// 終了が早い
    pub early_cycles: u32,
    /// 終了が遅い
    pub late_cycles: u32,
    /// 流量の不足
    pub flow_starvations: u32,
    /// 機械の呼吸の数(始まった吸気)
    pub machine_breaths: u32,
}

impl Counts {
    /// 非同調の数(6 種類の合計)
    pub fn events(&self) -> u32 {
        self.ineffective_efforts
            + self.double_triggers
            + self.auto_triggers
            + self.early_cycles
            + self.late_cycles
            + self.flow_starvations
    }

    /// 非同調指数(0.1 %)= 非同調の数 ÷ (機械の呼吸の数 + 無効な吸気努力の数)。分母が 0 なら無い
    pub fn index_permil(&self) -> Option<u32> {
        index_permil(
            self.events(),
            self.machine_breaths,
            self.ineffective_efforts,
        )
    }
}

fn index_permil(events: u32, machine_breaths: u32, ineffective: u32) -> Option<u32> {
    let denominator = i64::from(machine_breaths) + i64::from(ineffective);
    if denominator == 0 {
        return None;
    }
    u32::try_from(div_round(i64::from(events) * 1000, denominator)).ok()
}

/// 覚えている努力
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
struct EffortRecord {
    start_tick: u64,
    ti_end_tick: u64,
    /// 数えに入れる(`Pk` が 1 cmH2O 以上)
    counted: bool,
    /// 収縮の間に、機械が吸気を始めると決めた回数
    decisions: u32,
}

impl EffortRecord {
    /// 収縮の区間(始まり〜`Ti` の終わり)に入っているか
    fn contracting_at(&self, tick: u64) -> bool {
        (self.start_tick..self.ti_end_tick).contains(&tick)
    }

    /// 収縮の区間と、その前後 100 ms に入っているか
    fn near(&self, tick: u64) -> bool {
        tick + AUTO_MARGIN_MS >= self.start_tick && tick <= self.ti_end_tick + AUTO_MARGIN_MS
    }
}

/// いまの機械の呼吸の相手の努力(数えに入れる努力の収縮の間に、始めると決まった呼吸だけ)
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
struct Paired {
    ti_end_tick: u64,
    /// 神経の吸気時間(ms)
    ti_ms: u64,
}

/// 1 秒ぶんの数(「最後の 60 秒」の指数のため。窓の平均を持たずに、1 秒ごとの整数の桶で持つ)
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
struct Bucket {
    events: u32,
    machine_breaths: u32,
    ineffective: u32,
}

#[derive(Clone, Debug)]
pub struct Tracker {
    counts: Counts,
    /// 直近の努力(古い順。空きは `None`)
    efforts: [Option<EffortRecord>; EFFORTS],
    /// オートトリガーかどうかを、まだ決めていない判定の刻み(100 ms 待つ)。判定は 180 ms 以上あくので、1 つで足りる
    pending_auto_tick: Option<u64>,
    /// いまの機械の呼吸の相手の努力
    paired: Option<Paired>,
    /// 前の機械の吸気が終わった刻み(吸気の間は無い)
    last_insp_end_tick: Option<u64>,
    /// 1 秒ごとの桶(輪)
    buckets: [Bucket; LAST_SECONDS],
    /// いまの桶の秒(刻み ÷ 1000)
    bucket_second: u64,
    /// 数えているか(準備の時間の間は数えない)
    counting: bool,
    /// 数えない区間の中か(PEEP を上げた直後・測定のために弁を閉じている間)
    suppressed: bool,
}

impl Default for Tracker {
    fn default() -> Self {
        Tracker {
            counts: Counts::default(),
            efforts: [None; EFFORTS],
            pending_auto_tick: None,
            paired: None,
            last_insp_end_tick: None,
            buckets: [Bucket::default(); LAST_SECONDS],
            bucket_second: 0,
            counting: false,
            suppressed: false,
        }
    }
}

/// 数える種類
#[derive(Clone, Copy)]
enum Kind {
    Ineffective,
    Double,
    Auto,
    Early,
    Late,
    Starvation,
}

impl Tracker {
    pub fn counts(&self) -> Counts {
        self.counts
    }

    /// 数え始める(準備の時間の終わりに呼ぶ)。努力と呼吸の照らし合わせは、準備の間も続けている
    pub fn start_counting(&mut self) {
        self.counting = true;
    }

    /// 最後の 60 秒の非同調指数(0.1 %)。分母が 0 なら無い
    pub fn last_index_permil(&self) -> Option<u32> {
        let mut sum = Bucket::default();
        for bucket in &self.buckets {
            sum.events += bucket.events;
            sum.machine_breaths += bucket.machine_breaths;
            sum.ineffective += bucket.ineffective;
        }
        index_permil(sum.events, sum.machine_breaths, sum.ineffective)
    }

    fn bucket(&mut self) -> &mut Bucket {
        let index = (self.bucket_second % LAST_SECONDS as u64) as usize;
        &mut self.buckets[index]
    }

    /// 数えない区間に入った・出た(刻みごとに、`tick` の前に呼ぶ)
    pub fn set_suppressed(&mut self, suppressed: bool) {
        self.suppressed = suppressed;
    }

    fn count(&mut self, kind: Kind) {
        if !self.counting || self.suppressed {
            return;
        }
        let counts = &mut self.counts;
        let slot = match kind {
            Kind::Ineffective => &mut counts.ineffective_efforts,
            Kind::Double => &mut counts.double_triggers,
            Kind::Auto => &mut counts.auto_triggers,
            Kind::Early => &mut counts.early_cycles,
            Kind::Late => &mut counts.late_cycles,
            Kind::Starvation => &mut counts.flow_starvations,
        };
        *slot += 1;
        let bucket = self.bucket();
        bucket.events += 1;
        if matches!(kind, Kind::Ineffective) {
            bucket.ineffective += 1;
        }
    }

    /// 刻みごとに、努力の始まりを知らせた後で呼ぶ(`tick` はこの刻み)
    pub fn tick(&mut self, tick: u64) {
        // 桶を進める。新しい秒に入ったら、その桶(60 秒前の値)を空にする
        let second = tick / 1000;
        while self.bucket_second < second {
            self.bucket_second += 1;
            *self.bucket() = Bucket::default();
        }
        if self.suppressed {
            // 数えない区間に収縮していた努力は、数える相手から外す
            for effort in self.efforts.iter_mut().flatten() {
                if effort.contracting_at(tick) {
                    effort.counted = false;
                }
            }
            if self.paired.is_some_and(|paired| tick < paired.ti_end_tick) {
                self.paired = None;
            }
        }
        // 収縮が終わった努力: その間に機械が吸気を始めると決めなかったら、無効な吸気努力
        let mut ineffective = 0;
        for effort in self.efforts.iter().flatten() {
            if effort.ti_end_tick == tick && effort.counted && effort.decisions == 0 {
                ineffective += 1;
            }
        }
        for _ in 0..ineffective {
            self.count(Kind::Ineffective);
        }
        // 判定から 100 ms 過ぎても、重なる努力が始まらなかった: オートトリガー
        if let Some(decided_tick) = self.pending_auto_tick
            && tick > decided_tick + AUTO_MARGIN_MS
        {
            self.pending_auto_tick = None;
            self.count(Kind::Auto);
        }
    }

    /// 努力が始まった
    pub fn on_effort(&mut self, start_tick: u64, ti_end_tick: u64, counted: bool) {
        self.efforts.rotate_left(1);
        self.efforts[EFFORTS - 1] = Some(EffortRecord {
            start_tick,
            ti_end_tick,
            counted,
            decisions: 0,
        });
        // 判定の後 100 ms のうちに努力が始まった: オートトリガーではない
        if let Some(decided_tick) = self.pending_auto_tick
            && decided_tick + AUTO_MARGIN_MS >= start_tick
        {
            self.pending_auto_tick = None;
        }
    }

    /// 患者のトリガーを判定した(`decided_tick` は判定が効く刻み)
    pub fn on_patient_trigger(&mut self, decided_tick: u64) {
        let near_effort = self
            .efforts
            .iter()
            .flatten()
            .any(|effort| effort.near(decided_tick));
        if !near_effort {
            self.pending_auto_tick = Some(decided_tick);
        }
    }

    /// 機械の吸気が始まった。`decided_tick` は始めると決めた刻み、`mean_insp_ms` は機械の平均の吸気時間
    pub fn on_breath_start(&mut self, start_tick: u64, decided_tick: u64, mean_insp_ms: u32) {
        if self.counting {
            self.counts.machine_breaths += 1;
            self.bucket().machine_breaths += 1;
        }
        self.paired = None;
        let previous_end_tick = self.last_insp_end_tick.take();
        let mut double = false;
        for effort in self.efforts.iter_mut().flatten() {
            if !effort.contracting_at(decided_tick) {
                continue;
            }
            effort.decisions += 1;
            if !effort.counted {
                continue;
            }
            self.paired = Some(Paired {
                ti_end_tick: effort.ti_end_tick,
                ti_ms: effort.ti_end_tick - effort.start_tick,
            });
            // 同じ努力の収縮の間の 2 回目: 間の呼気が、平均の吸気時間の半分より短ければダブルトリガー
            if effort.decisions >= 2
                && let Some(end_tick) = previous_end_tick
            {
                let gap_ms = start_tick.saturating_sub(end_tick);
                double = gap_ms * 2 < u64::from(mean_insp_ms);
            }
        }
        if double {
            self.count(Kind::Double);
        }
    }

    /// 機械の吸気が終わった(`insp_end_tick` は呼気が始まる刻み)
    pub fn on_insp_end(&mut self, insp_end_tick: u64) {
        self.last_insp_end_tick = Some(insp_end_tick);
        let Some(paired) = self.paired.take() else {
            return;
        };
        // 神経の吸気の終わりより、神経の吸気時間の 1/3 以上早い・遅い
        if insp_end_tick <= paired.ti_end_tick {
            if (paired.ti_end_tick - insp_end_tick) * 3 >= paired.ti_ms {
                self.count(Kind::Early);
            }
        } else if (insp_end_tick - paired.ti_end_tick) * 3 >= paired.ti_ms {
            self.count(Kind::Late);
        }
    }

    /// 量規定の吸気の中ほど(刻み `tick`)で、気道内圧が PEEP + 2 cmH2O を下回った。
    /// その刻みが、数える吸気努力の収縮の間にあるときだけ数える(努力の無い患者の、流量の少ない設定は数えない)
    pub fn on_flow_starved(&mut self, tick: u64) {
        let pulling = self
            .efforts
            .iter()
            .flatten()
            .any(|effort| effort.counted && effort.contracting_at(tick));
        if pulling {
            self.count(Kind::Starvation);
        }
    }

    pub fn hash_into(&self, h: &mut Fnv) {
        let counts = &self.counts;
        for value in [
            counts.ineffective_efforts,
            counts.double_triggers,
            counts.auto_triggers,
            counts.early_cycles,
            counts.late_cycles,
            counts.flow_starvations,
            counts.machine_breaths,
        ] {
            h.write_u64(value.into());
        }
        for effort in &self.efforts {
            h.write_bool(effort.is_some());
            if let Some(effort) = effort {
                h.write_u64(effort.start_tick);
                h.write_u64(effort.ti_end_tick);
                h.write_bool(effort.counted);
                h.write_u64(effort.decisions.into());
            }
        }
        h.write_opt(self.pending_auto_tick);
        h.write_bool(self.paired.is_some());
        if let Some(paired) = &self.paired {
            h.write_u64(paired.ti_end_tick);
            h.write_u64(paired.ti_ms);
        }
        h.write_opt(self.last_insp_end_tick);
        for bucket in &self.buckets {
            h.write_u64(bucket.events.into());
            h.write_u64(bucket.machine_breaths.into());
            h.write_u64(bucket.ineffective.into());
        }
        h.write_u64(self.bucket_second);
        h.write_bool(self.counting);
        h.write_bool(self.suppressed);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn tracker() -> Tracker {
        let mut tracker = Tracker::default();
        tracker.start_counting();
        tracker
    }

    /// 刻みを `from..=to` で進める
    fn run(tracker: &mut Tracker, from: u64, to: u64) {
        for tick in from..=to {
            tracker.tick(tick);
        }
    }

    /// 無効な吸気努力: 収縮の間に機械が吸気を始めると決めなければ、収縮の終わりに数える。決めれば数えない
    #[test]
    fn ineffective_effort() {
        let mut t = tracker();
        t.on_effort(1000, 2000, true);
        run(&mut t, 1000, 1999);
        assert_eq!(t.counts().ineffective_efforts, 0);
        t.tick(2000);
        assert_eq!(t.counts().ineffective_efforts, 1);
        run(&mut t, 2001, 4000);
        assert_eq!(t.counts().ineffective_efforts, 1);
        // トリガーできた努力
        t.on_effort(5000, 6000, true);
        t.on_patient_trigger(5100);
        t.on_breath_start(5130, 5100, 1000);
        run(&mut t, 5000, 7000);
        assert_eq!(t.counts().ineffective_efforts, 1);
        // 収縮の終わりの刻みの判定は、収縮の外(無効)。その 1 つ前は、収縮の中
        t.on_effort(10_000, 11_000, true);
        run(&mut t, 10_000, 10_999);
        t.on_patient_trigger(11_000);
        t.on_breath_start(11_030, 11_000, 1000);
        run(&mut t, 11_000, 12_000);
        assert_eq!(t.counts().ineffective_efforts, 2);
        t.on_effort(15_000, 16_000, true);
        t.on_breath_start(16_029, 15_999, 1000);
        run(&mut t, 15_000, 17_000);
        assert_eq!(t.counts().ineffective_efforts, 2);
        // 弱い努力(Pk < 1 cmH2O)は数えない
        t.on_effort(20_000, 21_000, false);
        run(&mut t, 20_000, 22_000);
        assert_eq!(t.counts().ineffective_efforts, 2);
        // 時間で始まった吸気でも、収縮の間に始まれば無効ではない
        t.on_effort(25_000, 26_000, true);
        t.on_breath_start(25_500, 25_500, 1000);
        run(&mut t, 25_000, 27_000);
        assert_eq!(t.counts().ineffective_efforts, 2);
        assert_eq!(t.counts().auto_triggers, 0);
    }

    /// ダブルトリガー: 同じ努力の収縮の間に 2 回。間の呼気が、平均の吸気時間の半分より短いときだけ
    #[test]
    fn double_trigger() {
        let mut t = tracker();
        t.on_effort(1000, 2500, true);
        t.on_patient_trigger(1100);
        t.on_breath_start(1130, 1100, 600);
        t.on_insp_end(1730);
        // 間の呼気 200 ms < 600 ÷ 2
        t.on_patient_trigger(1900);
        t.on_breath_start(1930, 1900, 600);
        assert_eq!(t.counts().double_triggers, 1);
        t.on_insp_end(2530);
        // 間の呼気がちょうど半分(300 ms)なら数えない
        t.on_effort(5000, 6500, true);
        t.on_breath_start(5130, 5100, 600);
        t.on_insp_end(5730);
        t.on_breath_start(6030, 6000, 600);
        assert_eq!(t.counts().double_triggers, 1);
        t.on_insp_end(6630);
        // 2 回目の判定が、収縮の後なら数えない
        t.on_effort(9000, 10_000, true);
        t.on_breath_start(9130, 9100, 600);
        t.on_insp_end(9730);
        t.on_breath_start(10_030, 10_000, 600);
        assert_eq!(t.counts().double_triggers, 1);
        t.on_insp_end(10_630);
        // 別の努力の吸気が続いても数えない
        t.on_effort(12_000, 12_700, true);
        t.on_breath_start(12_130, 12_100, 600);
        t.on_insp_end(12_730);
        t.on_effort(12_800, 13_800, true);
        t.on_breath_start(12_930, 12_900, 600);
        assert_eq!(t.counts().double_triggers, 1);
        assert_eq!(t.counts().machine_breaths, 8);
    }

    /// オートトリガー: 患者のトリガーの判定が、どの努力の「収縮の区間とその前後 100 ms」とも重ならない
    #[test]
    fn auto_trigger() {
        let mut t = tracker();
        // 努力の無い所の判定: 100 ms 待ってから数える
        t.on_effort(1000, 2000, true);
        run(&mut t, 1000, 2500);
        t.on_patient_trigger(2501);
        t.on_breath_start(2531, 2501, 1000);
        run(&mut t, 2501, 2601);
        assert_eq!(t.counts().auto_triggers, 0);
        t.tick(2602);
        assert_eq!(t.counts().auto_triggers, 1);
        // 収縮の終わりから 100 ms 以内: 数えない
        t.on_effort(5000, 6000, true);
        run(&mut t, 5000, 6100);
        t.on_patient_trigger(6100);
        run(&mut t, 6101, 6400);
        assert_eq!(t.counts().auto_triggers, 1);
        // 101 ms 後: 数える
        t.on_effort(8000, 9000, true);
        run(&mut t, 8000, 9101);
        t.on_patient_trigger(9101);
        run(&mut t, 9102, 9400);
        assert_eq!(t.counts().auto_triggers, 2);
        // 判定の 100 ms 後までに努力が始まった: 数えない(始まりの前 100 ms に入る)
        t.on_patient_trigger(11_900);
        run(&mut t, 11_901, 12_000);
        t.on_effort(12_000, 13_000, true);
        run(&mut t, 12_000, 12_400);
        assert_eq!(t.counts().auto_triggers, 2);
        // 弱い努力(数えない努力)で始まった吸気も、オートトリガーではない
        t.on_effort(15_000, 16_000, false);
        t.on_patient_trigger(15_300);
        run(&mut t, 15_000, 15_600);
        assert_eq!(t.counts().auto_triggers, 2);
        // 内因性 PEEP で遅れたトリガー(収縮の中ほど)は、オートトリガーではない
        t.on_effort(20_000, 21_000, true);
        t.on_patient_trigger(20_700);
        run(&mut t, 20_000, 21_500);
        assert_eq!(t.counts().auto_triggers, 2);
    }

    /// 終了が早い・遅い: 神経の吸気の終わりから、神経の吸気時間の 1/3 以上
    #[test]
    fn early_and_late_cycle() {
        let mut t = tracker();
        // Ti 900 ms。300 ms 早い: 数える
        t.on_effort(1000, 1900, true);
        t.on_breath_start(1130, 1100, 800);
        t.on_insp_end(1600);
        assert_eq!(t.counts().early_cycles, 1);
        // 299 ms 早い: 数えない
        t.on_effort(5000, 5900, true);
        t.on_breath_start(5130, 5100, 800);
        t.on_insp_end(5601);
        assert_eq!(t.counts().early_cycles, 1);
        // 300 ms 遅い: 数える。299 ms は数えない
        t.on_effort(9000, 9900, true);
        t.on_breath_start(9130, 9100, 800);
        t.on_insp_end(10_200);
        assert_eq!(t.counts().late_cycles, 1);
        t.on_effort(13_000, 13_900, true);
        t.on_breath_start(13_130, 13_100, 800);
        t.on_insp_end(14_199);
        assert_eq!(t.counts().late_cycles, 1);
        // 努力と関係なく始まった吸気(時間で始まり、収縮の外)は見ない
        t.on_breath_start(20_000, 20_000, 800);
        t.on_insp_end(23_000);
        assert_eq!((t.counts().early_cycles, t.counts().late_cycles), (1, 1));
        // 弱い努力の相手は見ない
        t.on_effort(30_000, 30_900, false);
        t.on_breath_start(30_130, 30_100, 800);
        t.on_insp_end(30_200);
        assert_eq!((t.counts().early_cycles, t.counts().late_cycles), (1, 1));
    }

    /// 非同調指数 = 非同調の数 ÷ (機械の呼吸の数 + 無効な吸気努力の数)。最後の 60 秒は、桶から
    #[test]
    fn index_and_last_60_seconds() {
        let mut t = tracker();
        assert_eq!(t.counts().index_permil(), None);
        assert_eq!(t.last_index_permil(), None);
        // 10 秒までに: 機械の呼吸 3、無効 1、流量の不足 1
        t.tick(0);
        for start in [1000, 4000, 7000] {
            t.tick(start);
            t.on_breath_start(start, start, 1000);
            t.on_insp_end(start + 1000);
        }
        t.on_effort(8500, 9500, true);
        run(&mut t, 8500, 9500);
        t.on_flow_starved(9499);
        let counts = t.counts();
        assert_eq!((counts.machine_breaths, counts.events()), (3, 2));
        // 2 ÷ (3 + 1) = 50 %
        assert_eq!(counts.index_permil(), Some(500));
        assert_eq!(t.last_index_permil(), Some(500));
        // その後 100 秒は、非同調の無い呼吸が 3 秒ごと
        run(&mut t, 9501, 11_999);
        for start in (12_000..110_000).step_by(3000) {
            run(&mut t, (start - 2999).max(12_000), start);
            t.on_breath_start(start, start, 1000);
            t.on_insp_end(start + 1000);
        }
        assert_eq!(t.last_index_permil(), Some(0));
        // 全体は、2 ÷ (36 + 1)
        assert_eq!(t.counts().machine_breaths, 36);
        assert_eq!(t.counts().index_permil(), Some(54));
    }

    /// 流量の不足は、印の刻みが、数える努力の収縮の間にあるときだけ数える
    #[test]
    fn flow_starvation_needs_a_counted_effort() {
        let mut t = tracker();
        // 努力が無い
        t.on_flow_starved(500);
        assert_eq!(t.counts().flow_starvations, 0);
        // 弱い努力(数えない)の収縮の間
        t.on_effort(1000, 2000, false);
        t.on_flow_starved(1500);
        assert_eq!(t.counts().flow_starvations, 0);
        // 数える努力の収縮の間(始まりの刻みは入る・終わりの刻みは入らない)
        t.on_effort(3000, 4000, true);
        t.on_flow_starved(2999);
        t.on_flow_starved(4000);
        assert_eq!(t.counts().flow_starvations, 0);
        t.on_flow_starved(3000);
        t.on_flow_starved(3999);
        assert_eq!(t.counts().flow_starvations, 2);
    }

    /// 数えない区間(PEEP を上げた直後・ホールド): その間は数えず、その間に収縮していた努力は、相手から外す
    #[test]
    fn suppressed_ticks_are_not_counted() {
        let mut t = tracker();
        // 収縮 1000〜2000 の途中の 1500〜1600 が、数えない区間。機械の吸気は始まらなかったが、無効な吸気努力にしない
        t.on_effort(1000, 2000, true);
        run(&mut t, 1000, 1499);
        t.set_suppressed(true);
        run(&mut t, 1500, 1600);
        t.on_flow_starved(1550);
        t.set_suppressed(false);
        run(&mut t, 1601, 2500);
        assert_eq!(t.counts(), Counts::default());
        // 区間の後に始まった努力は、ふつうに数える
        t.on_effort(3000, 4000, true);
        run(&mut t, 3000, 4000);
        assert_eq!(t.counts().ineffective_efforts, 1);
        // 相手の努力が区間にかかった呼吸は、終了の早い遅いを見ない
        t.on_effort(5000, 6000, true);
        run(&mut t, 5000, 5100);
        t.on_breath_start(5130, 5100, 1000);
        t.set_suppressed(true);
        run(&mut t, 5101, 5150);
        t.set_suppressed(false);
        run(&mut t, 5151, 5200);
        t.on_insp_end(5200);
        run(&mut t, 5201, 6500);
        let counts = t.counts();
        assert_eq!((counts.early_cycles, counts.ineffective_efforts), (0, 1));
    }

    /// 準備の時間の間は数えない(努力と呼吸の照らし合わせは続ける)
    #[test]
    fn nothing_is_counted_before_counting_starts() {
        let mut t = Tracker::default();
        t.on_effort(1000, 2000, true);
        run(&mut t, 1000, 2500);
        t.on_breath_start(3000, 3000, 1000);
        t.on_flow_starved(1500);
        assert_eq!(t.counts(), Counts::default());
        assert_eq!(t.last_index_permil(), None);
        // 準備の終わりをまたぐ努力は、終わりに数える
        t.on_effort(59_500, 60_500, true);
        run(&mut t, 59_500, 59_999);
        t.start_counting();
        run(&mut t, 60_000, 60_500);
        assert_eq!(t.counts().ineffective_efforts, 1);
    }
}
