//! 患者の吸気努力の波形と、努力の予定(docs/models/ventilator.md「患者の吸気努力」)。
//!
//! ```text
//! 収縮(0 ≤ t < Ti):  Pmus(t) = Pk · (1 − e^(−t/τc)) / (1 − e^(−Ti/τc))
//! 弛緩(t ≥ Ti):      Pmus(t) = Pk · e^(−(t − Ti)/τr)
//! ```
//!
//! 努力の予定は、整数の刻みで持つ(始まりの刻み・`Ti` の終わりの刻み・次の始まりの刻み)。
//! 収縮か弛緩かは、整数の刻みで決める。波形の値(浮動小数)は、力学に渡すだけで、判定には使わない。
//!
//! 吸気の終了が遅いときの呼気の努力: 機械の吸気が、神経の吸気の終わり(`Ti`)から 0.3 秒を越えて続くと、
//! `Pmus` に `−Pexp · (1 − e^(−t'/0.1 秒))` を足す。機械の吸気が終わったら、時定数 0.1 秒で 0 に戻す。

/// 機械の吸気が、神経の吸気の終わりからこの時間(ms)を越えて続くと、呼気の努力を足す
pub const PEXP_DELAY_MS: u64 = 300;
/// 呼気の努力の立ち上がりと戻りの時定数(秒)
pub const PEXP_TAU_S: f64 = 0.1;
/// 弛緩の指数が、この数の時定数ぶん過ぎたら 0 とみなす(e^−20 ≈ 2 × 10⁻⁹)
const RELAX_CUT_TAUS: u64 = 20;

/// 症例が決める、吸気努力の係数
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct EffortParams {
    /// 駆動が 1 のときの回数 `f0`(/分)
    pub f0_bpm: u32,
    /// 神経の吸気時間 `Ti`(ms)
    pub ti_ms: u32,
    /// 駆動が 1 のときの強さ `Pmus1`(cmH2O)
    pub pmus1_cmh2o: f64,
    /// 筋力の上限 `Pcap`(cmH2O)
    pub pcap_cmh2o: f64,
    /// 立ち上がりの時定数 `τc`(秒)
    pub tau_c_s: f64,
    /// 弛緩の時定数 `τr`(秒)
    pub tau_r_s: f64,
    /// 吸気の終了が遅いときの呼気の努力 `Pexp`(cmH2O)
    pub pexp_cmh2o: f64,
    /// 呼吸ごとの周期と強さのゆらぎの幅(千分率。50 = ± 5 %)。`gauss` があれば使わない
    pub variability_permil: u32,
    /// 真ん中に集まる形のゆらぎ。症例に `variability` を書いたときだけ
    pub gauss: Option<GaussJitter>,
    /// `1 / (1 − e^(−Ti/τc))`(収縮の終わりにちょうど `Pk` になるようにする係数)
    rise_norm: f64,
    /// 弛緩を 0 とみなす、努力の始まりからの時間(ms)
    silent_after_ms: u64,
}

impl EffortParams {
    #[allow(clippy::too_many_arguments)]
    pub fn new(
        f0_bpm: u32,
        ti_ms: u32,
        pmus1_cmh2o: f64,
        pcap_cmh2o: f64,
        tau_c_ms: u32,
        tau_r_ms: u32,
        pexp_cmh2o: f64,
        variability_permil: u32,
    ) -> Self {
        let tau_c_s = f64::from(tau_c_ms) / 1000.0;
        let ti_s = f64::from(ti_ms) / 1000.0;
        EffortParams {
            f0_bpm,
            ti_ms,
            pmus1_cmh2o,
            pcap_cmh2o,
            tau_c_s,
            tau_r_s: f64::from(tau_r_ms) / 1000.0,
            pexp_cmh2o,
            variability_permil,
            gauss: None,
            rise_norm: 1.0 / (1.0 - libm::exp(-ti_s / tau_c_s)),
            silent_after_ms: u64::from(ti_ms) + RELAX_CUT_TAUS * u64::from(tau_r_ms),
        }
    }

    /// 努力が重ならない最短の周期(ms): `Ti + 4 × τr`(症例の検査と同じ)
    pub fn min_cycle_ms(&self) -> u64 {
        u64::from(self.ti_ms) + (4.0 * self.tau_r_s * 1000.0).round() as u64
    }

    /// 真ん中に集まる形のゆらぎにする
    pub fn with_gauss(mut self, gauss: Option<GaussJitter>) -> Self {
        self.gauss = gauss;
        self
    }

    /// 努力の始まりから `since_ms` 後の `Pmus`(cmH2O)。その努力の `Ti`(ゆらぎ込み)で描く。
    /// 症例の `Ti` と同じなら `pmus_cmh2o` と同じ計算
    pub fn pmus_with_ti_cmh2o(&self, pk_cmh2o: f64, since_ms: u64, ti_ms: u64) -> f64 {
        if ti_ms == u64::from(self.ti_ms) {
            return self.pmus_cmh2o(pk_cmh2o, since_ms);
        }
        let tau_r_ms = (self.tau_r_s * 1000.0).round() as u64;
        if since_ms >= ti_ms + RELAX_CUT_TAUS * tau_r_ms {
            return 0.0;
        }
        if since_ms < ti_ms {
            let ti_s = ti_ms as f64 / 1000.0;
            let rise_norm = 1.0 / (1.0 - libm::exp(-ti_s / self.tau_c_s));
            let t_s = since_ms as f64 / 1000.0;
            pk_cmh2o * (1.0 - libm::exp(-t_s / self.tau_c_s)) * rise_norm
        } else {
            let t_s = (since_ms - ti_ms) as f64 / 1000.0;
            pk_cmh2o * libm::exp(-t_s / self.tau_r_s)
        }
    }

    /// 努力の始まりから `since_ms` 後の `Pmus`(cmH2O。吸気で正)。`pk_cmh2o` はその呼吸の強さ
    pub fn pmus_cmh2o(&self, pk_cmh2o: f64, since_ms: u64) -> f64 {
        if since_ms >= self.silent_after_ms {
            return 0.0;
        }
        let ti_ms = u64::from(self.ti_ms);
        if since_ms < ti_ms {
            let t_s = since_ms as f64 / 1000.0;
            pk_cmh2o * (1.0 - libm::exp(-t_s / self.tau_c_s)) * self.rise_norm
        } else {
            let t_s = (since_ms - ti_ms) as f64 / 1000.0;
            pk_cmh2o * libm::exp(-t_s / self.tau_r_s)
        }
    }
}

/// 真ん中に集まる形のゆらぎ(変動係数の千分率)
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct GaussJitter {
    pub strength_cv: u32,
    pub period_cv: u32,
    pub ti_cv: u32,
}

/// いま(か最後)の努力
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Effort {
    /// 始まりの刻み
    pub start_tick: u64,
    /// 神経の吸気の終わり(`Ti` の終わり)の刻み
    pub ti_end_tick: u64,
}

/// 努力の予定(整数の刻みだけ)
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct Schedule {
    /// いま(か最後)の努力。まだ 1 度も無ければ無い
    pub current: Option<Effort>,
    /// 次の努力の始まりの刻み(前の努力の始まりに決める)。最初の努力は刻み 0
    pub next_start_tick: u64,
    /// 駆動が 0.05 以下で、努力を止めている
    pub silent: bool,
}

impl Schedule {
    /// この刻みに、次の努力を始めるか。`d_e4` は駆動(0.0001 の刻み)、`min_period_ms` は最短の周期。
    /// 駆動が 0.05 以下の間は始めない。0.05 を越えた刻みに、前の努力から最短の周期が過ぎていれば(過ぎたら)始める
    pub fn due(&mut self, tick: u64, d_e4: i64, min_period_ms: u64) -> bool {
        if d_e4 <= super::drive::D_SILENT_E4 {
            self.silent = true;
            return false;
        }
        let due_tick = if self.silent {
            self.current
                .map_or(0, |effort| effort.start_tick + min_period_ms)
        } else {
            self.next_start_tick
        };
        tick >= due_tick
    }

    /// 努力を始める。`period_ms` は、次の努力までの周期(ゆらぎ込み)
    pub fn start(&mut self, tick: u64, ti_ms: u32, period_ms: u64) -> Effort {
        let effort = Effort {
            start_tick: tick,
            ti_end_tick: tick + u64::from(ti_ms),
        };
        self.current = Some(effort);
        self.next_start_tick = tick + period_ms;
        self.silent = false;
        effort
    }
}

/// 呼気の努力の項(cmH2O。正の大きさ)を 1 刻み(1 ms)進める。
/// `active` は「機械の吸気が、神経の吸気の終わりから 0.3 秒を越えて続いている」か。
/// 目標(続いていれば `Pexp`、そうでなければ 0)へ、時定数 0.1 秒で寄せる(0 から始めれば `Pexp · (1 − e^(−t'/0.1))`)
pub fn step_pexp_term(term_cmh2o: f64, active: bool, pexp_cmh2o: f64, factor: f64) -> f64 {
    let target_cmh2o = if active { pexp_cmh2o } else { 0.0 };
    term_cmh2o + (target_cmh2o - term_cmh2o) * factor
}

/// 1 刻み(1 ms)の間に、呼気の努力の項が目標へ近づく割合(1 次遅れの厳密な解)
pub fn pexp_factor() -> f64 {
    1.0 - libm::exp(-0.001 / PEXP_TAU_S)
}

#[cfg(test)]
mod tests {
    use super::*;

    /// f0 16・Ti 1.0 秒・τc 0.2 秒・τr 0.08 秒
    fn params() -> EffortParams {
        EffortParams::new(16, 1000, 10.0, 25.0, 200, 80, 3.0, 50)
    }

    /// 式の値: 収縮は `Pk·(1 − e^(−t/τc))/(1 − e^(−Ti/τc))`、弛緩は `Pk·e^(−(t − Ti)/τr)`
    #[test]
    fn waveform_matches_the_equations() {
        let p = params();
        let pk = 10.0;
        let norm = 1.0 - (-5.0_f64).exp();
        assert_eq!(p.pmus_cmh2o(pk, 0), 0.0);
        for ms in [1_u64, 50, 100, 200, 500, 999] {
            let expected = pk * (1.0 - (-(ms as f64) / 200.0).exp()) / norm;
            assert!((p.pmus_cmh2o(pk, ms) - expected).abs() < 1e-12, "{ms}");
        }
        // 収縮の終わりに、ちょうど Pk
        assert!((p.pmus_cmh2o(pk, 1000) - pk).abs() < 1e-12);
        for ms in [1001_u64, 1080, 1160, 1500] {
            let expected = pk * (-((ms - 1000) as f64) / 80.0).exp();
            assert!((p.pmus_cmh2o(pk, ms) - expected).abs() < 1e-12, "{ms}");
        }
        // 1 時定数で 37 %
        assert!((p.pmus_cmh2o(pk, 1080) - 3.679).abs() < 1e-3);
        // 十分に過ぎたら 0(20 時定数。切り捨てる値は 2 × 10⁻⁸ cmH2O より小さい)
        assert!(p.pmus_cmh2o(pk, 2599) < 2.1e-8);
        assert_eq!(p.pmus_cmh2o(pk, 2600), 0.0);
        // 強さに比例する
        assert!((p.pmus_cmh2o(4.0, 300) - 0.4 * p.pmus_cmh2o(10.0, 300)).abs() < 1e-12);
    }

    /// P0.1(最初の 100 ms の圧): Pk 10・τc 0.2 秒・Ti 1.0 秒で 3.96 cmH2O。立ち上がりが速いほど大きい
    #[test]
    fn p01_of_the_waveform() {
        let p01 = params().pmus_cmh2o(10.0, 100);
        assert!((p01 - 3.961).abs() < 1e-3, "{p01}");
        let fast = EffortParams::new(16, 1000, 10.0, 25.0, 100, 80, 3.0, 50);
        let slow = EffortParams::new(16, 1000, 10.0, 25.0, 400, 80, 3.0, 50);
        assert!((fast.pmus_cmh2o(10.0, 100) - 6.321).abs() < 1e-3);
        assert!((slow.pmus_cmh2o(10.0, 100) - 2.409).abs() < 1e-3);
    }

    /// 予定: 最初の努力は刻み 0。次は、前の努力の始まり + 周期
    #[test]
    fn schedule_follows_the_period() {
        let mut schedule = Schedule::default();
        assert!(schedule.due(0, 10_000, 1875));
        let effort = schedule.start(0, 1000, 3750);
        assert_eq!((effort.start_tick, effort.ti_end_tick), (0, 1000));
        assert!(!schedule.due(3749, 10_000, 1875));
        assert!(schedule.due(3750, 10_000, 1875));
        schedule.start(3750, 1000, 3600);
        assert_eq!(schedule.next_start_tick, 7350);
    }

    /// 駆動が 0.05 以下の間は始めない。0.05 を越えた刻みに、前の努力から最短の周期が過ぎていれば始める
    #[test]
    fn silent_while_drive_is_low() {
        let mut schedule = Schedule::default();
        schedule.start(1000, 1000, 3750);
        // 予定の刻みを過ぎても、駆動が 0.05 以下なら始めない
        assert!(!schedule.due(4750, 500, 1875));
        assert!(!schedule.due(60_000, 0, 1875));
        assert!(schedule.silent);
        // 0.05 を越えたら、すぐ始める(前の努力から最短の周期が過ぎている)
        assert!(schedule.due(60_001, 501, 1875));
        schedule.start(60_001, 1000, 7000);
        assert!(!schedule.silent);
        // 止まってすぐ戻ったときは、前の努力から最短の周期が過ぎるまで待つ(予定の刻みより前でも始める)
        assert!(!schedule.due(60_500, 400, 1875));
        assert!(!schedule.due(61_875, 20_000, 1875));
        assert!(schedule.due(61_876, 20_000, 1875));
        // 努力が 1 度も無いまま止まっていたときは、越えた刻みに始める
        let mut never = Schedule::default();
        assert!(!never.due(0, 0, 1875));
        assert!(never.due(500, 10_000, 1875));
    }

    /// 呼気の努力の項: 続いている間は `Pexp·(1 − e^(−t'/0.1))`、終わったら時定数 0.1 秒で 0 に戻る
    #[test]
    fn expiratory_effort_term() {
        let factor = pexp_factor();
        let mut term = 0.0;
        for _ in 0..100 {
            term = step_pexp_term(term, true, 3.0, factor);
        }
        assert!(
            (term - 3.0 * (1.0 - (-1.0_f64).exp())).abs() < 1e-9,
            "{term}"
        );
        for _ in 0..900 {
            term = step_pexp_term(term, true, 3.0, factor);
        }
        assert!((term - 3.0).abs() < 1e-3);
        let top = term;
        for _ in 0..100 {
            term = step_pexp_term(term, false, 3.0, factor);
        }
        assert!((term - top * (-1.0_f64).exp()).abs() < 1e-9);
    }
}
