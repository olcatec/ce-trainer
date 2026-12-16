//! 気道の抵抗(区画と気管の間)。吸気と呼気で違う抵抗を持つ。
//!
//! ```text
//! 吸気(q ≥ 0):  Ptr − Palv = Rin · q
//! 呼気(q < 0):  |q| = min( (Palv − Ptr) / Rex ,  Qlim )
//! ```
//!
//! 抵抗は、気管チューブの分を含まない値。
//!
//! 呼気の流量の頭打ち(COPD・喘息の動的過膨張を出す):
//!
//! ```text
//! Qlim_i = q0_i + g_i · max(V_i, 0) + qs_i · e^(−t_e / 0.08 秒)        (q0_i = w_i · q0、g_i = g、qs_i = w_i · qs)
//! ```
//!
//! `t_e` は呼気が始まってからの時間。呼気の始まりは、肺に出入りする流量の測定値(整数)で決める(`ExpOnset`)。

use crate::hash::Fnv;

/// 呼気の始めの尖りの時定数(ms)
pub const SPIKE_TAU_MS: f64 = 80.0;
/// 呼気の始まり・吸気の印とみなす、肺に出入りする流量の大きさ(mL/min)
const ONSET_FLOW_MLPM: i32 = 1000;

/// 1 つの区画の、呼気の流量の頭打ちの係数
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct FlowLimit {
    /// 量が 0 のときの頭打ち `q0_i`(L/s)
    pub q0_lps: f64,
    /// 量に比例する分 `g_i`(1/s)
    pub g_per_s: f64,
    /// 呼気の始めの尖り `qs_i`(L/s)
    pub qs_lps: f64,
}

impl FlowLimit {
    /// `q0_total_lps`・`qs_total_lps` は 1 区画にまとめたときの値、`w` は区画の取り分(0〜1)
    pub fn new(q0_total_lps: f64, g_per_s: f64, qs_total_lps: f64, w: f64) -> Self {
        FlowLimit {
            q0_lps: w * q0_total_lps,
            g_per_s,
            qs_lps: w * qs_total_lps,
        }
    }

    /// その量での頭打ち(L/s)。`spike` は尖りの項の割合 `e^(−t_e / 0.08 秒)`(0〜1)
    pub fn qlim_lps(&self, volume_l: f64, spike: f64) -> f64 {
        self.q0_lps + self.g_per_s * volume_l.max(0.0) + self.qs_lps * spike
    }
}

/// 呼気の始まりの刻み(流量の頭打ちの尖りの `t_e`)。整数の測定値だけで決める。
/// 肺に出入りする流量の測定値が −1 L/min を下回った刻みが、呼気の始まり(その前に +1 L/min を上回っていた場合だけ)
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct ExpOnset {
    /// 前の呼気の始まりの後に、吸気(+1 L/min を上回る流量)があった
    armed: bool,
    /// いまの呼気が始まった刻み。まだ 1 度も無ければ無い
    since_tick: Option<u64>,
}

impl ExpOnset {
    /// 刻み `tick` の測定値(肺に出入りする流量。mL/min)を見る
    pub fn observe(&mut self, tick: u64, q_lung_mlpm: i32) {
        if q_lung_mlpm > ONSET_FLOW_MLPM {
            self.armed = true;
        } else if self.armed && q_lung_mlpm < -ONSET_FLOW_MLPM {
            self.armed = false;
            self.since_tick = Some(tick);
        }
    }

    /// 刻み `tick` の尖りの項の割合 `e^(−t_e / 0.08 秒)`。呼気がまだ 1 度も始まっていなければ 0
    pub fn spike(&self, tick: u64) -> f64 {
        match self.since_tick {
            Some(since_tick) => {
                let t_e_ms = tick.saturating_sub(since_tick) as f64;
                libm::exp(-t_e_ms / SPIKE_TAU_MS)
            }
            None => 0.0,
        }
    }

    pub fn hash_into(&self, h: &mut Fnv) {
        h.write_bool(self.armed);
        h.write_opt(self.since_tick);
    }
}

/// 1 つの区画の気道
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Airway {
    /// 吸気の抵抗(cmH2O/(L/s))。全体の値を取り分で割ったもの
    pub rin_cpls: f64,
    /// 呼気の抵抗(cmH2O/(L/s))
    pub rex_cpls: f64,
}

impl Airway {
    /// `rin_total_cpls`・`rex_total_cpls` は 1 区画にまとめたときの値、`w` は区画の取り分(0〜1)
    pub fn new(rin_total_cpls: f64, rex_total_cpls: f64, w: f64) -> Self {
        Airway {
            rin_cpls: rin_total_cpls / w,
            rex_cpls: rex_total_cpls / w,
        }
    }

    /// 気管から区画への流量(L/s。吸気で正)。
    /// `qlim_lps` は呼気の流量の頭打ち(`None` は頭打ちなし。流量制限の無い症例)
    pub fn flow_lps(&self, ptr_cmh2o: f64, palv_cmh2o: f64, qlim_lps: Option<f64>) -> f64 {
        let dp_cmh2o = ptr_cmh2o - palv_cmh2o;
        if dp_cmh2o >= 0.0 {
            return dp_cmh2o / self.rin_cpls;
        }
        let out_lps = -dp_cmh2o / self.rex_cpls;
        match qlim_lps {
            Some(limit_lps) => -out_lps.min(limit_lps),
            None => -out_lps,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn inspiration_and_expiration_use_their_own_resistance() {
        let airway = Airway::new(4.0, 8.0, 1.0);
        assert_eq!(airway.flow_lps(12.0, 10.0, None), 0.5);
        assert_eq!(airway.flow_lps(10.0, 12.0, None), -0.25);
        assert_eq!(airway.flow_lps(10.0, 10.0, None), 0.0);
    }

    /// 頭打ちは呼気だけにかかる。かかっている間は、気管の圧を下げても流量が変わらない
    #[test]
    fn expiratory_flow_limit() {
        let airway = Airway::new(4.0, 8.0, 1.0);
        assert_eq!(airway.flow_lps(0.0, 12.0, Some(0.5)), -0.5);
        assert_eq!(airway.flow_lps(-5.0, 12.0, Some(0.5)), -0.5);
        assert_eq!(airway.flow_lps(11.0, 12.0, Some(0.5)), -0.125);
        assert_eq!(airway.flow_lps(20.0, 12.0, Some(0.5)), 2.0);
    }

    /// 頭打ちの式: 仕様書の確かめ(g 0.1 /s・q0 0.04 L/s。尖りの項なし)。
    /// 吸気終末 1.03 L から 3.6 秒吐くと 0.60 L 残る(`dV/dt = −(q0 + g·V)` を細かく刻んで積分)
    #[test]
    fn flow_limit_derivation() {
        let limit = FlowLimit::new(0.04, 0.1, 0.0, 1.0);
        assert!((limit.qlim_lps(1.03, 0.0) - 0.143).abs() < 1e-12);
        // 量が負でも、頭打ちは q0 を下回らない
        assert_eq!(limit.qlim_lps(-0.5, 0.0), 0.04);
        let mut volume_l = 1.03;
        for _ in 0..36_000 {
            volume_l -= limit.qlim_lps(volume_l, 0.0) * 1e-4;
        }
        assert!((volume_l - 0.60).abs() < 0.005, "{volume_l}");
        // 尖りの項で出る量は qs × 0.08 秒(0.4 L/s で 32 mL)
        let spiky = FlowLimit::new(0.04, 0.1, 0.4, 1.0);
        let mut extra_l = 0.0;
        for ms in 0..2000 {
            let spike = libm::exp(-f64::from(ms) / SPIKE_TAU_MS);
            extra_l += (spiky.qlim_lps(0.5, spike) - limit.qlim_lps(0.5, 0.0)) * 1e-3;
        }
        assert!((extra_l - 0.032).abs() < 0.001, "{extra_l}");
    }

    /// 区画に分ける決まり: `q0_i = w_i · q0`・`g_i = g`・`qs_i = w_i · qs`。量が取り分で分かれていれば、合計は 1 区画と同じ
    #[test]
    fn flow_limit_split() {
        let whole = FlowLimit::new(0.04, 0.1, 0.4, 1.0);
        let right = FlowLimit::new(0.04, 0.1, 0.4, 0.55);
        let left = FlowLimit::new(0.04, 0.1, 0.4, 0.45);
        for (volume_l, spike) in [(0.0, 0.0), (0.8, 1.0), (1.2, 0.3)] {
            let sum =
                right.qlim_lps(0.55 * volume_l, spike) + left.qlim_lps(0.45 * volume_l, spike);
            assert!((sum - whole.qlim_lps(volume_l, spike)).abs() < 1e-12);
        }
    }

    /// 呼気の始まり: 吸気(+1 L/min を上回る)の後で、−1 L/min を下回った刻み。吸気をはさまなければ、数え直さない
    #[test]
    fn expiration_onset_is_decided_by_integer_flow() {
        let mut onset = ExpOnset::default();
        assert_eq!(onset.spike(100), 0.0);
        // 吸気が無いまま吐いても、呼気の始まりにしない
        onset.observe(10, -5000);
        assert_eq!(onset.spike(11), 0.0);
        onset.observe(20, 1000);
        onset.observe(21, -5000);
        assert_eq!(onset.spike(22), 0.0);
        onset.observe(30, 1001);
        onset.observe(40, -1000);
        assert_eq!(onset.spike(41), 0.0);
        onset.observe(41, -1001);
        assert_eq!(onset.spike(41), 1.0);
        assert!((onset.spike(121) - libm::exp(-1.0)).abs() < 1e-12);
        // 呼気の途中で流量が 0 に近づいて、また増えても、数え直さない
        onset.observe(500, -200);
        onset.observe(600, -3000);
        assert!((onset.spike(601) - libm::exp(-560.0 / 80.0)).abs() < 1e-12);
        // 次の吸気の後の呼気で、数え直す
        onset.observe(5000, 30_000);
        onset.observe(6000, -20_000);
        assert_eq!(onset.spike(6000), 1.0);
    }

    /// 区画に分けても、合わせた流量は 1 区画と同じ
    #[test]
    fn split_adds_up_to_whole() {
        let whole = Airway::new(4.0, 8.0, 1.0);
        let right = Airway::new(4.0, 8.0, 0.55);
        let left = Airway::new(4.0, 8.0, 0.45);
        for (ptr, palv) in [(12.0, 10.0), (3.0, 9.0)] {
            let sum = right.flow_lps(ptr, palv, None) + left.flow_lps(ptr, palv, None);
            assert!((sum - whole.flow_lps(ptr, palv, None)).abs() < 1e-12);
        }
    }
}
