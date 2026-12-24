//! 患者の吸気努力(docs/models/ventilator.md「患者の吸気努力」)。
//!
//! 1 刻みに 1 回、力学の前に呼ばれる(`Patient::advance`)。順番は
//! 駆動 `D` → 努力を始めるか(整数の刻みと、整数に丸めた `D` で決める)→ 呼気の努力の項 → `Pmus`。
//!
//! - 連続量(`D`・その呼吸の強さ `Pk`・呼気の努力の項・駆動が見る PaCO2 と SpO2)は `plant::Continuous` に置く。
//! - 努力の予定(始まり・`Ti` の終わり・次の始まり)は、整数の刻みで持つ。
//! - 呼吸ごとのゆらぎ(周期と強さ)は、努力の始まりに、乱数を整数で 2 つ引いて決める。
//!
//! 努力は 1 つずつ持つ(前の努力の弛緩の残りは、次の努力が始まると切る)。重なるほど短い周期になる組み合わせは、
//! 症例の検査でエラーにしてある(`scenario::Scenario::check_effort`)。

pub mod drive;
pub mod effort;

use crate::hash::Fnv;
use crate::modifiers::PatientMods;
use crate::plant::Continuous;
use crate::rng::Rng;
use crate::scenario::Scenario;
use crate::units::round_i64;
use drive::DriveParams;
use effort::{EffortParams, PEXP_DELAY_MS, Schedule};

/// 真ん中に集まる形の努力の強さのゆらぎの、弱い側の止め(千分率。2026-12-16)
const STRENGTH_FLOOR_PERMIL: i64 = 150;

/// 非同調の数えに入れる、強さの下限(0.01 cmH2O)。`Pk` が 1 cmH2O 未満の努力は数えない
const COUNTED_PK_CCM: i64 = 100;

/// この刻みに始まった努力
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct EffortStart {
    /// 始まりの刻み
    pub start_tick: u64,
    /// 神経の吸気の終わり(`Ti` の終わり)の刻み
    pub ti_end_tick: u64,
    /// 非同調の数えに入れるか(強さ `Pk` が 1 cmH2O 以上)
    pub counted: bool,
}

/// 1 刻みの結果
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct PatientTick {
    /// 吸気筋の圧 `Pmus`(cmH2O。吸気で正。呼気の努力は負)
    pub pmus_cmh2o: f64,
    /// この刻みに努力が始まった
    pub started: Option<EffortStart>,
}

#[derive(Clone, Debug)]
pub struct Patient {
    params: EffortParams,
    drive: DriveParams,
    /// 駆動が見る PaCO2 の開始の値(mmHg)
    start_paco2d_mmhg: f64,
    /// SpO2 の開始の値(0〜1)
    start_spo2_ratio: f64,
    schedule: Schedule,
    /// 最短の周期(ms)
    min_period_ms: u64,
    /// 呼気の努力の項が 1 刻みに目標へ近づく割合
    pexp_factor: f64,
    /// 真ん中に集まる形のゆらぎ(症例の `variability`)を使い始めた。準備の時間の間は使わない(落ち着いたかの判定のため)
    gauss_active: bool,
}

impl Patient {
    /// 検査を通った症例から作る。`effort` の節が無ければ、努力は無い
    pub fn from_scenario(scenario: &Scenario) -> Option<Self> {
        let config = scenario.effort.as_ref()?;
        let drive = scenario.drive_config();
        let ccm = |value: u32| f64::from(value) / 100.0;
        Some(Patient {
            params: EffortParams::new(
                config.f0_bpm,
                config.ti_ms,
                ccm(config.pmus1_ccm),
                ccm(config.pcap_ccm),
                config.tau_c_ms,
                config.tau_r_ms,
                ccm(config.pexp_ccm),
                config.variability_pct * 10,
            )
            .with_gauss(scenario.variability.map(|v| effort::GaussJitter {
                strength_cv: v.effort_cv_pct * 10,
                period_cv: v.period_cv_pct * 10,
                ti_cv: v.ti_cv_pct * 10,
            })),
            drive: DriveParams {
                sigma: f64::from(drive.sigma_pct()) / 100.0,
                d0: f64::from(drive.d0_pct()) / 100.0,
                pset_mmhg: f64::from(drive.pset_dmmhg()) / 10.0,
                k_collapse: f64::from(drive.collapse_pct()) / 100.0,
            },
            start_paco2d_mmhg: f64::from(drive.paco2_dmmhg()) / 10.0,
            start_spo2_ratio: f64::from(drive.spo2_permil()) / 1000.0,
            schedule: Schedule::default(),
            min_period_ms: drive::min_period_ms(config.f0_bpm),
            pexp_factor: effort::pexp_factor(),
            gauss_active: false,
        })
    }

    /// 始めの状態: 駆動が見る PaCO2 と SpO2 を、症例の開始の値にする
    pub fn init_state(&self, state: &mut Continuous) {
        state.paco2d_mmhg = self.start_paco2d_mmhg;
        state.spo2_ratio = self.start_spo2_ratio;
        state.drive = drive::drive(&self.drive, state.paco2d_mmhg, state.spo2_ratio);
    }

    /// 患者の状態の変化(途中の出来事)を入れる: 鎮静の深さ・駆動の上乗せ・駆動が 1 のときの強さ。値が変わったときだけ呼ぶ
    pub fn apply(&mut self, mods: &PatientMods) {
        self.drive.sigma = f64::from(mods.sigma_permil) / 1000.0;
        self.drive.d0 = f64::from(mods.d0_permil) / 1000.0;
        self.params.pmus1_cmh2o = f64::from(mods.pmus1_ccm) / 100.0;
    }

    pub fn params(&self) -> &EffortParams {
        &self.params
    }

    /// いま(か最後)の努力
    pub fn current(&self) -> Option<effort::Effort> {
        self.schedule.current
    }

    /// いまの鎮静の深さ σ(千分率。途中の出来事で変わる)
    pub fn sigma_permil(&self) -> i32 {
        round_i64(self.drive.sigma * 1000.0) as i32
    }

    /// 最後の努力の始まりの刻み。努力を止めている(駆動が 0.05 以下)か、まだ無ければ無い
    pub fn last_effort_start(&self) -> Option<u64> {
        if self.schedule.silent {
            return None;
        }
        self.schedule.current.map(|effort| effort.start_tick)
    }

    /// 駆動の入力(駆動が見る PaCO2・SpO2・含気)から、駆動 `D` と回数に使う駆動(終えたときの先読みの流し直しの判定)
    pub fn drives(&self, paco2d_mmhg: f64, spo2_ratio: f64, aerated: f64) -> (f64, f64) {
        let d = drive::drive(&self.drive, paco2d_mmhg, spo2_ratio);
        (d, drive::rate_drive(&self.drive, d, aerated))
    }

    /// 駆動 `d` と含気から、回数に使う駆動
    pub fn rate_drive(&self, d: f64, aerated: f64) -> f64 {
        drive::rate_drive(&self.drive, d, aerated)
    }

    /// 駆動の上限(σ × Dmax)
    pub fn max_drive(&self) -> f64 {
        self.drive.sigma * drive::D_MAX
    }

    /// 駆動が `d` になる、駆動が見る PaCO2(mmHg)。範囲の外なら無い
    pub fn paco2d_for_drive(&self, d: f64, spo2_ratio: f64) -> Option<f64> {
        drive::paco2d_for_drive(&self.drive, d, spo2_ratio)
    }

    /// 周期と強さのゆらぎ(千分率)を引く。症例に `variability` があれば真ん中に集まる形、無ければ一様
    fn jitters_permil(&self, rng: &mut Rng) -> (i32, i32) {
        match self.params.gauss.filter(|_| self.gauss_active) {
            Some(g) => {
                let period = crate::jitter::gauss_permil(rng, g.period_cv);
                // 強さは弱い側を 15 % で止める(トリガーに届かない努力が増えすぎないように。強い側は変動係数の 2.5 倍まで)
                let strength =
                    crate::jitter::gauss_floor_permil(rng, g.strength_cv, STRENGTH_FLOOR_PERMIL);
                (period, strength)
            }
            None => (self.jitter_permil(rng), self.jitter_permil(rng)),
        }
    }

    /// ゆらぎ(千分率)を引く。幅が 0 なら、乱数を引かずに 0(引いても結果は同じだが、幅 0 は「乱数に依らない」ことを保つ)
    fn jitter_permil(&self, rng: &mut Rng) -> i32 {
        let width = self.params.variability_permil;
        if width == 0 {
            return 0;
        }
        let drawn = rng.below(2 * width + 1);
        i32::try_from(i64::from(drawn) - i64::from(width)).unwrap_or(0)
    }

    /// 1 刻み進める。`inspiring_since` は、機械が吸気相なら、その吸気が始まった刻み
    pub fn advance(
        &mut self,
        clock: u64,
        inspiring_since: Option<u64>,
        state: &mut Continuous,
        rng: &mut Rng,
    ) -> PatientTick {
        // 駆動。PaCO2d と SpO2 は、準備の時間の後にガス交換が写す(準備の時間の間は、開始の値のまま)
        let d = drive::drive(&self.drive, state.paco2d_mmhg, state.spo2_ratio);
        state.drive = d;
        // 努力を始めるかは、整数に丸めた駆動と、整数の刻みで決める
        let d_e4 = drive::drive_e4(d);

        let mut started = None;
        if self.schedule.due(clock, d_e4, self.min_period_ms) {
            let (period_jitter, strength_jitter) = self.jitters_permil(rng);
            // 神経の吸気時間のゆらぎ(症例の variability。準備の時間の後だけ。2026-12-16 オーナー指示)
            let ti_ms = match self.params.gauss.filter(|_| self.gauss_active) {
                Some(g) => {
                    let jitter = i64::from(crate::jitter::gauss_permil(rng, g.ti_cv));
                    let ti = i64::from(self.params.ti_ms) * (1000 + jitter) / 1000;
                    u32::try_from(ti.max(300)).unwrap_or(self.params.ti_ms)
                }
                None => self.params.ti_ms,
            };
            // 回数は、つぶれた肺の上乗せを足した駆動で決める(強さには足さない)
            let rate_e4 = drive::drive_e4(drive::rate_drive(&self.drive, d, state.aerated_ratio));
            // 真ん中に集まる形のゆらぎは、努力が重ならないよう「この努力の Ti + 弛緩の 4 時定数」より短くしない
            let mut period_ms = drive::period_ms(self.params.f0_bpm, rate_e4, period_jitter);
            if self.params.gauss.is_some() && self.gauss_active {
                let relax_ms = self.params.min_cycle_ms() - u64::from(self.params.ti_ms);
                period_ms = period_ms.max(u64::from(ti_ms) + relax_ms);
            }
            state.pk_cmh2o = drive::strength_cmh2o(
                self.params.pmus1_cmh2o,
                self.params.pcap_cmh2o,
                d,
                strength_jitter,
            );
            let effort = self.schedule.start(clock, ti_ms, period_ms);
            started = Some(EffortStart {
                start_tick: effort.start_tick,
                ti_end_tick: effort.ti_end_tick,
                counted: round_i64(state.pk_cmh2o * 100.0) >= COUNTED_PK_CCM,
            });
        }

        // 呼気の努力: 機械の吸気が、神経の吸気の終わりから 0.3 秒の時点をまたいで続いている間
        let late_cycle = match (self.schedule.current, inspiring_since) {
            (Some(effort), Some(insp_start_tick)) => {
                let threshold_tick = effort.ti_end_tick + PEXP_DELAY_MS;
                insp_start_tick < threshold_tick && clock >= threshold_tick
            }
            _ => false,
        };
        state.pexp_term_cmh2o = effort::step_pexp_term(
            state.pexp_term_cmh2o,
            late_cycle,
            self.params.pexp_cmh2o,
            self.pexp_factor,
        );

        PatientTick {
            pmus_cmh2o: self.pmus_cmh2o(clock, state),
            started,
        }
    }

    /// 準備の時間が終わった(症例の `variability` のゆらぎを使い始める)
    pub fn start_variability(&mut self) {
        self.gauss_active = true;
    }

    /// 刻み `clock` の `Pmus`(cmH2O)。いまの努力の波形から、呼気の努力の項を引く
    pub fn pmus_cmh2o(&self, clock: u64, state: &Continuous) -> f64 {
        let wave_cmh2o = match self.schedule.current {
            Some(effort) => self.params.pmus_with_ti_cmh2o(
                state.pk_cmh2o,
                clock.saturating_sub(effort.start_tick),
                effort.ti_end_tick - effort.start_tick,
            ),
            None => 0.0,
        };
        wave_cmh2o - state.pexp_term_cmh2o
    }

    pub fn hash_into(&self, h: &mut Fnv) {
        let schedule = &self.schedule;
        h.write_bool(schedule.current.is_some());
        if let Some(effort) = schedule.current {
            h.write_u64(effort.start_tick);
            h.write_u64(effort.ti_end_tick);
        }
        h.write_u64(schedule.next_start_tick);
        h.write_bool(schedule.silent);
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::plant::Plant;

    fn scenario(effort: &str, drive: &str) -> Scenario {
        let json = format!(
            r#"{{
              "id": "t", "version": 1, "sim": "ventilator", "kind": "drill",
              "debrief": {{ "diagnosis": "t", "explanation": "t", "exam_note": "t" }}, "exam_topics": ["t"],
              "patient": {{ "sex": "male", "height_cm": 170 }},
              "history": {{ "blood_gases": [
                {{ "at_min": -60, "ph_milli": 7400, "paco2_dmmhg": 400, "pao2_dmmhg": 900, "hco3_dmmol": 240, "fio2_pct": 21 }},
                {{ "at_min": -10, "ph_milli": 7400, "paco2_dmmhg": 400, "pao2_dmmhg": 1800, "hco3_dmmol": 240, "fio2_pct": 40 }}
              ], "chest_xrays": [{{ "at_min": -30 }}] }},
              "lung": {{ "b_ml": 4000, "c_ccm": 800, "d_ccm": 700, "pl0_ccm": 300, "compartments": [{{ "w_pct": 100 }}] }},
              "chest_wall": {{ "compliance_ulpc": 200000 }},
              "airway": {{ "rin_cres": 100, "rex_cres": 100 }},
              "tube": {{ "id_dmm": 80, "humidifier": {{ "type": "heated" }} }},
              "effort": {effort},
              "drive": {drive},
              "machine": {{ "settings": {{ "mode": "PSV" }} }}
            }}"#
        );
        Scenario::from_json(&json).unwrap_or_else(|e| panic!("{e}"))
    }

    fn patient(effort: &str, drive: &str) -> (Patient, Continuous) {
        let scenario = scenario(effort, drive);
        let patient = Patient::from_scenario(&scenario).expect("effort がある");
        let mut state = Plant::from_scenario(&scenario).initial(5.0);
        patient.init_state(&mut state);
        (patient, state)
    }

    const EFFORT: &str = r#"{ "f0_bpm": 16, "ti_ms": 1000, "pmus1_ccm": 800 }"#;

    /// 始まりの刻みの列と、強さの列
    fn run(
        patient: &mut Patient,
        state: &mut Continuous,
        seed: u64,
        ticks: u64,
    ) -> (Vec<u64>, Vec<i64>) {
        let mut rng = Rng::new(seed);
        let (mut starts, mut strengths) = (Vec::new(), Vec::new());
        for clock in 0..ticks {
            let tick = patient.advance(clock, None, state, &mut rng);
            if let Some(started) = tick.started {
                assert!(started.counted);
                starts.push(started.start_tick);
                strengths.push(round_i64(state.pk_cmh2o * 100.0));
            }
        }
        (starts, strengths)
    }

    /// ゆらぎ ± 5 %: 周期は 3750 ms の ± 5 %、強さは 8 cmH2O の ± 5 % に入り、seed で決まる(同じ seed なら同じ・違う seed なら違う)
    #[test]
    fn jitter_is_seeded_and_within_5_percent() {
        let (mut a, mut state_a) = patient(EFFORT, "{}");
        let (starts_a, strengths_a) = run(&mut a, &mut state_a, 7, 120_000);
        assert_eq!(starts_a[0], 0);
        assert!(starts_a.len() >= 30);
        let mut distinct_periods = std::collections::BTreeSet::new();
        for pair in starts_a.windows(2) {
            let period = pair[1] - pair[0];
            assert!((3562..=3938).contains(&period), "{period}");
            distinct_periods.insert(period);
        }
        assert!(distinct_periods.len() > 10);
        for &pk in &strengths_a {
            assert!((760..=840).contains(&pk), "{pk}");
        }
        let (mut b, mut state_b) = patient(EFFORT, "{}");
        assert_eq!(
            run(&mut b, &mut state_b, 7, 120_000),
            (starts_a.clone(), strengths_a.clone())
        );
        let (mut c, mut state_c) = patient(EFFORT, "{}");
        assert_ne!(run(&mut c, &mut state_c, 8, 120_000).0, starts_a);
    }

    /// ゆらぎの幅 0: 周期も強さも、ちょうど式の値。seed に依らない
    #[test]
    fn no_jitter_when_variability_is_zero() {
        let effort = r#"{ "f0_bpm": 16, "ti_ms": 1000, "pmus1_ccm": 800, "variability_pct": 0 }"#;
        let (mut a, mut state) = patient(effort, "{}");
        let (starts, strengths) = run(&mut a, &mut state, 3, 20_000);
        assert_eq!(starts, vec![0, 3750, 7500, 11_250, 15_000, 18_750]);
        assert!(strengths.iter().all(|&pk| pk == 800));
    }

    /// 駆動で回数と強さが変わる: D 2(PaCO2 が設定点 + 4)で 24 /分・16 cmH2O。筋力の上限で頭打ち
    #[test]
    fn drive_sets_rate_and_strength() {
        let effort = r#"{ "f0_bpm": 16, "ti_ms": 800, "pmus1_ccm": 800, "pcap_ccm": 1200, "variability_pct": 0 }"#;
        let (mut a, mut state) = patient(effort, r#"{ "paco2_dmmhg": 440 }"#);
        assert!((state.drive - 2.0).abs() < 1e-12);
        let (starts, strengths) = run(&mut a, &mut state, 1, 10_000);
        assert_eq!(starts, vec![0, 2500, 5000, 7500]);
        // 8 × 2 = 16 だが、筋力の上限 12 で頭打ち
        assert!(strengths.iter().all(|&pk| pk == 1200));
    }

    /// 鎮静 0(筋弛緩)・駆動 0 では努力が出ない。弱い努力(Pk < 1 cmH2O)は出るが、数えない
    #[test]
    fn silent_and_weak_efforts() {
        let (mut a, mut state) = patient(EFFORT, r#"{ "sigma_pct": 0 }"#);
        let mut rng = Rng::new(1);
        for clock in 0..20_000 {
            let tick = a.advance(clock, None, &mut state, &mut rng);
            assert_eq!(tick.pmus_cmh2o, 0.0);
            assert!(tick.started.is_none());
        }
        // PaCO2 が設定点より 4 mmHg 低い(無呼吸の閾値)
        let (mut b, mut state) = patient(EFFORT, r#"{ "paco2_dmmhg": 360 }"#);
        for clock in 0..20_000 {
            assert!(
                b.advance(clock, None, &mut state, &mut rng)
                    .started
                    .is_none()
            );
        }
        // PaCO2 が戻ると、その刻みに始める(前の努力が無い)
        state.paco2d_mmhg = 40.0;
        assert!(
            b.advance(20_000, None, &mut state, &mut rng)
                .started
                .is_some()
        );
        // 鎮静 10 %: Pk = 8 × 0.1 = 0.8 cmH2O。努力は出るが、数えない
        let effort = r#"{ "f0_bpm": 16, "ti_ms": 1000, "pmus1_ccm": 800, "variability_pct": 0 }"#;
        let (mut c, mut state) = patient(effort, r#"{ "sigma_pct": 10 }"#);
        let first = c.advance(0, None, &mut state, &mut rng).started;
        assert_eq!(first.map(|s| s.counted), Some(false));
        assert!((state.pk_cmh2o - 0.8).abs() < 1e-12);
    }

    /// 呼気の努力: 機械の吸気が、神経の吸気の終わりから 0.3 秒を越えて続くと、`Pmus` が負になる。吸気が終われば戻る
    #[test]
    fn expiratory_effort_when_cycling_is_late() {
        let effort = r#"{ "f0_bpm": 10, "ti_ms": 1000, "pmus1_ccm": 800, "variability_pct": 0 }"#;
        let (mut a, mut state) = patient(effort, "{}");
        let mut rng = Rng::new(1);
        // 機械の吸気は刻み 100 から 2000 まで
        let mut pmus = Vec::new();
        for clock in 0..3000 {
            let inspiring = (100..2000).contains(&clock).then_some(100);
            pmus.push(a.advance(clock, inspiring, &mut state, &mut rng).pmus_cmh2o);
        }
        // Ti + 0.3 秒(刻み 1300)までは、呼気の努力が無い(弛緩の残りだけ)
        assert!(pmus[1299] > 0.0);
        // 1300 から 0.1 秒で 63 %、0.7 秒でほぼ −3 cmH2O
        assert!(
            (pmus[1400] + 3.0 * (1.0 - (-1.0_f64).exp())).abs() < 0.08,
            "{}",
            pmus[1400]
        );
        assert!((pmus[1999] + 3.0).abs() < 0.01, "{}", pmus[1999]);
        // 機械の吸気が終わると、時定数 0.1 秒で 0 に戻る
        assert!(
            (pmus[2100] + 3.0 * (-1.0_f64).exp()).abs() < 0.05,
            "{}",
            pmus[2100]
        );
        assert!(pmus[2999].abs() < 1e-3);
        // 吸気が、神経の吸気の終わり + 0.3 秒より後に始まったときは、足さない
        let (mut b, mut state) = patient(effort, "{}");
        for clock in 0..3000 {
            let inspiring = (1400..2400).contains(&clock).then_some(1400);
            let tick = b.advance(clock, inspiring, &mut state, &mut rng);
            assert!(tick.pmus_cmh2o >= 0.0);
        }
    }

    /// 症例の検査: 範囲・駆動だけの節・重なるほど短い周期
    #[test]
    fn scenario_checks() {
        let broken = |effort: &str, drive: &str| {
            let json = format!(
                r#"{{
                  "id": "t", "version": 1, "sim": "ventilator", "kind": "drill",
              "debrief": {{ "diagnosis": "t", "explanation": "t", "exam_note": "t" }}, "exam_topics": ["t"],
                  "patient": {{ "sex": "male", "height_cm": 170 }},
                  "history": {{ "blood_gases": [
                    {{ "at_min": -60, "ph_milli": 7400, "paco2_dmmhg": 400, "pao2_dmmhg": 900, "hco3_dmmol": 240, "fio2_pct": 21 }},
                    {{ "at_min": -10, "ph_milli": 7400, "paco2_dmmhg": 400, "pao2_dmmhg": 1800, "hco3_dmmol": 240, "fio2_pct": 40 }}
                  ], "chest_xrays": [{{ "at_min": -30 }}] }},
                  "lung": {{ "b_ml": 4000, "c_ccm": 800, "d_ccm": 700, "pl0_ccm": 300, "compartments": [{{ "w_pct": 100 }}] }},
                  "chest_wall": {{ "compliance_ulpc": 200000 }},
                  "airway": {{ "rin_cres": 100, "rex_cres": 100 }},
                  "tube": {{ "id_dmm": 80, "humidifier": {{ "type": "heated" }} }},
                  {effort} {drive}
                  "machine": {{ "settings": {{ "mode": "PSV" }} }}
                }}"#
            );
            Scenario::from_json(&json).is_err()
        };
        assert!(!broken(
            r#""effort": { "f0_bpm": 16, "ti_ms": 1000, "pmus1_ccm": 800 },"#,
            ""
        ));
        // 駆動だけ
        assert!(broken("", r#""drive": { "sigma_pct": 50 },"#));
        // 範囲の外
        assert!(broken(
            r#""effort": { "f0_bpm": 3, "ti_ms": 1000, "pmus1_ccm": 800 },"#,
            ""
        ));
        assert!(broken(
            r#""effort": { "f0_bpm": 16, "ti_ms": 1000, "pmus1_ccm": 800, "pexp_ccm": 900 },"#,
            ""
        ));
        assert!(broken(
            r#""effort": { "f0_bpm": 16, "ti_ms": 1000, "pmus1_ccm": 800 },"#,
            r#""drive": { "sigma_pct": 101 },"#
        ));
        // 知らない項目
        assert!(broken(
            r#""effort": { "f0_bpm": 16, "ti_ms": 1000, "pmus1_ccm": 800, "pk_ccm": 1 },"#,
            ""
        ));
        // いちばん短い周期(f0 30 → 1000 ms × 0.95)が、Ti 0.8 秒 + 弛緩 4 時定数(0.32 秒)より短い
        assert!(broken(
            r#""effort": { "f0_bpm": 30, "ti_ms": 800, "pmus1_ccm": 800 },"#,
            ""
        ));
        assert!(!broken(
            r#""effort": { "f0_bpm": 30, "ti_ms": 600, "pmus1_ccm": 800 },"#,
            ""
        ));
    }
}
