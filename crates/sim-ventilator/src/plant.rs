//! 連続量の力学(患者と回路)。1 刻み(1 ms)を決まった回数(4 回 = 0.25 ms)に分けて解く。
//!
//! - 連続量の状態(f64)は `Continuous` の 1 つにまとめる。状態のハッシュには、決まった単位で整数に丸めて入れる。
//! - 判定に使う値は、毎刻み `Sensed`(整数の測定値)に丸めて渡す。機械は `Sensed` と整数の時刻だけを見る。
//!
//! 小さい刻みの中の順番: 吸気弁の遅れ → 肺胞内圧と呼気の流量の頭打ち → 気管の圧 `Ptr` の解 → Y ピースの圧(半陰)→ 区画の量(陽)。
//!
//! 力学の側が持つ整数の状態は 2 つ: 呼気の始まりの刻み(流量の頭打ちの尖りの `t_e`。整数の測定値で決める)と、
//! 回路が外れているか。どちらも状態のハッシュに入れる(`Plant::hash_into`)。

use serde::Serialize;

use crate::circuit::leak::Leak;
use crate::circuit::solve::{Branch, solve, step_py};
use crate::circuit::tube::Tube;
use crate::error::SimError;
use crate::hash::Fnv;
use crate::lung::airway::ExpOnset;
use crate::lung::{Lung, MAX_COMPARTMENTS};
use crate::machine::valve::{ValveCommand, insp_valve_step, lag_factor};
use crate::scenario::Scenario;
use crate::units::{
    check_finite, cres_to_cpls, dmm_to_mm, lps_to_mlpm, round_i32, round_i64, ulpc_to_lpc,
};

/// 1 刻みを分ける数。固定(収束の具合で変えない)
pub const SUBSTEPS: u32 = 4;
/// 小さい刻み(秒)
pub const DT_S: f64 = 0.001 / SUBSTEPS as f64;

/// 連続量の状態。ここに無い f64 を、状態として持たないこと(ハッシュから漏れる)
#[derive(Clone, Debug, PartialEq)]
pub struct Continuous {
    /// 使っている区画の数
    pub compartments: usize,
    /// 区画の量 `V_i`(L。力を抜いたときが 0)。使わない区画は 0
    pub v_l: [f64; MAX_COMPARTMENTS],
    /// Y ピースの圧 `Py`(cmH2O)
    pub py_cmh2o: f64,
    /// 吸気弁の流量(L/s。遅れの状態)
    pub q_in_lps: f64,
    /// 圧の制御の積分(cmH2O 相当)
    pub pc_integral_cmh2o: f64,
    /// 呼吸の駆動 `D`(努力の無い症例は 0)
    pub drive: f64,
    /// いまの呼吸の強さ `Pk`(cmH2O)。努力の始まりに決める
    pub pk_cmh2o: f64,
    /// 吸気の終了が遅いときの呼気の努力の項(cmH2O。正の大きさ。`Pmus` から引く)
    pub pexp_term_cmh2o: f64,
    /// 駆動が見る PaCO2 `PaCO2d`(mmHg)。ガス交換を足す手順までは、症例の開始の値のまま
    pub paco2d_mmhg: f64,
    /// 駆動が見る SpO2(0〜1)。ガス交換を足す手順までは、症例の開始の値のまま
    pub spo2_ratio: f64,
}

impl Continuous {
    /// 使っている区画の量
    pub fn volumes_l(&self) -> &[f64] {
        &self.v_l[..self.compartments]
    }

    /// 肺の量の合計(L)
    pub fn lung_volume_l(&self) -> f64 {
        self.volumes_l().iter().sum()
    }

    /// 有限でない値があれば、エラーにする
    pub fn check_finite(&self) -> Result<(), SimError> {
        for &volume_l in self.volumes_l() {
            check_finite("区画の量", volume_l)?;
        }
        check_finite("Y ピースの圧", self.py_cmh2o)?;
        check_finite("吸気弁の流量", self.q_in_lps)?;
        check_finite("圧の制御の積分", self.pc_integral_cmh2o)?;
        check_finite("呼吸の駆動", self.drive)?;
        check_finite("呼吸の強さ", self.pk_cmh2o)?;
        check_finite("呼気の努力の項", self.pexp_term_cmh2o)?;
        check_finite("駆動が見る PaCO2", self.paco2d_mmhg)?;
        check_finite("駆動が見る SpO2", self.spo2_ratio)?;
        Ok(())
    }

    /// 決まった単位で整数に丸めて、決まった順に入れる(docs/models/ventilator.md「状態のハッシュ」)
    pub fn hash_into(&self, h: &mut Fnv) {
        h.write_u64(self.compartments as u64);
        for &volume_l in self.volumes_l() {
            // 1 µL
            h.write_u64(round_i64(volume_l * 1e6) as u64);
        }
        // 0.01 cmH2O
        h.write_u64(round_i64(self.py_cmh2o * 100.0) as u64);
        // 1 µL/s
        h.write_u64(round_i64(self.q_in_lps * 1e6) as u64);
        // 0.01 cmH2O 相当
        h.write_u64(round_i64(self.pc_integral_cmh2o * 100.0) as u64);
        // 0.0001
        h.write_u64(round_i64(self.drive * 1e4) as u64);
        // 0.01 cmH2O
        h.write_u64(round_i64(self.pk_cmh2o * 100.0) as u64);
        h.write_u64(round_i64(self.pexp_term_cmh2o * 100.0) as u64);
        // 0.01 mmHg
        h.write_u64(round_i64(self.paco2d_mmhg * 100.0) as u64);
        // 0.0001
        h.write_u64(round_i64(self.spo2_ratio * 1e4) as u64);
    }
}

/// 1 刻みの流量の平均(L/s)。`Sensed` を作るためと、テストの量の保存の確かめに使う
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct TickFlows {
    /// Y ピースの流量(患者へ向かう向きが正)。回路が外れている間は、弁から大気へ逃げる流量
    pub q_y_lps: f64,
    pub q_in_lps: f64,
    pub q_ex_lps: f64,
    pub q_lung_lps: f64,
    /// 回路のリーク(Y ピースの圧で漏れる。外へ出る向きが正)
    pub q_leak_lps: f64,
    /// カフ漏れ(気管の圧で漏れる。外へ出る向きが正)
    pub q_cuff_lps: f64,
}

/// 整数の測定値。相の切り替え・測定・打ち切りは、これと整数の時刻だけで決める
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize)]
pub struct Sensed {
    /// Y ピースの圧(0.01 cmH2O。刻みの終わりの値)
    pub py_ccm: i32,
    /// Y ピースの流量(mL/min。患者へ向かう向きが正。刻みの平均)
    pub q_y_mlpm: i32,
    /// 吸気弁の流量(mL/min。刻みの平均)
    pub q_in_mlpm: i32,
    /// 呼気弁の流量(mL/min。刻みの平均)
    pub q_ex_mlpm: i32,
    /// 肺に出入りする流量(mL/min。区画の合計。吸気で正。刻みの平均)
    pub q_lung_mlpm: i32,
}

impl Sensed {
    /// 浮動小数の状態から整数の測定値を作る。有限でない値・整数に収まらない値はエラーにする
    pub fn measure(state: &Continuous, flows: &TickFlows) -> Result<Self, SimError> {
        state.check_finite()?;
        let flow = |name: &str, lps: f64| -> Result<i32, SimError> {
            check_finite(name, lps)?;
            i32::try_from(lps_to_mlpm(lps))
                .map_err(|_| SimError::Numeric(format!("{name} が大きすぎます")))
        };
        Ok(Sensed {
            py_ccm: round_i32("Y ピースの圧", state.py_cmh2o * 100.0)?,
            q_y_mlpm: flow("Y ピースの流量", flows.q_y_lps)?,
            q_in_mlpm: flow("吸気弁の流量", flows.q_in_lps)?,
            q_ex_mlpm: flow("呼気弁の流量", flows.q_ex_lps)?,
            q_lung_mlpm: flow("肺に出入りする流量", flows.q_lung_lps)?,
        })
    }
}

/// 患者と回路の係数(症例から決まる)と、力学の側の整数の状態
#[derive(Clone, Debug)]
pub struct Plant {
    pub lung: Lung,
    pub tube: Tube,
    /// 回路のコンプライアンス `Cc`(L/cmH2O)
    pub cc_lpc: f64,
    /// 呼気の枝と呼気弁を合わせた抵抗 `Rexv`(cmH2O/(L/s))
    pub rexv_cpls: f64,
    /// 回路のリーク(Y ピースの圧で漏れる)。症例に書いたときだけ。途中の出来事は、ここを差し替える
    pub circuit_leak: Option<Leak>,
    /// カフ漏れ(気管の圧で漏れる)。症例に書いたときだけ。途中の出来事は、ここを差し替える
    pub cuff_leak: Option<Leak>,
    /// 吸気弁の遅れの、小さい刻みあたりの割合
    valve_factor: f64,
    /// 区画の吸気の気道抵抗の並列(cmH2O/(L/s))。半陰の傾きに、チューブと直列で入れる
    rlung_cpls: f64,
    /// 呼気の始まりの刻み(流量の頭打ちの尖り)
    exp_onset: ExpOnset,
    /// 回路が外れている(Y ピースの圧を 0 に固定する)
    disconnected: bool,
}

impl Plant {
    /// 検査を通った症例から作る
    pub fn from_scenario(scenario: &Scenario) -> Self {
        let to_i32 = |value: u32| i32::try_from(value).unwrap_or(i32::MAX);
        let tube = &scenario.tube;
        let lung = Lung::from_scenario(scenario);
        Plant {
            rlung_cpls: lung.parallel_rin_cpls(),
            lung,
            tube: Tube::new(
                dmm_to_mm(to_i32(tube.id_dmm)),
                dmm_to_mm(to_i32(tube.deff_dmm())),
                cres_to_cpls(to_i32(tube.humidifier.rhme_cres())),
            ),
            cc_lpc: ulpc_to_lpc(to_i32(scenario.circuit.cc_ulpc)),
            rexv_cpls: cres_to_cpls(to_i32(scenario.circuit.rexv_cres)),
            circuit_leak: scenario
                .circuit
                .leak
                .map(|leak| Leak::new(leak.k_clpm, leak.n_centi)),
            cuff_leak: tube
                .cuff_leak
                .map(|leak| Leak::new(leak.k_clpm, leak.n_centi)),
            valve_factor: lag_factor(DT_S),
            exp_onset: ExpOnset::default(),
            disconnected: false,
        }
    }

    /// 回路が外れている状態に入る(気管吸引・回路外れの出来事)。`Py` を 0(大気)に固定する。
    /// 弁の流量は大気へ逃げ、患者は大気とチューブでつながる
    pub fn disconnect(&mut self) {
        self.disconnected = true;
    }

    /// 回路をつなぎ直す。`Py` は 0 から、弁の流量で上がっていく
    pub fn reconnect(&mut self) {
        self.disconnected = false;
    }

    pub fn is_disconnected(&self) -> bool {
        self.disconnected
    }

    /// この刻みの整数の測定値を見て、呼気の始まりを決める(次の刻みから効く)
    pub fn observe(&mut self, tick: u64, sensed: &Sensed) {
        self.exp_onset.observe(tick, sensed.q_lung_mlpm);
    }

    pub fn hash_into(&self, h: &mut Fnv) {
        self.exp_onset.hash_into(h);
        h.write_bool(self.disconnected);
    }

    /// 始めの状態: 気道内圧 `paw_cmh2o`(PEEP)で流量が無く、釣り合っている
    pub fn initial(&self, paw_cmh2o: f64) -> Continuous {
        let mut v_l = [0.0; MAX_COMPARTMENTS];
        for (volume_l, compartment) in v_l.iter_mut().zip(&self.lung.compartments) {
            *volume_l = compartment.static_volume_l(paw_cmh2o);
        }
        Continuous {
            compartments: self.lung.compartments.len(),
            v_l,
            py_cmh2o: paw_cmh2o,
            q_in_lps: 0.0,
            pc_integral_cmh2o: 0.0,
            drive: 0.0,
            pk_cmh2o: 0.0,
            pexp_term_cmh2o: 0.0,
            paco2d_mmhg: 0.0,
            spo2_ratio: 0.0,
        }
    }

    /// 1 刻み(1 ms)進める。`tick` はこの刻み、`pmus_cmh2o` は吸気筋の圧(吸気で正)
    pub fn advance(
        &self,
        tick: u64,
        state: &mut Continuous,
        valves: &ValveCommand,
        pmus_cmh2o: f64,
    ) -> TickFlows {
        let count = state.compartments;
        let mut sum = TickFlows::default();
        // 呼気の始めの尖りの割合は、1 刻みに 1 回だけ計算する(刻みの中では動かさない)
        let spike = self.exp_onset.spike(tick);
        if self.disconnected {
            state.py_cmh2o = 0.0;
        }
        for _ in 0..SUBSTEPS {
            state.q_in_lps = insp_valve_step(state.q_in_lps, valves.insp_lps, self.valve_factor);

            // 区画の肺胞内圧(この小さい刻みの間は動かさない)
            let mut branches = [Branch {
                palv_cmh2o: 0.0,
                airway: self.lung.compartments[0].airway,
                qlim_lps: None,
            }; MAX_COMPARTMENTS];
            let compartments = self.lung.compartments.iter().zip(state.v_l);
            for (branch, (compartment, volume_l)) in branches.iter_mut().zip(compartments) {
                *branch = Branch {
                    palv_cmh2o: compartment.palv_cmh2o(volume_l, pmus_cmh2o),
                    airway: compartment.airway,
                    qlim_lps: compartment
                        .flow_limit
                        .map(|limit| limit.qlim_lps(volume_l, spike)),
                };
            }
            let trachea = solve(
                state.py_cmh2o,
                &self.tube,
                &branches[..count],
                self.cuff_leak.as_ref(),
            );

            let (q_y_lps, q_ex_lps, q_leak_lps) = if self.disconnected {
                // 回路が外れている: `Py` は 0 のまま。弁の流量は、全部が大気へ逃げる(呼気弁へは戻らない)。
                // 機械の側の Y ピースの流量は、この逃げる流量(患者の流量ではない)
                (state.q_in_lps, 0.0, 0.0)
            } else {
                // Y ピースの圧(半陰)。F はいまの Py での正味の流量、G は Py についての傾きの見積もり
                let (q_ex_lps, g_ex) = valves
                    .exp_valve
                    .flow_and_slope(state.py_cmh2o, self.rexv_cpls);
                let (q_leak_lps, g_leak) = match &self.circuit_leak {
                    Some(leak) => (
                        leak.flow_lps(state.py_cmh2o),
                        leak.slope_lps_per_cmh2o(state.py_cmh2o),
                    ),
                    None => (0.0, 0.0),
                };
                let f_lps = state.q_in_lps - q_ex_lps - q_leak_lps - trachea.q_y_lps;
                let g_patient = match &self.cuff_leak {
                    // カフ漏れは、チューブの先で肺の側と並列。漏れの傾きの分だけ、患者の側の傾きが大きくなる
                    Some(leak) => self.tube.conductance_with_shunt(
                        trachea.q_y_lps,
                        self.rlung_cpls,
                        leak.slope_lps_per_cmh2o(trachea.ptr_cmh2o),
                    ),
                    None => self
                        .tube
                        .conductance_in_series(trachea.q_y_lps, self.rlung_cpls),
                };
                let g = g_ex + g_patient + g_leak;
                state.py_cmh2o = step_py(state.py_cmh2o, f_lps, g, self.cc_lpc, DT_S);
                (trachea.q_y_lps, q_ex_lps, q_leak_lps)
            };

            // 区画の量(陽)。使わない区画の流量は 0
            let mut q_lung_lps = 0.0;
            for (volume_l, q_lps) in state.v_l.iter_mut().zip(trachea.q_lps) {
                *volume_l += q_lps * DT_S;
                q_lung_lps += q_lps;
            }

            sum.q_y_lps += q_y_lps;
            sum.q_in_lps += state.q_in_lps;
            sum.q_ex_lps += q_ex_lps;
            sum.q_lung_lps += q_lung_lps;
            sum.q_leak_lps += q_leak_lps;
            sum.q_cuff_lps += trachea.q_cuff_lps;
        }
        let n = f64::from(SUBSTEPS);
        TickFlows {
            q_y_lps: sum.q_y_lps / n,
            q_in_lps: sum.q_in_lps / n,
            q_ex_lps: sum.q_ex_lps / n,
            q_lung_lps: sum.q_lung_lps / n,
            q_leak_lps: sum.q_leak_lps / n,
            q_cuff_lps: sum.q_cuff_lps / n,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn state() -> Continuous {
        Continuous {
            compartments: 1,
            v_l: [0.25, 0.0],
            py_cmh2o: 5.0,
            q_in_lps: 0.1,
            pc_integral_cmh2o: 0.0,
            drive: 1.0,
            pk_cmh2o: 8.0,
            pexp_term_cmh2o: 0.0,
            paco2d_mmhg: 40.0,
            spo2_ratio: 0.97,
        }
    }

    #[test]
    fn sensed_rounds_to_integer_units() {
        let flows = TickFlows {
            q_y_lps: 0.5,
            q_in_lps: 0.5004,
            q_ex_lps: 0.0,
            q_lung_lps: -0.25,
            ..TickFlows::default()
        };
        let sensed = Sensed::measure(&state(), &flows);
        assert_eq!(
            sensed,
            Ok(Sensed {
                py_ccm: 500,
                q_y_mlpm: 30_000,
                q_in_mlpm: 30_024,
                q_ex_mlpm: 0,
                q_lung_mlpm: -15_000,
            })
        );
    }

    /// 有限でない値は、黙って丸めずにエラーにする
    #[test]
    fn non_finite_state_is_an_error() {
        let flows = TickFlows::default();
        let mut bad = state();
        bad.py_cmh2o = f64::NAN;
        assert!(matches!(
            Sensed::measure(&bad, &flows),
            Err(SimError::Numeric(_))
        ));
        let mut bad = state();
        bad.v_l[0] = f64::INFINITY;
        assert!(matches!(
            Sensed::measure(&bad, &flows),
            Err(SimError::Numeric(_))
        ));
        let bad_flow = TickFlows {
            q_y_lps: f64::NAN,
            ..flows
        };
        assert!(matches!(
            Sensed::measure(&state(), &bad_flow),
            Err(SimError::Numeric(_))
        ));
    }

    /// ハッシュは丸めた値で決まる(丸めの単位より小さい違いは同じ・大きい違いは別)
    #[test]
    fn hash_uses_rounded_values() {
        let hash = |s: &Continuous| {
            let mut h = Fnv::default();
            s.hash_into(&mut h);
            h.finish()
        };
        let base = state();
        let mut tiny = state();
        tiny.v_l[0] += 1e-9;
        tiny.py_cmh2o += 1e-6;
        assert_eq!(hash(&base), hash(&tiny));
        let mut moved = state();
        moved.v_l[0] += 2e-6;
        assert_ne!(hash(&base), hash(&moved));
        let mut pressure = state();
        pressure.py_cmh2o += 0.02;
        assert_ne!(hash(&base), hash(&pressure));
        // 吸気努力と駆動の連続量も入る
        let mut drive = state();
        drive.drive += 0.0002;
        assert_ne!(hash(&base), hash(&drive));
        let mut strength = state();
        strength.pk_cmh2o += 0.02;
        assert_ne!(hash(&base), hash(&strength));
        let mut expiratory = state();
        expiratory.pexp_term_cmh2o += 0.02;
        assert_ne!(hash(&base), hash(&expiratory));
        let mut co2 = state();
        co2.paco2d_mmhg += 0.02;
        assert_ne!(hash(&base), hash(&co2));
        let mut spo2 = state();
        spo2.spo2_ratio -= 0.0002;
        assert_ne!(hash(&base), hash(&spo2));
    }
}
