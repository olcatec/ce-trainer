//! 心周期: 拍ごとの長さ(RR のゆらぎ)と呼吸。拍の中の形は `cycle.rs` の `Beat`。状態を持たない(同じ時刻はいつも同じ値)。
//!
//! 値は文献からの目安(docs/research/cath-respiration.md)。監修の前。
//! - RR のゆらぎ: 拍ごとに ±`rr_jitter_ms` の一様な乱数(種から決める)。60〜70 歳の SDNN 22〜25 ms(Choi 2020)の目安で、既定は 15
//! - 呼吸性の洞不整脈: 安静の呼吸では、吸気で RR が短くなる(山と谷で 30 ms)。息止めでは無い
//! - 拍の始まりは、時刻 0 から 2 分ぶんを前もって並べる。その先は 2 分で繰り返す

use serde::Deserialize;
use sim_common::rng::Rng;

use super::breath::Breathing;
use super::cycle::{Beat, Phases};
use crate::case::Breath;

/// 呼吸性の洞不整脈の、山と谷の差(ms)
const RSA_PEAK_TO_TROUGH_MS: f64 = 30.0;
/// 吸気の深さ(sin⁴)の平均。呼吸性の変化で平均の RR が変わらないように引く
const MEAN_INSPIRATION: f64 = 0.375;
/// 拍の始まりを前もって並べる長さ(ms)
const HORIZON_MS: f64 = 120_000.0;

/// 心拍・RR のゆらぎ・呼吸(症例の patient にあたる)
#[derive(Clone, Debug, Deserialize)]
#[serde(default, deny_unknown_fields)]
pub struct Rhythm {
    pub heart_rate_bpm: u32,
    /// 拍ごとの RR のゆらぎの幅(ms。±この値)
    pub rr_jitter_ms: u32,
    /// 呼吸の仕方。省くと呼吸の動きなし(拍動だけ)
    pub breath: Option<Breath>,
    /// RR のゆらぎと呼吸の位相の種
    pub seed: u64,
}

impl Default for Rhythm {
    fn default() -> Self {
        Rhythm {
            heart_rate_bpm: 70,
            rr_jitter_ms: 0,
            breath: None,
            seed: 0,
        }
    }
}

/// 心周期(拍ごとの長さと呼吸)
#[derive(Clone, Debug)]
pub struct Cycle {
    /// 平均の 1 拍の長さ(ms)
    pub length_ms: f64,
    /// 平均の拍の駆出時間(ms)
    pub ejection_ms: f64,
    mean: Beat,
    breathing: Breathing,
    /// 拍の始まりの時刻(ms。0 から)。空なら、どの拍も平均の長さ
    starts: Vec<f64>,
}

impl Cycle {
    /// RR のゆらぎ・呼吸の動きなし(拍動だけ)
    pub fn new(heart_rate_bpm: u32) -> Self {
        Cycle::with_rhythm(&Rhythm {
            heart_rate_bpm,
            ..Rhythm::default()
        })
    }

    pub fn with_rhythm(rhythm: &Rhythm) -> Self {
        let mean = Beat::new(rhythm.heart_rate_bpm);
        let mut rng = Rng::new(rhythm.seed ^ 0x5249_5448_4d00_0001);
        let breathing = Breathing {
            mode: rhythm.breath,
            phase: f64::from(rng.below(1000)) / 1000.0,
        };
        let jitter = f64::from(rhythm.rr_jitter_ms);
        let quiet = rhythm.breath == Some(Breath::Quiet);
        let mut starts = Vec::new();
        if jitter > 0.0 || quiet {
            let base = mean.length_ms;
            let mut start = 0.0;
            starts.push(start);
            while start < HORIZON_MS {
                let random = jitter * (f64::from(rng.below(2001)) / 1000.0 - 1.0);
                let sinus = if quiet {
                    let middle = start + base / 2.0;
                    RSA_PEAK_TO_TROUGH_MS * (MEAN_INSPIRATION - breathing.inspiration(middle))
                } else {
                    0.0
                };
                start += (base + random + sinus).clamp(base * 0.75, base * 1.25);
                starts.push(start);
            }
        }
        Cycle {
            length_ms: mean.length_ms,
            ejection_ms: mean.ejection_ms,
            mean,
            breathing,
            starts,
        }
    }

    /// 平均の拍の収縮末期の時刻(R 波から)
    pub fn end_systole_ms(&self) -> f64 {
        self.mean.end_systole_ms()
    }

    /// 時刻 `t_ms` を含む拍: (その拍の R 波の時刻, 拍の形)
    pub fn beat_at(&self, t_ms: f64) -> (f64, Beat) {
        let last = self.starts.last().copied().unwrap_or(0.0);
        if self.starts.len() < 2 || t_ms < 0.0 {
            let start = (t_ms / self.length_ms).floor() * self.length_ms;
            return (start, self.mean);
        }
        let wrapped = t_ms.rem_euclid(last);
        let index = self.starts.partition_point(|&s| s <= wrapped).max(1) - 1;
        let start = self.starts[index];
        let length = self.starts[index + 1] - start;
        (t_ms - (wrapped - start), Beat::with_length(length))
    }

    /// 時刻 `t_ms`(動画の始まりから。最初の R 波を 0 とする)の時相(呼吸を含む)
    pub fn phases(&self, t_ms: f64) -> Phases {
        let (start, beat) = self.beat_at(t_ms);
        Phases {
            breath_mm: self.breathing.diaphragm_mm(t_ms),
            ..beat.phases(t_ms - start)
        }
    }

    /// 収縮期なら 1、拡張期なら 0(冠動脈の流れに使う)
    pub fn systole_weight(&self, t_ms: f64) -> f64 {
        let (start, beat) = self.beat_at(t_ms);
        beat.systole_weight(t_ms - start)
    }

    /// 駆出の間なら 1(洞の洗い流しに使う)
    pub fn ejection_weight(&self, t_ms: f64) -> f64 {
        let (start, beat) = self.beat_at(t_ms);
        beat.ejection_weight(t_ms - start)
    }

    /// 駆出の進み: (いまの拍の駆出の進んだ割合 0〜1, 駆出が終わってからの時間 ms)。カスプの雲の動きに使う
    pub fn ejection_progress(&self, t_ms: f64) -> (f64, f64) {
        let (start, beat) = self.beat_at(t_ms);
        beat.ejection_progress(t_ms - start)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn rhythm(rr_jitter_ms: u32, breath: Breath) -> Rhythm {
        Rhythm {
            heart_rate_bpm: 70,
            rr_jitter_ms,
            breath: Some(breath),
            seed: 7,
        }
    }

    fn lengths(cycle: &Cycle) -> Vec<f64> {
        cycle.starts.windows(2).map(|w| w[1] - w[0]).collect()
    }

    #[test]
    fn without_jitter_and_breathing_every_beat_has_the_same_length() {
        let cycle = Cycle::new(70);
        let (start, beat) = cycle.beat_at(2000.0);
        assert!((beat.length_ms - 60_000.0 / 70.0).abs() < 1e-9);
        assert!((start - 2.0 * beat.length_ms).abs() < 1e-9);
    }

    #[test]
    fn jitter_varies_beats_within_the_range_and_keeps_the_mean() {
        let cycle = Cycle::with_rhythm(&rhythm(15, Breath::Hold));
        let all = lengths(&cycle);
        let base = 60_000.0 / 70.0;
        assert!(all.iter().all(|l| (l - base).abs() <= 15.0 + 1e-9));
        let mean = all.iter().sum::<f64>() / all.len() as f64;
        assert!((mean - base).abs() < 2.0, "平均 {mean}");
        assert!(all.iter().any(|l| (l - base).abs() > 5.0));
        // 同じ種なら同じ
        let again = Cycle::with_rhythm(&rhythm(15, Breath::Hold));
        assert_eq!(lengths(&again), all);
    }

    #[test]
    fn beats_are_shorter_during_inspiration_when_breathing() {
        let cycle = Cycle::with_rhythm(&rhythm(0, Breath::Quiet));
        let mut deep = Vec::new();
        let mut shallow = Vec::new();
        for w in cycle.starts.windows(2) {
            let depth = cycle.breathing.inspiration((w[0] + w[1]) / 2.0);
            if depth > 0.8 {
                deep.push(w[1] - w[0]);
            } else if depth < 0.05 {
                shallow.push(w[1] - w[0]);
            }
        }
        let average = |v: &[f64]| v.iter().sum::<f64>() / v.len() as f64;
        let difference = average(&shallow) - average(&deep);
        assert!(
            (15.0..=35.0).contains(&difference),
            "呼気 − 吸気 {difference}"
        );
    }

    #[test]
    fn phases_are_continuous_across_beats_of_different_length() {
        let cycle = Cycle::with_rhythm(&rhythm(40, Breath::Quiet));
        let mut previous = cycle.phases(0.0);
        let mut t = 1.0;
        while t < 20_000.0 {
            let now = cycle.phases(t);
            assert!((now.ventricle - previous.ventricle).abs() < 0.03, "{t} ms");
            assert!(
                (now.atrial_size - previous.atrial_size).abs() < 0.03,
                "{t} ms"
            );
            assert!((now.breath_mm - previous.breath_mm).abs() < 0.1, "{t} ms");
            previous = now;
            t += 1.0;
        }
    }
}
