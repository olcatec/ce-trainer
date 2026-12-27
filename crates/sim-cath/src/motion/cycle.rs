//! 1 拍の形。R 波を 0 ms として、心室の収縮と心房の収縮の進み具合(0〜1)を返す。
//! 拍ごとの長さ(RR のゆらぎ)と呼吸は `rhythm.rs` の `Cycle` が受け持つ。
//!
//! 値は目安(docs/models/cath.md「拍動」)。監修の前。
//! - 等容収縮 50 ms → 駆出(心拍が速いほど短い)→ 等容弛緩 70 ms → 急速充満 → 緩徐充満 → 心房の収縮
//! - 心房の収縮は、次の R 波の 160 ms 前から(PR 間隔の目安。1 拍の 0.8〜1.0 にあたる: Shechter 2006)
//! - 房室弁輪の下降の戻りは、急速充満で約 2/3・心房の収縮で約 1/3(Peverill 2019・Seemann 2017)。間の緩徐充満はほぼ止まる
//! - 心房の大きさは、R 波で最小・収縮末期で最大・心房の収縮の前(pre-A)でその間(Maceira 2016 の容積から)

use libm::{cos, sin};

use core::f64::consts::PI;

/// 等容収縮(R 波から駆出の始まりまで)
const ISOVOLUMIC_CONTRACTION_MS: f64 = 50.0;
/// 等容弛緩
const ISOVOLUMIC_RELAXATION_MS: f64 = 70.0;
/// 急速充満が終わったときに、心室に残る縮み(緩徐充満と心房の収縮で 0 に戻る)。
/// 弁輪の下降のうち心房の収縮で戻る割合: 僧帽弁輪 29〜37 %(Peverill 2019)・三尖弁輪 32 %(Sivak 2016)
const AFTER_RAPID_FILLING: f64 = 0.36;
/// 緩徐充満(拡張中期の静止)での戻りの上限。冠動脈もほぼ止まる(Johnson 2004・Wang 1999)
const SLOW_FILLING_DROP: f64 = 0.08;
/// 心房の収縮の前(pre-A)の心房の大きさ(最小 0・最大 1 の間の位置)。
/// 左房の容積 最大 75・pre-A 50・最小 32 mL(Maceira 2016)の立方根から (1.16 − 1) ÷ (1.33 − 1) ≈ 0.45
const PRE_A_ATRIAL_SIZE: f64 = 0.45;
/// 心房の収縮の始まり(次の R 波の前)と長さ
const ATRIAL_LEAD_MS: f64 = 160.0;
const ATRIAL_DURATION_MS: f64 = 150.0;

/// ある時刻の時相
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Phases {
    /// 心室の収縮の基準(0: 拡張末期 〜 1: 収縮末期)。外部への時相信号に使う
    pub ventricle: f64,
    /// 左室の長軸方向の短縮の進み(0〜1)。弁輪が先に下がる
    pub lv_longitudinal: f64,
    /// 左室外面の径方向の短縮の進み(0〜1)。長軸方向より遅れて速度が最大になる
    pub lv_radial: f64,
    /// 右室の心尖寄りの短縮と自由壁が中隔へ寄る動きの進み(0〜1)
    pub rv_free_wall: f64,
    /// 三尖弁輪が心尖側へ下がる動きの進み(0〜1)。自由壁の心尖側より遅く最大になる
    pub rv_annulus: f64,
    /// 心尖側の回転の進み(収縮末期 1)。長軸の伸びに先行してほどける
    pub apical_rotation: f64,
    /// 心基部の回転の進み(等容収縮では負、収縮末期 1)。心尖と逆方向を正にとる
    pub basal_rotation: f64,
    /// 心房の収縮の強さ(0〜1)。心房の収縮の間だけ 0 より大きい
    pub atrium: f64,
    /// 心房の大きさ(0: 最小 = R 波 〜 1: 最大 = 収縮末期)。心房の壁の径方向の動きに使う
    pub atrial_size: f64,
    /// 大動脈の脈(0〜1)。駆出の始まりで立ち上がり、ゆっくり下がる
    pub arterial: f64,
    /// 横隔膜の下がり(mm。尾側が正。呼気の終わり・息止めの始まりが 0)。心臓の呼吸の動きに使う
    pub breath_mm: f64,
}

/// 1 拍の形(1 拍の長さから決まる)
#[derive(Clone, Copy, Debug)]
pub struct Beat {
    /// 1 拍の長さ(ms)
    pub length_ms: f64,
    /// 駆出時間(ms)。心拍が速いほど短い(Weissler の式の目安: 413 − 1.7 × 心拍数)
    pub ejection_ms: f64,
}

fn smooth(x: f64) -> f64 {
    let x = x.clamp(0.0, 1.0);
    (1.0 - cos(PI * x)) / 2.0
}

// 速度を 0 → 1 → 0.65 → 0 と折れ線で近似し、積分を全区間の面積で割って変位にする。
// 時間は収縮期の割合。早い速度のピークの後も短縮は続き、末期に減速する。
fn shortening(t: f64, start: f64, peak: f64, brake: f64) -> f64 {
    const LATE: f64 = 0.65;
    let rise = peak - start;
    let coast = brake - peak;
    let fall = 1.0 - brake;
    let area = (rise + (1.0 + LATE) * coast + LATE * fall) * 0.5;
    if t < peak {
        let dt = (t - start).max(0.0);
        dt * dt / (2.0 * rise * area)
    } else if t < brake {
        let dt = t - peak;
        (0.5 * rise + dt * (1.0 - 0.5 * (1.0 - LATE) * dt / coast)) / area
    } else {
        let dt = 1.0 - t.min(1.0);
        1.0 - LATE * dt * dt / (2.0 * fall * area)
    }
}

impl Beat {
    pub fn new(heart_rate_bpm: u32) -> Self {
        Beat::with_length(60_000.0 / f64::from(heart_rate_bpm.clamp(30, 180)))
    }

    /// 1 拍の長さ(ms)から。駆出時間は、その長さの心拍数の値
    pub fn with_length(length_ms: f64) -> Self {
        let rate = 60_000.0 / length_ms.max(1.0);
        // 速い心拍でも、収縮が 1 拍の半分を超えないようにする
        let ejection_ms = (413.0 - 1.7 * rate).clamp(160.0, length_ms * 0.5);
        Beat {
            length_ms,
            ejection_ms,
        }
    }

    /// 収縮末期(駆出の終わり)の時刻(R 波から)
    pub fn end_systole_ms(&self) -> f64 {
        ISOVOLUMIC_CONTRACTION_MS + self.ejection_ms
    }

    /// 時刻 `t_ms`(この拍の R 波から)の駆出の進み: (この拍の駆出の進んだ割合 0〜1, 駆出が終わってからの時間 ms)。
    /// 駆出の前は (0, 前の拍の駆出の終わりからの時間)。前の拍は、この拍と同じ長さとみなす
    pub fn ejection_progress(&self, t_ms: f64) -> (f64, f64) {
        let t = t_ms.rem_euclid(self.length_ms);
        let progress = ((t - ISOVOLUMIC_CONTRACTION_MS) / self.ejection_ms).clamp(0.0, 1.0);
        let end = self.end_systole_ms();
        let since = if t >= end {
            t - end
        } else {
            t + self.length_ms - end
        };
        (progress, since)
    }

    /// 時刻 `t_ms`(この拍の R 波から。1 拍で繰り返す)の時相。呼吸は入れない
    pub fn phases(&self, t_ms: f64) -> Phases {
        let t = t_ms.rem_euclid(self.length_ms);
        let (apical_rotation, basal_rotation) = self.rotation(t);
        let ventricle = self.ventricle(t);
        let (lv_longitudinal, lv_radial) = self.left_ventricle(t, ventricle);
        let (rv_free_wall, rv_annulus) = self.right_ventricle(t, ventricle);
        Phases {
            ventricle,
            lv_longitudinal,
            lv_radial,
            rv_free_wall,
            rv_annulus,
            apical_rotation,
            basal_rotation,
            atrium: self.atrium(t),
            atrial_size: self.atrial_size(t),
            arterial: self.arterial(t),
            breath_mm: 0.0,
        }
    }

    /// 収縮期(R 波から等容弛緩の終わりまで)なら 1、拡張期なら 0。境目は 30 ms でなめらかに変わる。
    /// 冠動脈の流れ(収縮期に少ない)に使う
    pub fn systole_weight(&self, t_ms: f64) -> f64 {
        let t = t_ms.rem_euclid(self.length_ms);
        let end = self.end_systole_ms() + ISOVOLUMIC_RELAXATION_MS;
        (t / 30.0).min((end - t) / 30.0).clamp(0.0, 1.0)
    }

    /// 駆出の間(大動脈弁が開いている間)なら 1。洞の洗い流しに使う
    pub fn ejection_weight(&self, t_ms: f64) -> f64 {
        let t = t_ms.rem_euclid(self.length_ms);
        ((t - ISOVOLUMIC_CONTRACTION_MS) / 25.0)
            .min((self.end_systole_ms() - t) / 25.0)
            .clamp(0.0, 1.0)
    }

    /// 拡張期の区切り: (等容弛緩の終わり, 急速充満の長さ, 心房の収縮の始まり)
    pub(crate) fn diastole_marks(&self) -> (f64, f64, f64) {
        let relax_end = self.end_systole_ms() + ISOVOLUMIC_RELAXATION_MS;
        let diastole = (self.length_ms - relax_end).max(1.0);
        // 急速充満は拡張期の 35 %(120〜200 ms)、心房の収縮は最後の部分
        let rapid = (diastole * 0.35).clamp(120.0, 200.0).min(diastole * 0.6);
        let atrial_start = self.length_ms - ATRIAL_LEAD_MS.min(diastole - rapid);
        (relax_end, rapid, atrial_start)
    }

    // 健常者の心筋速度 MRI (Simpson 2013, Table 2) に合わせ、長軸と径方向の速度の山を分ける。
    fn left_ventricle(&self, t: f64, reference: f64) -> (f64, f64) {
        let end = self.end_systole_ms();
        if t < end {
            let u = t / end;
            return (
                shortening(u, 0.0, 0.17, 0.78),
                shortening(u, 0.12, 0.34, 0.73),
            );
        }
        // ねじれが解け始めてから弁輪が戻る。急速充満の終わりで共通の緩徐充満につなぐ。
        let (relax_end, rapid, _) = self.diastole_marks();
        let duration = relax_end + rapid - end;
        if t < relax_end + rapid {
            let u = (t - end) / duration;
            let release = |start: f64| {
                let p = ((u - start) / (1.0 - start)).clamp(0.0, 1.0);
                1.0 - (1.0 - AFTER_RAPID_FILLING) * p * p * (3.0 - 2.0 * p)
            };
            return (release(0.10), release(0.18));
        }
        (reference, reference)
    }

    // 右室自由壁の短縮は心尖側で先に最大となる(SENC MRI, PMID 19025945)。
    // 三尖弁輪は初めから動き、収縮中盤に加速する。短い拍でも急速充満の終わりで共通の位相に戻す。
    fn right_ventricle(&self, t: f64, reference: f64) -> (f64, f64) {
        let end = self.end_systole_ms();
        let (relax_end, rapid, _) = self.diastole_marks();
        let filled = relax_end + rapid;
        if t >= filled {
            return (reference, reference);
        }
        let release = |peak: f64| {
            let u = (t - peak) / (filled - peak);
            1.0 - (1.0 - AFTER_RAPID_FILLING) * smooth(u)
        };
        let wall_end = 0.96 * end;
        let annulus_end = end + (0.06 * end).min(0.2 * (filled - end));
        let wall = if t < wall_end {
            shortening(t / wall_end, 0.02, 0.34, 0.71)
        } else {
            release(wall_end)
        };
        let annulus = if t < annulus_end {
            let u = t / annulus_end;
            0.5 * shortening(u, 0.0, 0.15, 0.77) + 0.5 * smooth((u - 0.085) / 0.77)
        } else {
            release(annulus_end)
        };
        (wall, annulus)
    }

    // 回転は長軸の短縮と異なる時相を持つ。時刻と強さは動画用の近似(docs/models/cath.md)。
    fn rotation(&self, t: f64) -> (f64, f64) {
        let end = self.end_systole_ms();
        if t < end {
            // 心尖から見て初めは全体が反時計回り。心基部が反転してからねじれが増す。
            let u = t / end;
            let early = smooth(u / 0.24);
            let apex = 0.15 * early + 0.85 * smooth((u - 0.19) / 0.76);
            let base = 1.30 * shortening(u, 0.24, 0.40, 0.76) - 0.30 * early;
            return (apex, base);
        }
        // 等容弛緩中に約半分が戻り、急速充満でほぼ消える。次の R 波に持ち越さない。
        let (_, rapid, _) = self.diastole_marks();
        let elapsed = t - end;
        let duration = (ISOVOLUMIC_RELAXATION_MS + rapid).min(self.length_ms - end);
        let recoil = |fast_ms: f64| {
            let fast = smooth(elapsed / fast_ms.min(duration));
            let tail = smooth(elapsed / duration);
            1.0 - 0.68 * fast - 0.32 * tail
        };
        (recoil(120.0), recoil(148.0))
    }

    fn ventricle(&self, t: f64) -> f64 {
        let ejection_start = ISOVOLUMIC_CONTRACTION_MS;
        let ejection_end = self.end_systole_ms();
        let (relax_end, rapid, atrial_start) = self.diastole_marks();
        // 緩徐充満での戻りは、その長さに比例させる(速い心拍では、緩徐充満がほとんど無い)
        let slow_span = (atrial_start - relax_end - rapid).max(0.0);
        let slow_drop = SLOW_FILLING_DROP * (slow_span / 200.0).min(1.0);
        if t < ejection_start {
            0.0
        } else if t < ejection_end {
            smooth((t - ejection_start) / self.ejection_ms)
        } else if t < relax_end {
            1.0
        } else if t < relax_end + rapid {
            1.0 - (1.0 - AFTER_RAPID_FILLING) * smooth((t - relax_end) / rapid)
        } else if t < atrial_start {
            // 緩徐充満: 少しずつ戻る
            AFTER_RAPID_FILLING * (1.0 - slow_drop * (t - relax_end - rapid) / slow_span.max(1.0))
        } else {
            // 心房の収縮が、残りを押し込む
            let span = (self.length_ms - atrial_start).max(1.0);
            AFTER_RAPID_FILLING * (1.0 - slow_drop) * (1.0 - smooth((t - atrial_start) / span))
        }
    }

    /// 心房の大きさ: 駆出で最大まで膨らみ(リザーバー)、急速充満で pre-A まで戻り(導管)、心房の収縮で最小へ(ブースター)
    fn atrial_size(&self, t: f64) -> f64 {
        let ejection_start = ISOVOLUMIC_CONTRACTION_MS;
        let ejection_end = self.end_systole_ms();
        let (relax_end, rapid, atrial_start) = self.diastole_marks();
        if t < ejection_start {
            0.0
        } else if t < ejection_end {
            smooth((t - ejection_start) / self.ejection_ms)
        } else if t < relax_end {
            1.0
        } else if t < relax_end + rapid {
            1.0 - (1.0 - PRE_A_ATRIAL_SIZE) * smooth((t - relax_end) / rapid)
        } else if t < atrial_start {
            PRE_A_ATRIAL_SIZE
        } else {
            let span = (self.length_ms - atrial_start).max(1.0);
            PRE_A_ATRIAL_SIZE * (1.0 - smooth((t - atrial_start) / span))
        }
    }

    fn atrium(&self, t: f64) -> f64 {
        // 次の R 波の 160 ms 前に始まり、150 ms で終わる(R 波の直前に弛緩)
        let start = self.length_ms - ATRIAL_LEAD_MS;
        let x = (t - start) / ATRIAL_DURATION_MS;
        if (0.0..=1.0).contains(&x) {
            sin(PI * x)
        } else {
            0.0
        }
    }

    fn arterial(&self, t: f64) -> f64 {
        let start = ISOVOLUMIC_CONTRACTION_MS;
        let rise = 110.0;
        if t < start {
            // 前の拍の脈の残り
            let since_peak = t + self.length_ms - start - rise;
            self.decay(since_peak)
        } else if t < start + rise {
            let floor = self.decay(self.length_ms - rise);
            floor + (1.0 - floor) * smooth((t - start) / rise)
        } else {
            self.decay(t - start - rise)
        }
    }

    fn decay(&self, since_peak_ms: f64) -> f64 {
        let span = (self.length_ms - 110.0).max(1.0);
        (1.0 - since_peak_ms / span).clamp(0.0, 1.0)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn ejection_progress_runs_through_ejection_and_counts_time_after_it() {
        let beat = Beat::new(70);
        let end = beat.end_systole_ms();
        // 駆出の前は 0 で、前の拍の駆出の終わりから数える
        let (before, since) = beat.ejection_progress(10.0);
        assert_eq!(before, 0.0);
        assert!((since - (10.0 + beat.length_ms - end)).abs() < 1e-9);
        // 駆出の中ほどで半分、終わりで 1、その後も 1 のまま時間だけ進む
        let (half, _) = beat.ejection_progress(ISOVOLUMIC_CONTRACTION_MS + beat.ejection_ms / 2.0);
        assert!((half - 0.5).abs() < 1e-9);
        let (after, since) = beat.ejection_progress(end + 100.0);
        assert_eq!(after, 1.0);
        assert!((since - 100.0).abs() < 1e-9);
    }

    #[test]
    fn ventricle_contracts_then_relaxes_within_one_beat() {
        let cycle = Beat::new(70);
        assert_eq!(cycle.phases(0.0).ventricle, 0.0);
        assert!((cycle.phases(cycle.end_systole_ms()).ventricle - 1.0).abs() < 1e-9);
        // 急速充満の後は、約 2/3 戻っている
        assert!(cycle.phases(cycle.end_systole_ms() + 300.0).ventricle < 0.4);
        // 拍の終わりには拡張末期に戻る
        assert!(cycle.phases(cycle.length_ms - 0.5).ventricle < 0.01);
    }

    #[test]
    fn values_stay_in_range_and_are_continuous() {
        for rate in [45, 60, 70, 90, 120] {
            let cycle = Beat::new(rate);
            let mut previous = cycle.phases(-1.0);
            let mut t = 0.0;
            while t < cycle.length_ms * 2.0 {
                let now = cycle.phases(t);
                for (a, b) in [
                    (now.ventricle, previous.ventricle),
                    (now.atrium, previous.atrium),
                    (now.atrial_size, previous.atrial_size),
                    (now.arterial, previous.arterial),
                ] {
                    assert!(
                        (0.0..=1.0).contains(&a),
                        "範囲の外 {a} (心拍 {rate}・{t} ms)"
                    );
                    assert!((a - b).abs() < 0.03, "飛び {b} → {a} (心拍 {rate}・{t} ms)");
                }
                previous = now;
                t += 1.0;
            }
        }
    }

    #[test]
    fn atrium_contracts_just_before_the_r_wave_while_the_ventricle_is_relaxed() {
        let cycle = Beat::new(70);
        let peak = cycle.length_ms - ATRIAL_LEAD_MS + ATRIAL_DURATION_MS / 2.0;
        let at_peak = cycle.phases(peak);
        assert!(at_peak.atrium > 0.99);
        assert!(at_peak.ventricle < 0.3);
        // 心室の収縮の間、心房は収縮していない
        assert_eq!(cycle.phases(cycle.end_systole_ms()).atrium, 0.0);
    }

    #[test]
    fn about_a_third_of_the_annular_descent_returns_with_atrial_contraction() {
        for rate in [55, 70, 85] {
            let cycle = Beat::new(rate);
            let pre_a = cycle.phases(cycle.length_ms - ATRIAL_LEAD_MS - 1.0);
            assert!(
                (0.28..=0.40).contains(&pre_a.ventricle),
                "心拍 {rate}: pre-A の心室 {}",
                pre_a.ventricle
            );
        }
        // 拡張中期はほぼ止まる(緩徐充満の 100 ms で 0.02 未満しか動かない)
        let cycle = Beat::new(60);
        let (relax_end, rapid, atrial_start) = cycle.diastole_marks();
        let a = cycle.phases(relax_end + rapid + 5.0).ventricle;
        let b = cycle
            .phases((relax_end + rapid + 105.0).min(atrial_start))
            .ventricle;
        assert!((a - b).abs() < 0.02);
    }

    #[test]
    fn the_atria_are_smallest_at_the_r_wave_and_largest_at_end_systole() {
        let cycle = Beat::new(70);
        assert_eq!(cycle.phases(0.0).atrial_size, 0.0);
        assert!((cycle.phases(cycle.end_systole_ms()).atrial_size - 1.0).abs() < 1e-9);
        let pre_a = cycle
            .phases(cycle.length_ms - ATRIAL_LEAD_MS - 1.0)
            .atrial_size;
        assert!((pre_a - PRE_A_ATRIAL_SIZE).abs() < 1e-9);
        // 心房の収縮の間は、小さくなる一方(縮んで戻る跳ね返りが無い)
        let mut previous = pre_a;
        let mut t = cycle.length_ms - ATRIAL_LEAD_MS;
        while t < cycle.length_ms {
            let now = cycle.phases(t).atrial_size;
            assert!(now <= previous + 1e-12);
            previous = now;
            t += 1.0;
        }
    }

    #[test]
    fn faster_heart_rate_shortens_ejection_but_less_than_the_cycle() {
        let slow = Beat::new(60);
        let fast = Beat::new(100);
        assert!(fast.ejection_ms < slow.ejection_ms);
        assert!(fast.ejection_ms / fast.length_ms > slow.ejection_ms / slow.length_ms);
    }

    #[test]
    fn the_cycle_repeats() {
        let cycle = Beat::new(72);
        for t in [10.0, 200.0, 500.0, 800.0] {
            let a = cycle.phases(t);
            let b = cycle.phases(t + 3.0 * cycle.length_ms);
            assert!((a.ventricle - b.ventricle).abs() < 1e-9);
            assert!((a.atrium - b.atrium).abs() < 1e-9);
            assert!((a.atrial_size - b.atrial_size).abs() < 1e-9);
        }
    }
}
