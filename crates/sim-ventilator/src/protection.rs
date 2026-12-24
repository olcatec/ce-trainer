//! 肺保護の指標(docs/models/ventilator.md「記録する指標」)。
//!
//! 1 呼吸ごとに、次の 7 つの値を整数で残す。機械の測定値ではなく、肺の状態から出す値を含む
//! (操作者がホールドで測った値は、機械の側に別に残る)。
//!
//! | 値                           | 取る時期と出し方                                                        |
//! | ---------------------------- | ----------------------------------------------------------------------- |
//! | 予測体重あたりの 1 回換気量  | 呼吸の終わり。呼気の 1 回換気量 ÷ 予測体重                              |
//! | プラトー圧に当たる値         | 吸気の終わり。力を抜いたときの肺胞内圧の、区画の中の最高                |
//! | 駆動圧に当たる値             | プラトー圧に当たる値 − その呼吸の始まりの総 PEEP                        |
//! | 総 PEEP                      | 呼気の終わり(次の吸気の始まり)。力を抜いたときの肺胞内圧の、区画の平均 |
//! | 内因性 PEEP                  | 総 PEEP − 設定の PEEP                                                   |
//! | ピーク圧                     | 呼吸の終わり。1 呼吸の測定値                                            |
//! | 吸気終末の経肺圧             | 吸気の終わり。区画の中の最高                                            |
//!
//! 「最後」は、終える前の 60 秒に終わった呼吸の平均。「全体の最悪」は、値ごとの最高。
//! 窓の平均は持たず、1 秒ごとの整数の桶(呼吸の数と、値ごとの合計)で持つ。

use serde::Serialize;

use crate::hash::Fnv;
use crate::units::div_round;

/// 「最後」に使う秒の数
const LAST_SECONDS: usize = 60;
/// 値の数
const VALUES: usize = 7;

/// 1 呼吸(か、その平均・最高)の肺保護の値
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
pub struct Protection {
    /// 予測体重あたりの 1 回換気量(0.1 mL/kg)
    pub vt_per_pbw_dmlpkg: i32,
    /// プラトー圧に当たる値: 吸気の終わりの肺胞内圧の最高(0.01 cmH2O)
    pub plateau_ccm: i32,
    /// 駆動圧に当たる値(0.01 cmH2O)
    pub driving_ccm: i32,
    /// 総 PEEP: 呼気の終わりの肺胞内圧(0.01 cmH2O)
    pub total_peep_ccm: i32,
    /// 内因性 PEEP(0.01 cmH2O)
    pub intrinsic_peep_ccm: i32,
    /// ピーク圧(0.01 cmH2O)
    pub peak_ccm: i32,
    /// 吸気終末の経肺圧(0.01 cmH2O)
    pub transpulmonary_ccm: i32,
}

impl Protection {
    fn values(&self) -> [i32; VALUES] {
        [
            self.vt_per_pbw_dmlpkg,
            self.plateau_ccm,
            self.driving_ccm,
            self.total_peep_ccm,
            self.intrinsic_peep_ccm,
            self.peak_ccm,
            self.transpulmonary_ccm,
        ]
    }

    fn from_values(values: [i32; VALUES]) -> Self {
        let [vt, plateau, driving, total, intrinsic, peak, transpulmonary] = values;
        Protection {
            vt_per_pbw_dmlpkg: vt,
            plateau_ccm: plateau,
            driving_ccm: driving,
            total_peep_ccm: total,
            intrinsic_peep_ccm: intrinsic,
            peak_ccm: peak,
            transpulmonary_ccm: transpulmonary,
        }
    }
}

/// 肺保護の指標(最後の 60 秒と、全体の最悪)。呼吸が 1 つも終わっていなければ無い
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
pub struct ProtectionMetrics {
    /// 最後の 60 秒に終わった呼吸の平均
    pub last: Option<Protection>,
    /// 全体の最悪(値ごとの最高)
    pub worst: Option<Protection>,
}

/// 1 秒ぶんの、終わった呼吸の数と値ごとの合計
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
struct Bucket {
    breaths: u32,
    sums: [i64; VALUES],
}

/// 呼吸の終わりに渡す、機械の測定値と設定
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct EndedBreath {
    /// 呼気の 1 回換気量(mL)
    pub vte_ml: i32,
    /// ピーク圧(0.01 cmH2O)
    pub peak_ccm: i32,
    /// 設定の PEEP(0.01 cmH2O)
    pub set_peep_ccm: i32,
    /// 予測体重(g)
    pub pbw_g: u32,
}

#[derive(Clone, Debug)]
pub struct Tracker {
    /// 数えているか(準備の時間の間は残さない)
    counting: bool,
    /// いまの呼吸の始まり(前の呼気の終わり)の総 PEEP(0.01 cmH2O)
    start_total_peep_ccm: Option<i32>,
    /// いまの呼吸の吸気の終わりの、プラトー圧に当たる値と経肺圧(0.01 cmH2O)
    insp_end_ccm: Option<(i32, i32)>,
    /// 1 秒ごとの桶(輪)
    buckets: [Bucket; LAST_SECONDS],
    /// いまの桶の秒(刻み ÷ 1000)
    bucket_second: u64,
    worst: Option<[i32; VALUES]>,
}

impl Default for Tracker {
    fn default() -> Self {
        Tracker {
            counting: false,
            start_total_peep_ccm: None,
            insp_end_ccm: None,
            buckets: [Bucket::default(); LAST_SECONDS],
            bucket_second: 0,
            worst: None,
        }
    }
}

impl Tracker {
    /// 数え始める(準備の時間の終わりに呼ぶ)。いまの呼吸の始まりの総 PEEP は、準備の間も覚えている
    pub fn start_counting(&mut self) {
        self.counting = true;
    }

    fn bucket(&mut self) -> &mut Bucket {
        let index = (self.bucket_second % LAST_SECONDS as u64) as usize;
        &mut self.buckets[index]
    }

    /// 刻みごとに呼ぶ。新しい秒に入ったら、その桶(60 秒前の値)を空にする
    pub fn tick(&mut self, tick: u64) {
        let second = tick / 1000;
        while self.bucket_second < second {
            self.bucket_second += 1;
            *self.bucket() = Bucket::default();
        }
    }

    /// 吸気が終わった。プラトー圧に当たる値と、吸気終末の経肺圧(0.01 cmH2O)
    pub fn on_insp_end(&mut self, plateau_ccm: i32, transpulmonary_ccm: i32) {
        self.insp_end_ccm = Some((plateau_ccm, transpulmonary_ccm));
    }

    /// 吸気が始まった。`total_peep_ccm` は、この刻み(呼気の終わり)の総 PEEP。`ended` は、いま終わった呼吸(あれば)
    pub fn on_breath_start(&mut self, total_peep_ccm: i32, ended: Option<EndedBreath>) {
        let start_ccm = self.start_total_peep_ccm.replace(total_peep_ccm);
        let insp_end_ccm = self.insp_end_ccm.take();
        let (Some(ended), Some(start_ccm), Some((plateau_ccm, transpulmonary_ccm))) =
            (ended, start_ccm, insp_end_ccm)
        else {
            return;
        };
        if !self.counting {
            return;
        }
        // mL ÷ kg を 0.1 の単位で: mL × 10 ÷ (g ÷ 1000)
        let vt = div_round(
            i64::from(ended.vte_ml) * 10_000,
            i64::from(ended.pbw_g.max(1)),
        );
        let values = Protection {
            vt_per_pbw_dmlpkg: i32::try_from(vt).unwrap_or(i32::MAX),
            plateau_ccm,
            driving_ccm: plateau_ccm - start_ccm,
            total_peep_ccm,
            intrinsic_peep_ccm: total_peep_ccm - ended.set_peep_ccm,
            peak_ccm: ended.peak_ccm,
            transpulmonary_ccm,
        }
        .values();
        let bucket = self.bucket();
        bucket.breaths += 1;
        for (sum, value) in bucket.sums.iter_mut().zip(values) {
            *sum += i64::from(value);
        }
        let mut worst = self.worst.unwrap_or(values);
        for (worst, value) in worst.iter_mut().zip(values) {
            *worst = (*worst).max(value);
        }
        self.worst = Some(worst);
    }

    pub fn metrics(&self) -> ProtectionMetrics {
        let mut breaths = 0_i64;
        let mut sums = [0_i64; VALUES];
        for bucket in &self.buckets {
            breaths += i64::from(bucket.breaths);
            for (sum, value) in sums.iter_mut().zip(bucket.sums) {
                *sum += value;
            }
        }
        let last = (breaths > 0).then(|| {
            let mean = sums.map(|sum| i32::try_from(div_round(sum, breaths)).unwrap_or(i32::MAX));
            Protection::from_values(mean)
        });
        ProtectionMetrics {
            last,
            worst: self.worst.map(Protection::from_values),
        }
    }

    pub fn hash_into(&self, h: &mut Fnv) {
        h.write_bool(self.counting);
        h.write_opt(self.start_total_peep_ccm.map(|v| i64::from(v) as u64));
        h.write_bool(self.insp_end_ccm.is_some());
        if let Some((plateau_ccm, transpulmonary_ccm)) = self.insp_end_ccm {
            h.write_u64(i64::from(plateau_ccm) as u64);
            h.write_u64(i64::from(transpulmonary_ccm) as u64);
        }
        for bucket in &self.buckets {
            h.write_u64(bucket.breaths.into());
            for sum in bucket.sums {
                h.write_u64(sum as u64);
            }
        }
        h.write_u64(self.bucket_second);
        h.write_bool(self.worst.is_some());
        if let Some(worst) = self.worst {
            for value in worst {
                h.write_u64(i64::from(value) as u64);
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn ended(vte_ml: i32, peak_ccm: i32) -> Option<EndedBreath> {
        Some(EndedBreath {
            vte_ml,
            peak_ccm,
            set_peep_ccm: 500,
            pbw_g: 66_000,
        })
    }

    fn tracker() -> Tracker {
        let mut tracker = Tracker::default();
        tracker.start_counting();
        tracker
    }

    /// 1 呼吸の値: 駆動圧は、その呼吸の始まりの総 PEEP から。内因性 PEEP は、終わりの総 PEEP − 設定の PEEP
    #[test]
    fn one_breath_values() {
        let mut t = tracker();
        // 最初の吸気の始まり: まだ終わった呼吸が無い
        t.on_breath_start(620, None);
        assert_eq!(t.metrics().last, None);
        t.on_insp_end(1850, 1210);
        t.on_breath_start(700, ended(462, 2530));
        let expected = Protection {
            // 462 mL ÷ 66 kg = 7.0 mL/kg
            vt_per_pbw_dmlpkg: 70,
            plateau_ccm: 1850,
            driving_ccm: 1850 - 620,
            total_peep_ccm: 700,
            intrinsic_peep_ccm: 200,
            peak_ccm: 2530,
            transpulmonary_ccm: 1210,
        };
        let metrics = t.metrics();
        assert_eq!(metrics.last, Some(expected));
        assert_eq!(metrics.worst, Some(expected));
    }

    /// 「最後」は 60 秒に終わった呼吸の平均、「最悪」は全体の値ごとの最高
    #[test]
    fn last_is_a_mean_and_worst_is_a_maximum() {
        let mut t = tracker();
        t.on_breath_start(500, None);
        // 5 秒ごとの呼吸。3 つ目だけ大きい
        for (n, (vte, plateau)) in [(400, 1500), (420, 1600), (800, 3000), (410, 1700)]
            .into_iter()
            .enumerate()
        {
            let end_tick = (n as u64 + 1) * 5000;
            t.tick(end_tick);
            t.on_insp_end(plateau, plateau - 600);
            t.on_breath_start(500, ended(vte, plateau + 500));
        }
        let metrics = t.metrics();
        let last = metrics.last.expect("呼吸が無い");
        assert_eq!(last.plateau_ccm, (1500 + 1600 + 3000 + 1700) / 4);
        let worst = metrics.worst.expect("呼吸が無い");
        assert_eq!(worst.plateau_ccm, 3000);
        assert_eq!(worst.vt_per_pbw_dmlpkg, 121);
        assert_eq!(worst.driving_ccm, 2500);
        // 3 つ目の呼吸(15 秒に終わった)から 60 秒過ぎると、「最後」から外れる。「最悪」には残る
        for tick in (20_001..=76_000).step_by(1000) {
            t.tick(tick);
        }
        t.on_insp_end(1400, 800);
        t.on_breath_start(500, ended(400, 1900));
        let metrics = t.metrics();
        // 残るのは 4 つ目(20 秒に終わった)と、いまの呼吸
        assert_eq!(metrics.last.map(|p| p.plateau_ccm), Some((1700 + 1400) / 2));
        assert_eq!(metrics.worst.map(|p| p.plateau_ccm), Some(3000));
        for tick in (76_001..=140_000).step_by(1000) {
            t.tick(tick);
        }
        assert_eq!(t.metrics().last, None);
    }

    /// 準備の時間の間は残さない。数え始めた後の最初の呼吸は、準備の間の始まりの総 PEEP を使う
    #[test]
    fn nothing_is_recorded_before_counting_starts() {
        let mut t = Tracker::default();
        t.on_breath_start(500, None);
        t.on_insp_end(1500, 900);
        t.on_breath_start(640, ended(400, 2000));
        assert_eq!(t.metrics().worst, None);
        t.start_counting();
        t.on_insp_end(1500, 900);
        t.on_breath_start(650, ended(400, 2000));
        assert_eq!(t.metrics().worst.map(|p| p.driving_ccm), Some(1500 - 640));
    }
}
