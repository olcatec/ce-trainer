//! 終えたときの先読みの、代表の区間の集計と、ゆっくり動く量だけの大きな刻み(docs/models/ventilator.md「採点に使う値(先読み)」)。
//!
//! 先読みは、代表の区間を 1 ms で流し(ふつうの `Gas::step`。そのあいだだけ `Window` に集計する)、その後は
//! 力学・機械・患者を止めたまま、ゆっくり動く量(CO2 の 2 つのため・肺胞の酸素・遅れ・開き・換気の有無・過膨張・
//! 胸腔内圧の遅れ・SpO2)だけを、区間の集計を入力にして大きな刻みで進める。
//!
//! - 有効な換気: 区間の「死腔を出切った呼気の量」の速さ `V̇alv` に、その時の `(1 − ad)` を掛ける
//! - 肺の中の気体の量・胸腔内圧: 区間の平均
//! - 開き `a` の目標: 区間の目標の列(値と続いた時間)から、開く・つぶれるの速さが違う 1 次遅れの不動点
//!   `Σ T_i·k_i·(t_i − a*) = 0` を二分法で解く(目標が呼吸ごとに交互に変わる症例で、平均へ寄せると偏るため)
//! - 換気の有無 `v` の目標: 区間の区画ごとの流入の速さ × 30 秒が、取り分 × 0.5 L 以上か
//! - 過膨張 `od`: 区間の「その呼吸の値」の平均へ、呼吸の数ぶん(1 呼吸に 1/4)寄せる
//!
//! 集計は先読みの写しの中だけの一時の値で、状態として残さない(ハッシュに入れない)。

use super::{
    CLOSE_S, DRIVE_LAG_S, DRY_MMHG, G_MLPM_PER_MMHG, Gas, GasInput, GasReading, GasState, K_863,
    K1_ML_PER_MMHG, K2_ML_PER_MMHG, OD_STEP, OPEN_S, PACO2_LAG_S, PAO2_LAG_S, PPL_LAG_S,
    SPO2_LAG_S, V_COLLAPSE_S, V_RECOVER_S, V_SECONDS, V_THRESHOLD_UL, lag,
};
use crate::lung::{Lung, MAX_COMPARTMENTS};
use crate::plant::Continuous;

/// 大きな刻みの中の、CO2・酸素・遅れの刻み(ms)
const SUB_STEP_MS: u64 = 100;
/// 大きな刻み(ms)。開き・換気の有無・SpO2 はこの刻みで進める
pub const SLOW_STEP_MS: u64 = 1000;
/// 開きの目標の不動点の二分法の回数(幅 1 を 40 回で 1e-12)
const A_BISECTION_STEPS: u32 = 40;

/// 区間の集計(1 ms で流している間に足す)
#[derive(Clone, Debug, Default)]
pub struct Window {
    /// 足した刻みの数(= 区間の長さ ms)
    pub ticks_ms: u64,
    /// 死腔を出切った呼気の量(L。肺胞死腔を引く前)と、有効な換気の量(L。引いた後)
    alveolar_l: f64,
    qa_l: f64,
    /// 呼吸の中の積のための合計: P1 × 刻み・P1 × 有効な換気・肺胞の酸素分圧 × 刻み・肺胞の酸素分圧 × 有効な換気
    p1_mmhg: f64,
    p1_qa: f64,
    pao2_mmhg: f64,
    pao2_qa: f64,
    /// 動脈血の PaCO2・駆動が見る PaCO2 の合計(mmHg × 刻み)
    paco2_mmhg: f64,
    paco2d_mmhg: f64,
    /// 肺の中の気体の量(mL × 刻み)
    vgas_ml: f64,
    /// 胸腔内圧(cmH2O × 10 刻みごとの数)
    ppl_cmh2o: f64,
    ppl_samples: u64,
    /// 区画へ入った量(L)
    inflow_l: [f64; MAX_COMPARTMENTS],
    /// 開きの目標の列(値と、10 刻みごとの数)
    a_runs: [Vec<(f64, u64)>; MAX_COMPARTMENTS],
    /// 過膨張の、その呼吸の値の合計と呼吸の数
    od_sum: f64,
    od_breaths: u32,
    /// SpO2(0〜1 × 10 刻みごとの数)
    spo2_sum: f64,
    spo2_samples: u64,
    /// 区間の中に、10 秒を越えて続いた呼気があった(開きの目標を 1 秒ごとに決め直す道。代表にできない)
    pub long_exhale: bool,
}

impl Window {
    /// 1 刻みぶんを足す(数えている間の `Gas::step` から)
    pub(super) fn note_tick(
        &mut self,
        alveolar_l: f64,
        qa_l: f64,
        vgas_ml: f64,
        input: &GasInput,
        state: &GasState,
    ) {
        self.ticks_ms += 1;
        self.alveolar_l += alveolar_l;
        self.qa_l += qa_l;
        self.p1_mmhg += state.p1_mmhg;
        self.p1_qa += state.p1_mmhg * qa_l;
        self.pao2_mmhg += state.pao2_alv_mmhg;
        self.pao2_qa += state.pao2_alv_mmhg * qa_l;
        self.paco2_mmhg += state.paco2_mmhg;
        self.paco2d_mmhg += state.paco2d_mmhg;
        self.vgas_ml += vgas_ml;
        if let Some(ppl) = input.ppl_cmh2o {
            self.ppl_cmh2o += ppl;
            self.ppl_samples += 1;
        }
        for (sum, &q) in self.inflow_l.iter_mut().zip(&input.q_comp_lps) {
            *sum += q.max(0.0) * 0.001;
        }
    }

    /// 10 刻みごとの値(開きの目標・SpO2)を足す
    pub(super) fn note_slow(&mut self, state: &GasState) {
        for (runs, &target) in self.a_runs.iter_mut().zip(&state.a_target) {
            match runs.last_mut() {
                Some((value, count)) if *value == target => *count += 1,
                _ => runs.push((target, 1)),
            }
        }
        self.spo2_sum += state.spo2_ratio;
        self.spo2_samples += 1;
    }

    /// 吸気の終わりの過膨張の値(その呼吸の値)を足す
    pub(super) fn note_od(&mut self, own: f64) {
        self.od_sum += own;
        self.od_breaths += 1;
    }

    /// 区間の長さ(分)
    fn minutes(&self) -> f64 {
        self.ticks_ms as f64 / 60_000.0
    }

    /// 区間の平均の肺胞換気量(有効な換気。mL/min)
    pub fn alveolar_ventilation_mlpm(&self) -> f64 {
        if self.ticks_ms == 0 {
            return 0.0;
        }
        self.qa_l * 1000.0 / self.minutes()
    }

    /// 区間の平均の SpO2(0〜1)。値が無ければ無い
    pub fn mean_spo2(&self) -> Option<f64> {
        (self.spo2_samples > 0).then(|| self.spo2_sum / self.spo2_samples as f64)
    }
}

/// 大きな刻みの入力(区間の集計から作る)
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct SlowInputs {
    /// 死腔を出切った呼気の速さ(mL/min。肺胞死腔を引く前)
    valv_mlpm: f64,
    /// 肺の中の気体の量の平均(mL)
    vgas_ml: f64,
    /// 胸腔内圧の平均(cmH2O)。値が無ければ遅れを動かさない
    ppl_cmh2o: Option<f64>,
    /// 開きの目標の不動点と、換気の有無の目標
    a_target: [f64; MAX_COMPARTMENTS],
    v_target: [f64; MAX_COMPARTMENTS],
    /// 過膨張の寄せる先と、1 秒あたりの呼吸の数
    od_target: Option<f64>,
    od_breaths_per_s: f64,
    /// 呼吸の中の積の補正: 区間の「P1 × 有効な換気」の平均 ÷(P1 の平均 × 有効な換気の平均)。肺胞の酸素分圧も同じ。
    /// 呼気で換気が流れる間に P1・PAO2 が下がる(上がる)ぶん、平均どうしの積とずれるので、大きな刻みの式に掛ける
    co2_product: f64,
    o2_product: f64,
}

/// 区間の終わりの値と区間の平均の差(P1・PaCO2・駆動が見る PaCO2・肺胞の酸素分圧)。区間は機械の呼吸の区切りで終わり、
/// 力学はそこで止まるので、大きな刻みは平均の値で進め、力学を動かし直す前に、止めた所の位相のぶんを戻す
/// (呼吸の中の上下と、努力と機械のうなりによる数十秒の上下。戻さないと、動かし直した直後に駆動が揺れる)
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct PhaseOffsets {
    p1_mmhg: f64,
    paco2_mmhg: f64,
    paco2d_mmhg: f64,
    pao2_alv_mmhg: f64,
}

impl SlowInputs {
    /// `self`(t = 0)と `other`(t = 1)の間を直線で内挿・外挿する。換気の有無の目標(0 か 1)は近いほうの値
    pub fn lerp(&self, other: &SlowInputs, t: f64) -> SlowInputs {
        let mix = |a: f64, b: f64| a + (b - a) * t;
        let mut a_target = self.a_target;
        for (value, &to) in a_target.iter_mut().zip(&other.a_target) {
            *value = mix(*value, to).clamp(0.0, 1.0);
        }
        SlowInputs {
            valv_mlpm: mix(self.valv_mlpm, other.valv_mlpm).max(0.0),
            vgas_ml: mix(self.vgas_ml, other.vgas_ml),
            ppl_cmh2o: match (self.ppl_cmh2o, other.ppl_cmh2o) {
                (Some(a), Some(b)) => Some(mix(a, b)),
                (a, b) => a.or(b),
            },
            a_target,
            v_target: if t < 0.5 {
                self.v_target
            } else {
                other.v_target
            },
            od_target: match (self.od_target, other.od_target) {
                (Some(a), Some(b)) => Some(mix(a, b).clamp(0.0, 1.0)),
                (a, b) => a.or(b),
            },
            od_breaths_per_s: mix(self.od_breaths_per_s, other.od_breaths_per_s).max(0.0),
            co2_product: mix(self.co2_product, other.co2_product),
            o2_product: mix(self.o2_product, other.o2_product),
        }
    }
}

/// 積の平均 ÷ 平均どうしの積(`sum_xy` は x × y の合計、`sum_x`・`sum_y` は合計、`ticks` は数)。値が無ければ 1。
/// 区間の形が崩れたときに大きく外れないよう、0.8〜1.2 に収める
fn product_ratio(sum_xy: f64, sum_x: f64, sum_y: f64, ticks: u64) -> f64 {
    let n = ticks as f64;
    let denominator = sum_x * sum_y / n.max(1.0);
    if ticks == 0 || denominator <= 0.0 {
        return 1.0;
    }
    (sum_xy / denominator).clamp(0.8, 1.2)
}

/// 開く(`k_open`)・つぶれる(`k_close`)の速さが違う 1 次遅れの、目標の列 `(値, 続いた長さ)` に対する不動点
fn asymmetric_fixed_point(runs: &[(f64, u64)], k_open: f64, k_close: f64) -> Option<f64> {
    if runs.is_empty() {
        return None;
    }
    let drift = |a: f64| -> f64 {
        runs.iter()
            .map(|&(target, count)| {
                let k = if target > a { k_open } else { k_close };
                count as f64 * k * (target - a)
            })
            .sum()
    };
    let (mut low, mut high) = (0.0_f64, 1.0_f64);
    for _ in 0..A_BISECTION_STEPS {
        let mid = 0.5 * (low + high);
        if drift(mid) > 0.0 {
            low = mid;
        } else {
            high = mid;
        }
    }
    Some(0.5 * (low + high))
}

impl Gas {
    /// 代表の区間の集計を始める
    pub fn start_window(&mut self) {
        self.window = Some(Box::default());
    }

    /// 代表の区間の集計を終えて取り出す
    pub fn take_window(&mut self) -> Option<Box<Window>> {
        self.window.take()
    }

    /// 区間の終わり(いま)の値と区間の平均の差
    pub fn phase_offsets(&self, window: &Window) -> PhaseOffsets {
        if window.ticks_ms == 0 {
            return PhaseOffsets::default();
        }
        let n = window.ticks_ms as f64;
        let state = &self.state;
        PhaseOffsets {
            p1_mmhg: state.p1_mmhg - window.p1_mmhg / n,
            paco2_mmhg: state.paco2_mmhg - window.paco2_mmhg / n,
            paco2d_mmhg: state.paco2d_mmhg - window.paco2d_mmhg / n,
            pao2_alv_mmhg: state.pao2_alv_mmhg - window.pao2_mmhg / n,
        }
    }

    /// 位相のぶんを `sign`(−1 で外す・+1 で戻す)倍して足す
    pub fn shift_phase(&mut self, offsets: &PhaseOffsets, sign: f64) {
        let state = &mut self.state;
        state.p1_mmhg += sign * offsets.p1_mmhg;
        state.paco2_mmhg += sign * offsets.paco2_mmhg;
        state.paco2d_mmhg += sign * offsets.paco2d_mmhg;
        state.pao2_alv_mmhg = (state.pao2_alv_mmhg + sign * offsets.pao2_alv_mmhg).max(0.0);
    }

    /// 区間の集計から、大きな刻みの入力を作る
    pub fn slow_inputs(&self, window: &Window, lung: &Lung) -> SlowInputs {
        let minutes = window.minutes().max(1e-9);
        let seconds = minutes * 60.0;
        let mut a_target = self.state.a_target;
        let mut v_target = self.state.v;
        for (index, compartment) in lung.compartments.iter().enumerate() {
            if let Some(value) =
                asymmetric_fixed_point(&window.a_runs[index], 1.0 / OPEN_S, 1.0 / CLOSE_S)
            {
                a_target[index] = value;
            }
            let inflow_30s_ul = window.inflow_l[index] / seconds * V_SECONDS as f64 * 1e6;
            v_target[index] = if inflow_30s_ul >= compartment.w * V_THRESHOLD_UL {
                1.0
            } else {
                0.0
            };
        }
        SlowInputs {
            valv_mlpm: window.alveolar_l * 1000.0 / minutes,
            vgas_ml: if window.ticks_ms > 0 {
                window.vgas_ml / window.ticks_ms as f64
            } else {
                (lung.frc_l * 1000.0).max(super::VGAS_MIN_ML)
            },
            ppl_cmh2o: (window.ppl_samples > 0)
                .then(|| window.ppl_cmh2o / window.ppl_samples as f64),
            a_target,
            v_target,
            od_target: (window.od_breaths > 0)
                .then(|| window.od_sum / f64::from(window.od_breaths)),
            od_breaths_per_s: f64::from(window.od_breaths) / seconds,
            co2_product: product_ratio(window.p1_qa, window.p1_mmhg, window.qa_l, window.ticks_ms),
            o2_product: product_ratio(
                window.pao2_qa,
                window.pao2_mmhg,
                window.qa_l,
                window.ticks_ms,
            ),
        }
    }

    /// ゆっくり動く量だけを `SLOW_STEP_MS` 進める(力学・機械・患者は止めたまま)。進めた後の値を返す
    pub fn advance_slow(
        &mut self,
        inputs: &SlowInputs,
        lung: &Lung,
        continuous: &Continuous,
        fio2: f64,
        vco2_ratio: f64,
    ) -> GasReading {
        let (vco2, vo2) = self.vco2_vo2(vco2_ratio);
        let dt_s = SUB_STEP_MS as f64 / 1000.0;
        let dt_min = dt_s / 60.0;
        let f_paco2 = lag(dt_s, PACO2_LAG_S);
        let f_pao2 = lag(dt_s, PAO2_LAG_S);
        let f_drive = lag(dt_s, DRIVE_LAG_S);
        let f_ppl = lag(dt_s, PPL_LAG_S);
        let f_od = 1.0 - libm::pow(1.0 - OD_STEP, inputs.od_breaths_per_s * dt_s);
        let pio2 = fio2 * DRY_MMHG;
        let vgas_ml = inputs.vgas_ml.max(super::VGAS_MIN_ML);
        for _ in 0..SLOW_STEP_MS / SUB_STEP_MS {
            let qa_ml = inputs.valv_mlpm * (1.0 - self.alveolar_dead_space()) * dt_min;
            let state = &mut self.state;
            let exchange = G_MLPM_PER_MMHG * (state.p2_mmhg - state.p1_mmhg) * dt_min;
            state.p1_mmhg +=
                (exchange - inputs.co2_product * state.p1_mmhg * qa_ml / K_863) / K1_ML_PER_MMHG;
            state.p2_mmhg += (vco2 * dt_min - exchange) / K2_ML_PER_MMHG;
            state.pao2_alv_mmhg += (qa_ml * (pio2 - inputs.o2_product * state.pao2_alv_mmhg)
                - K_863 * vo2 * dt_min)
                / vgas_ml;
            state.pao2_alv_mmhg = state.pao2_alv_mmhg.max(0.0);
            state.paco2_mmhg += (state.p1_mmhg - state.paco2_mmhg) * f_paco2;
            state.pao2_lag_mmhg += (state.pao2_alv_mmhg - state.pao2_lag_mmhg) * f_pao2;
            state.paco2d_mmhg += (state.paco2_mmhg - state.paco2d_mmhg) * f_drive;
            if let Some(ppl) = inputs.ppl_cmh2o {
                state.ppl_lag_cmh2o += (ppl - state.ppl_lag_cmh2o) * f_ppl;
            }
            if let Some(target) = inputs.od_target {
                state.od += (target - state.od) * f_od;
            }
        }
        let step_s = SLOW_STEP_MS as f64 / 1000.0;
        let state = &mut self.state;
        for index in 0..lung.compartments.len() {
            let target = inputs.a_target[index];
            let tau = if target > state.a[index] {
                OPEN_S
            } else {
                CLOSE_S
            };
            state.a[index] += (target - state.a[index]) * lag(step_s, tau);
            let target_v = inputs.v_target[index];
            let tau = if target_v > state.v[index] {
                V_RECOVER_S
            } else {
                V_COLLAPSE_S
            };
            state.v[index] += (target_v - state.v[index]) * lag(step_s, tau);
        }
        let reading = self.reading(lung, continuous, fio2, vco2_ratio);
        self.state.spo2_ratio += (reading.sao2 - self.state.spo2_ratio) * lag(step_s, SPO2_LAG_S);
        reading
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// 目標が 1 つなら、その値。開く・つぶれるの速さが違うと、交互の目標の不動点は、速いほう(つぶれる)へ寄る
    #[test]
    fn fixed_point_of_alternating_targets() {
        let k_open = 1.0 / OPEN_S;
        let k_close = 1.0 / CLOSE_S;
        let one = asymmetric_fixed_point(&[(0.4, 10)], k_open, k_close).expect("値");
        assert!((one - 0.4).abs() < 1e-9);
        let both = asymmetric_fixed_point(&[(0.2, 100), (0.8, 100)], k_open, k_close).expect("値");
        // 100·(0.8 − a)/120 = 100·(a − 0.2)/30 → a = 0.32
        assert!((both - 0.32).abs() < 1e-9, "{both}");
        assert!(asymmetric_fixed_point(&[], k_open, k_close).is_none());
    }
}
