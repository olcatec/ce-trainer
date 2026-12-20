//! 心房の調律(洞調律・洞停止・心房細動)と、房室結節の伝導(1〜3 度の房室ブロック)。

use crate::hash::Fnv;
use crate::rng::Rng;
use crate::scenario::{AtrialRhythm, AvBlock, HeartConfig};

/// 心房の興奮のもと
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum AOrigin {
    Sinus,
    /// 心房細動の f 波
    Fibrillation,
    /// 心室からの逆行性の興奮
    Retrograde,
}

/// 洞結節と心房細動。次に心房へ届く興奮の刻みを持つ
#[derive(Clone, Debug)]
pub struct Atria {
    sa_due: u64,
    /// 洞停止で洞結節が止まっている間の終わり。これより前は、心房が刺激で興奮しても洞結節は打ち出さない
    arrest_until: u64,
    sinus_beats: u32,
    af_next: u64,
    rng: Rng,
}

impl Atria {
    pub fn new(cfg: &HeartConfig, seed: u64) -> Self {
        Atria {
            sa_due: u64::from(cfg.sinus_cycle_ms) / 2,
            arrest_until: 0,
            sinus_beats: 0,
            af_next: u64::from(cfg.af_cycle_ms[0]),
            // 捕捉の確率に使う乱数と別の並びにする
            rng: Rng::new(seed ^ 0x9e37_79b9_7f4a_7c15),
        }
    }

    /// 活動(0〜2)に応じた洞結節の周期
    pub fn sinus_cycle(cfg: &HeartConfig, activity: u32) -> u64 {
        let base = u64::from(cfg.sinus_cycle_ms);
        match cfg.sinus_cycle_active_ms {
            Some(active) => {
                base - (base.saturating_sub(u64::from(active))) * u64::from(activity.min(2)) / 2
            }
            None => base,
        }
    }

    /// この刻みに心房へ届く興奮があれば、そのもと
    pub fn due(&mut self, t: u64, cfg: &HeartConfig, activity: u32) -> Option<AOrigin> {
        match cfg.atrial_rhythm {
            AtrialRhythm::Af => {
                if t < self.af_next {
                    return None;
                }
                let [low, high] = cfg.af_cycle_ms;
                self.af_next = t + u64::from(low + self.rng.below(high - low + 1));
                Some(AOrigin::Fibrillation)
            }
            AtrialRhythm::Arrest => None,
            AtrialRhythm::Sinus => {
                if t < self.sa_due {
                    return None;
                }
                self.sinus_beats += 1;
                let pause = cfg
                    .sinus_pause_every
                    .is_some_and(|every| every > 0 && self.sinus_beats.is_multiple_of(every));
                let extra = if pause {
                    u64::from(cfg.sinus_pause_ms)
                } else {
                    0
                };
                self.sa_due = t + Self::sinus_cycle(cfg, activity) + extra;
                if pause {
                    self.arrest_until = self.sa_due;
                }
                Some(AOrigin::Sinus)
            }
        }
    }

    /// 心房が刺激や逆行性の興奮で先に興奮したら、洞結節をそこからやり直す。
    /// 洞停止で止まっている間は、止まりの終わりより前には打ち出さない(刺激で止まりを打ち切らない)
    pub fn reset_sinus(&mut self, t: u64, cfg: &HeartConfig, activity: u32) {
        self.sa_due = (t + Self::sinus_cycle(cfg, activity)).max(self.arrest_until);
    }

    /// 洞停止で止まっている間を打ち切る(洞停止の設定を変えたとき)。
    /// 止まっている途中なら、次の洞の興奮を今から 1 周期の後に早める
    pub fn end_arrest(&mut self, t: u64, cfg: &HeartConfig, activity: u32) {
        if self.arrest_until > t {
            self.sa_due = self.sa_due.min(t + Self::sinus_cycle(cfg, activity));
        }
        self.arrest_until = 0;
    }

    /// 0 以上 `bound` 未満のゆらぎ
    pub fn jitter(&mut self, bound: u32) -> u32 {
        if bound == 0 { 0 } else { self.rng.below(bound) }
    }

    pub fn hash_into(&self, h: &mut Fnv) {
        h.write_u64(self.sa_due);
        // 洞停止の無い心臓では 0 のまま。洞停止の無い症例の基準の値を変えないよう、0 のときは書かない
        if self.arrest_until > 0 {
            h.write_u64(self.arrest_until);
        }
        h.write_u64(u64::from(self.sinus_beats));
        h.write_u64(self.af_next);
        self.rng.hash_into(h);
    }
}

/// 房室結節。心房の興奮を心室へ伝えるかと、伝わるまでの時間を決める
#[derive(Clone, Debug, Default)]
pub struct AvNode {
    /// これより前は不応期で伝えない(心房細動のとき)
    ready: u64,
    /// 2 度房室ブロックで、前に伝わらなかった後に来た心房の興奮の数
    count: u32,
    /// Wenckebach で延びた伝導時間
    extra: u32,
}

impl AvNode {
    /// 心房の興奮を心室へ伝えるなら、伝わるまでの時間。`jitter` は心房細動のときの不応期のゆらぎ
    pub fn conduct(&mut self, t: u64, cfg: &HeartConfig, jitter: u32) -> Option<u64> {
        let base = u64::from(cfg.av_conduction_ms.unwrap_or(0));
        if t < self.ready {
            return None;
        }
        let delay = match cfg.av_block {
            AvBlock::Complete => return None,
            AvBlock::None => base,
            AvBlock::Wenckebach | AvBlock::Mobitz2 => {
                self.count += 1;
                if self.count >= cfg.block_every.unwrap_or(2) {
                    self.count = 0;
                    self.extra = 0;
                    return None;
                }
                let delay = base + u64::from(self.extra);
                if cfg.av_block == AvBlock::Wenckebach {
                    self.extra += cfg.wenckebach_increment_ms;
                }
                delay
            }
        };
        if cfg.av_node_erp_ms > 0 {
            self.ready = t + u64::from(cfg.av_node_erp_ms + jitter);
        }
        Some(t + delay)
    }

    /// 心室期外収縮が逆行性に入り込んだ後、`until` まで心房の興奮を伝えない(潜伏伝導。エンジン 0.11.0)
    pub fn conceal(&mut self, until: u64) {
        self.ready = self.ready.max(until);
    }

    /// 房室ブロックの型や伝導時間を変えたとき、抜ける拍の数えと Wenckebach の延びを初めに戻す
    pub fn restart_block(&mut self) {
        self.count = 0;
        self.extra = 0;
    }

    pub fn hash_into(&self, h: &mut Fnv) {
        h.write_u64(self.ready);
        h.write_u64(u64::from(self.count));
        h.write_u64(u64::from(self.extra));
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// 洞の周期 800 ms・2 拍ごとに 3000 ms 止まる
    fn arrest_config() -> HeartConfig {
        serde_json::from_str(
            r#"{"sinus_cycle_ms":800,"a_erp_ms":200,"av_block":"none","av_conduction_ms":160,
                "v_erp_ms":250,"overdrive_suppression_ms":1000,"fusion_window_ms":40,
                "pseudofusion_window_ms":40,"sinus_pause_every":2,"sinus_pause_ms":3000}"#,
        )
        .expect("心臓の設定")
    }

    fn sinus_beats(atria: &mut Atria, cfg: &HeartConfig, from: u64, until: u64) -> Vec<u64> {
        (from..until)
            .filter(|&t| atria.due(t, cfg, 0).is_some())
            .collect()
    }

    #[test]
    fn atrial_pacing_does_not_cut_sinus_arrest_short() {
        let cfg = arrest_config();
        let mut atria = Atria::new(&cfg, 1);
        // 400 と 1200 で打ち、2 拍目の後は 800 + 3000 ms 止まる(次は 5000)
        assert_eq!(sinus_beats(&mut atria, &cfg, 0, 2200), vec![400, 1200]);
        // 止まっている間に心房を刺激しても、止まりの終わりまでは打ち出さない
        atria.reset_sinus(2200, &cfg, 0);
        assert_eq!(sinus_beats(&mut atria, &cfg, 2200, 4500), Vec::<u64>::new());
        // 止まりの終わりの近くの刺激からは、ふだんどおり周期をやり直す
        atria.reset_sinus(4500, &cfg, 0);
        assert_eq!(sinus_beats(&mut atria, &cfg, 4500, 5400), vec![5300]);
    }

    #[test]
    fn persistent_arrest_never_fires_the_sinus_node() {
        let mut cfg = arrest_config();
        cfg.atrial_rhythm = AtrialRhythm::Arrest;
        let mut atria = Atria::new(&cfg, 1);
        atria.reset_sinus(1000, &cfg, 0);
        assert_eq!(sinus_beats(&mut atria, &cfg, 0, 20_000), Vec::<u64>::new());
    }

    #[test]
    fn ending_the_arrest_restarts_the_sinus_node() {
        let cfg = arrest_config();
        let mut atria = Atria::new(&cfg, 1);
        assert_eq!(sinus_beats(&mut atria, &cfg, 0, 2200), vec![400, 1200]);
        // 止まっている途中で洞停止の設定を変えたら、今から 1 周期の後に打ち出す(5000 まで待たない)
        atria.end_arrest(2200, &cfg, 0);
        assert_eq!(sinus_beats(&mut atria, &cfg, 2200, 3100), vec![3000]);
    }

    #[test]
    fn reset_outside_arrest_restarts_the_cycle() {
        let cfg = arrest_config();
        let mut atria = Atria::new(&cfg, 1);
        assert_eq!(sinus_beats(&mut atria, &cfg, 0, 900), vec![400]);
        atria.reset_sinus(900, &cfg, 0);
        assert_eq!(sinus_beats(&mut atria, &cfg, 900, 1800), vec![1700]);
    }
}
