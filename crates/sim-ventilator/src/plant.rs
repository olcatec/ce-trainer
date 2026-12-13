//! 連続量の力学(患者と回路)。1 刻み(1 ms)を決まった回数(4 回 = 0.25 ms)に分けて解く。
//!
//! - 連続量の状態(f64)は `Continuous` の 1 つにまとめる。状態のハッシュには、決まった単位で整数に丸めて入れる。
//! - 判定に使う値は、毎刻み `Sensed`(整数の測定値)に丸めて渡す。機械は `Sensed` と整数の時刻だけを見る。
//!
//! 小さい刻みの中の順番: 吸気弁の遅れ → 肺胞内圧と呼気の流量の頭打ち → 気管の圧 `Ptr` の解 → Y ピースの圧(半陰)→
//! 区画の量と胸腔の空気の量(陽)。
//!
//! 力学の側が持つ整数の状態は、呼気の始まりの刻み(流量の頭打ちの尖りの `t_e`。整数の測定値で決める)と、
//! 回路が外れているか・Y ピースをふさいでいるか。どれも状態のハッシュに入れる(`Plant::hash_into`)。
//!
//! 途中の出来事と機器の外の操作は、`Modifiers`(整数)で受け取り、変わったときだけ係数を作り直す(`Plant::apply`)。
//! 症例のままの値(`base_lung` など)は変えない。
//!
//! NPPV(マスク)は、チューブの代わりに上気道の線形の抵抗を置き、Y ピース(マスク)の圧で呼気ポート(意図的リーク)と
//! マスクの縁(意図しないリーク)から漏らす。呼気弁は閉じたままで、吸気弁の流量(送気)は負(逆流)にもなる。

use serde::Serialize;

use crate::circuit::leak::Leak;
use crate::circuit::solve::{Branch, solve, step_py};
use crate::circuit::tube::Tube;
use crate::error::SimError;
use crate::hash::Fnv;
use crate::lung::airway::ExpOnset;
use crate::lung::{Lung, MAX_COMPARTMENTS};
use crate::machine::valve::{ValveCommand, insp_valve_step, lag_factor};
use crate::modifiers::{Modifiers, Wobble};
use crate::scenario::{LeakConfig, Scenario};
use crate::units::{
    check_finite, cres_to_cpls, dmm_to_mm, lps_to_mlpm, mlpm_to_lps, round_i32, round_i64,
    ulpc_to_lpc,
};

/// 1 刻みを分ける数。固定(収束の具合で変えない)
pub const SUBSTEPS: u32 = 4;
/// 小さい刻み(秒)
pub const DT_S: f64 = 0.001 / SUBSTEPS as f64;
/// 痰の揺れが、いっぱいの振幅になる流量(L/s)。これより小さい流量では、流量に比例して小さくなる
const SPUTUM_FULL_FLOW_LPS: f64 = 0.25;
/// Y ピースをふさいでいる間の「チューブ」: 抵抗を非常に大きくして、Y ピースから先へ流れないようにする
/// (気管の圧の解き方を変えずに済む。100 cmH2O の差で 1e-7 L/s)
const BLOCKED: Tube = Tube {
    r1_cpls: 1e9,
    k2_cpls2: 0.0,
};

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
    /// 駆動が見る PaCO2 `PaCO2d`(mmHg)。準備の時間の間は症例の開始の値、その後はガス交換が写す
    pub paco2d_mmhg: f64,
    /// 駆動が見る SpO2(0〜1)。準備の時間の間は症例の開始の値、その後はガス交換が写す
    pub spo2_ratio: f64,
    /// 駆動が見る含気(区画の含気の重み付け平均。0〜1)。準備の時間の間は開始の値、その後はガス交換が写す
    pub aerated_ratio: f64,
    /// 胸腔にたまった空気の量 `Vpx_i`(L。区画ごと。気胸が無ければ 0)
    pub vpx_l: [f64; MAX_COMPARTMENTS],
    /// 気管の圧 `Ptr`(cmH2O)。前の小さい刻みの解(ニュートン法の出発点)
    pub ptr_cmh2o: f64,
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
        check_finite("駆動が見る含気", self.aerated_ratio)?;
        for &air_l in &self.vpx_l[..self.compartments] {
            check_finite("胸腔の空気の量", air_l)?;
        }
        check_finite("気管の圧", self.ptr_cmh2o)?;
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
        h.write_u64(round_i64(self.aerated_ratio * 1e4) as u64);
        for &air_l in &self.vpx_l[..self.compartments] {
            // 1 µL
            h.write_u64(round_i64(air_l * 1e6) as u64);
        }
        // 0.01 cmH2O
        h.write_u64(round_i64(self.ptr_cmh2o * 100.0) as u64);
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
    /// 回路のリーク(Y ピースの圧で漏れる。外へ出る向きが正)。NPPV の呼気ポートとマスクの縁は入れない
    pub q_leak_lps: f64,
    /// NPPV の呼気ポート(意図的リーク)とマスクの縁(意図しないリーク)。外へ出る向きが正
    pub q_port_lps: f64,
    pub q_mask_lps: f64,
    /// カフ漏れ(気管の圧で漏れる。外へ出る向きが正)
    pub q_cuff_lps: f64,
    /// 回路の水・痰の揺れ(流量の源。回路へ入る向きが正)
    pub q_w_lps: f64,
    /// 肺から胸腔へ漏れる流量(気胸。区画の合計)
    pub q_px_lps: f64,
    /// 区画ごとの、気管から区画への流量(吸気で正)。使わない区画は 0
    pub q_comp_lps: [f64; MAX_COMPARTMENTS],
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

/// 流量の揺れの係数(f64 に直したもの)
#[derive(Clone, Copy, Debug, PartialEq)]
struct Wave {
    amp_lps: f64,
    /// 周波数(Hz)
    freq_hz: f64,
    /// 位相(周期の割合。0〜1)
    phase: f64,
}

impl Wave {
    fn new(wobble: Wobble) -> Self {
        Wave {
            amp_lps: mlpm_to_lps(i32::try_from(wobble.amp_mlpm).unwrap_or(i32::MAX)),
            freq_hz: f64::from(wobble.freq_dhz) / 10.0,
            phase: f64::from(wobble.phase_permil) / 1000.0,
        }
    }

    /// 回路の水: `A · sin(2π · f · t + φ)`
    fn sine_lps(&self, t_s: f64) -> f64 {
        self.amp_lps * libm::sin(2.0 * std::f64::consts::PI * (self.freq_hz * t_s + self.phase))
    }

    /// 痰: `A · 三角波(f · t) · min(1, |q| / 0.25 L/s)`。三角波は −1〜1
    fn triangle_lps(&self, t_s: f64, q_lps: f64) -> f64 {
        let cycles = self.freq_hz * t_s + self.phase;
        let fraction = cycles - libm::floor(cycles);
        let triangle = 4.0 * (fraction - 0.5).abs() - 1.0;
        self.amp_lps * triangle * (q_lps.abs() / SPUTUM_FULL_FLOW_LPS).min(1.0)
    }
}

fn leak_of(config: Option<LeakConfig>) -> Option<Leak> {
    config.map(|leak| Leak::new(leak.k_clpm, leak.n_centi))
}

/// 患者と回路の係数(症例と、途中の出来事・機器の外の操作から決まる)と、力学の側の整数の状態
#[derive(Clone, Debug)]
pub struct Plant {
    /// 症例のままの肺(出来事で変えない)
    base_lung: Lung,
    /// いま効いている肺(出来事の倍率を掛けたもの)
    pub lung: Lung,
    /// 気管チューブの内径(mm)。テスト肺(チューブが無い)は無い
    tube_id_mm: Option<f64>,
    pub tube: Tube,
    /// 回路のコンプライアンス `Cc`(L/cmH2O)
    pub cc_lpc: f64,
    /// 呼気の枝と呼気弁を合わせた抵抗 `Rexv`(cmH2O/(L/s))
    pub rexv_cpls: f64,
    /// 回路のリーク(Y ピースの圧で漏れる)
    pub circuit_leak: Option<Leak>,
    /// カフ漏れ(気管の圧で漏れる)
    pub cuff_leak: Option<Leak>,
    /// NPPV の呼気ポート(症例の値。出来事で変わらない)とマスクの縁のリーク
    pub port_leak: Option<Leak>,
    pub mask_leak: Option<Leak>,
    /// 吸気弁の遅れの、小さい刻みあたりの割合
    valve_factor: f64,
    /// 区画の吸気の気道抵抗の並列(cmH2O/(L/s))。半陰の傾きに、チューブと直列で入れる
    rlung_cpls: f64,
    /// 呼気の始まりの刻み(流量の頭打ちの尖り)
    exp_onset: ExpOnset,
    /// いま効いている出来事と操作の値
    applied: Modifiers,
    /// 区画ごとの、肺から胸腔へ漏れる係数 `gpx`(L/s/cmH2O)
    gpx_lps_per_cmh2o: [f64; MAX_COMPARTMENTS],
    /// 気胸の漏れがある(どれかの `gpx` が 0 でない)
    leaking_to_pleura: bool,
    water: Option<Wave>,
    sputum: Option<Wave>,
}

impl Plant {
    /// 検査を通った症例から作る
    pub fn from_scenario(scenario: &Scenario) -> Self {
        let to_i32 = |value: u32| i32::try_from(value).unwrap_or(i32::MAX);
        let lung = Lung::from_scenario(scenario);
        let mut plant = Plant {
            rlung_cpls: 0.0,
            base_lung: lung.clone(),
            lung,
            tube_id_mm: scenario
                .tube
                .as_ref()
                .map(|tube| dmm_to_mm(to_i32(tube.id_dmm))),
            // テスト肺は、Y ピースに直接つなぐ(チューブの抵抗が無い)。NPPV は上気道の線形の抵抗
            tube: Tube {
                r1_cpls: scenario
                    .mask
                    .as_ref()
                    .map_or(0.0, |mask| cres_to_cpls(to_i32(mask.upper_airway_cres))),
                k2_cpls2: 0.0,
            },
            cc_lpc: ulpc_to_lpc(to_i32(scenario.circuit.cc_ulpc)),
            rexv_cpls: 0.0,
            circuit_leak: None,
            cuff_leak: None,
            // 呼気ポートは、症例に書いた曲線か、機械の設定のマスクの種類の曲線
            port_leak: scenario.mask.as_ref().map(|mask| {
                let (k_centi, n_centi) = mask.port.map_or_else(
                    || scenario.initial_mask_type().port_curve(),
                    |port| (port.k_clpm, port.n_centi),
                );
                Leak::new(k_centi, n_centi)
            }),
            mask_leak: None,
            valve_factor: lag_factor(DT_S),
            exp_onset: ExpOnset::default(),
            applied: Modifiers::base(scenario),
            gpx_lps_per_cmh2o: [0.0; MAX_COMPARTMENTS],
            leaking_to_pleura: false,
            water: None,
            sputum: None,
        };
        plant.apply(&Modifiers::base(scenario));
        plant
    }

    /// 出来事と操作の値から、係数を作り直す。値が変わったときだけ呼ぶ
    pub fn apply(&mut self, m: &Modifiers) {
        let to_i32 = |value: u32| i32::try_from(value).unwrap_or(i32::MAX);
        self.lung = self.base_lung.modified(m);
        self.rlung_cpls = self.lung.parallel_rin_cpls();
        if let Some(id_mm) = self.tube_id_mm {
            self.tube = Tube::new(
                id_mm,
                f64::from(m.deff_um) / 1000.0,
                cres_to_cpls(to_i32(m.rhme_cres)),
            );
        }
        self.rexv_cpls = cres_to_cpls(to_i32(m.rexv_cres));
        self.circuit_leak = leak_of(m.circuit_leak);
        self.cuff_leak = leak_of(m.cuff_leak);
        self.mask_leak = leak_of(m.mask_leak);
        for (gpx, &ul) in self.gpx_lps_per_cmh2o.iter_mut().zip(&m.gpx_ul_per_s_cmh2o) {
            *gpx = f64::from(ul) * 1e-6;
        }
        self.leaking_to_pleura = m.gpx_ul_per_s_cmh2o.iter().any(|&ul| ul > 0);
        self.water = m.water.map(Wave::new);
        self.sputum = m.sputum.map(Wave::new);
        self.applied = *m;
    }

    /// いま効いている出来事と操作の値
    pub fn applied(&self) -> &Modifiers {
        &self.applied
    }

    /// 回路が外れている(気管吸引・回路外れの出来事・始業点検で外した)。`Py` を 0(大気)に固定する。
    /// 弁の流量は大気へ逃げ、患者は大気とチューブでつながる
    pub fn is_disconnected(&self) -> bool {
        self.applied.disconnected
    }

    /// この刻みの整数の測定値を見て、呼気の始まりを決める(次の刻みから効く)
    pub fn observe(&mut self, tick: u64, sensed: &Sensed) {
        self.exp_onset.observe(tick, sensed.q_lung_mlpm);
    }

    pub fn hash_into(&self, h: &mut Fnv) {
        self.exp_onset.hash_into(h);
        h.write_bool(self.applied.disconnected);
        h.write_bool(self.applied.y_occluded);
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
            aerated_ratio: 1.0,
            vpx_l: [0.0; MAX_COMPARTMENTS],
            ptr_cmh2o: paw_cmh2o,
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
        let disconnected = self.applied.disconnected;
        if disconnected {
            state.py_cmh2o = 0.0;
        }
        let tube = if self.applied.y_occluded {
            &BLOCKED
        } else {
            &self.tube
        };
        // 気胸: 胸腔に空気があるか、漏れているときだけ、胸腔内圧の上がりを計算する
        let pleural = self.leaking_to_pleura || state.vpx_l.iter().any(|&air_l| air_l != 0.0);
        let wobbling = self.water.is_some() || self.sputum.is_some();
        for substep in 0..SUBSTEPS {
            state.q_in_lps = insp_valve_step(state.q_in_lps, valves.insp_lps, self.valve_factor);

            // 区画の肺胞内圧(この小さい刻みの間は動かさない)。気胸の分は、吸気筋の圧から引いて渡す
            let extra_cmh2o = if pleural {
                self.lung.pleural_extra_cmh2o(&state.v_l, &state.vpx_l)
            } else {
                [0.0; MAX_COMPARTMENTS]
            };
            let mut branches = [Branch {
                palv_cmh2o: 0.0,
                airway: self.lung.compartments[0].airway,
                qlim_lps: None,
            }; MAX_COMPARTMENTS];
            let compartments = self.lung.compartments.iter().zip(state.v_l);
            for ((branch, (compartment, volume_l)), extra) in
                branches.iter_mut().zip(compartments).zip(extra_cmh2o)
            {
                *branch = Branch {
                    palv_cmh2o: compartment.palv_cmh2o(volume_l, pmus_cmh2o - extra),
                    airway: compartment.airway,
                    qlim_lps: compartment
                        .flow_limit
                        .map(|limit| limit.qlim_lps(volume_l, spike)),
                };
            }
            let trachea = solve(
                state.py_cmh2o,
                tube,
                &branches[..count],
                self.cuff_leak.as_ref(),
                state.ptr_cmh2o,
            );
            state.ptr_cmh2o = trachea.ptr_cmh2o;

            // 回路の水・痰の揺れ(流量の源)
            let q_w_lps = if wobbling && !disconnected {
                let t_s = (tick as f64 + f64::from(substep) / f64::from(SUBSTEPS)) * 0.001;
                self.water.map_or(0.0, |wave| wave.sine_lps(t_s))
                    + self
                        .sputum
                        .map_or(0.0, |wave| wave.triangle_lps(t_s, trachea.q_y_lps))
            } else {
                0.0
            };

            let (q_y_lps, q_ex_lps, q_leak_lps, q_port_lps, q_mask_lps) = if disconnected {
                // 回路が外れている: `Py` は 0 のまま。弁の流量は、全部が大気へ逃げる(呼気弁へは戻らない)。
                // 機械の側の Y ピースの流量は、この逃げる流量(患者の流量ではない)
                (state.q_in_lps, 0.0, 0.0, 0.0, 0.0)
            } else {
                // Y ピースの圧(半陰)。F はいまの Py での正味の流量、G は Py についての傾きの見積もり
                let py_before_cmh2o = state.py_cmh2o;
                let (q_ex_lps, g_ex) = valves
                    .exp_valve
                    .flow_and_slope(py_before_cmh2o, self.rexv_cpls);
                let at_py = |leak: &Option<Leak>| match leak {
                    Some(leak) => leak.flow_and_slope_lps(py_before_cmh2o),
                    None => (0.0, 0.0),
                };
                let (q_leak_lps, g_leak) = at_py(&self.circuit_leak);
                let (q_port_lps, g_port) = at_py(&self.port_leak);
                let (q_mask_lps, g_mask) = at_py(&self.mask_leak);
                let f_lps = state.q_in_lps
                    - q_ex_lps
                    - q_leak_lps
                    - q_port_lps
                    - q_mask_lps
                    - trachea.q_y_lps
                    + q_w_lps;
                let g_patient = match &self.cuff_leak {
                    // カフ漏れは、チューブの先で肺の側と並列。漏れの傾きの分だけ、患者の側の傾きが大きくなる
                    Some(leak) => tube.conductance_with_shunt(
                        trachea.q_y_lps,
                        self.rlung_cpls,
                        leak.slope_lps_per_cmh2o(trachea.ptr_cmh2o),
                    ),
                    None => tube.conductance_in_series(trachea.q_y_lps, self.rlung_cpls),
                };
                let g = g_ex + g_patient + g_leak + g_port + g_mask;
                state.py_cmh2o = step_py(py_before_cmh2o, f_lps, g, self.cc_lpc, DT_S);
                // 記録する呼気弁とリークの流量は、進めた後の `Py` での値(半陰の刻みが使った 1 次の見積もり)。
                // 刻みの始めの `Py` での値を記録すると、圧が下がる間の呼気弁の流量を多く数えすぎて、
                // 「吸気弁 − 呼気弁 − Y ピース」の積分が 1 呼吸に 1〜2 mL 合わない
                let moved_cmh2o = state.py_cmh2o - py_before_cmh2o;
                (
                    trachea.q_y_lps,
                    (q_ex_lps + g_ex * moved_cmh2o).max(0.0),
                    q_leak_lps + g_leak * moved_cmh2o,
                    q_port_lps + g_port * moved_cmh2o,
                    q_mask_lps + g_mask * moved_cmh2o,
                )
            };

            // 区画の量(陽)。使わない区画の流量は 0。気胸の側は、胸腔へ漏れた分を区画の量から引く
            let mut q_lung_lps = 0.0;
            let flows = trachea.q_lps.iter().zip(&mut sum.q_comp_lps);
            for (index, (volume_l, (&q_lps, q_sum))) in state.v_l.iter_mut().zip(flows).enumerate()
            {
                let gpx = self.gpx_lps_per_cmh2o[index];
                let mut gain_lps = q_lps;
                if gpx > 0.0 && index < count {
                    // 肺胞内圧 − 胸腔内圧 = 経肺圧。一方向(肺から胸腔へ)
                    let pl_cmh2o = self.lung.compartments[index].pl_cmh2o(*volume_l);
                    let to_pleura_lps = gpx * pl_cmh2o.max(0.0);
                    state.vpx_l[index] += to_pleura_lps * DT_S;
                    gain_lps -= to_pleura_lps;
                    sum.q_px_lps += to_pleura_lps;
                }
                *volume_l += gain_lps * DT_S;
                q_lung_lps += q_lps;
                *q_sum += q_lps;
            }

            sum.q_y_lps += q_y_lps;
            sum.q_in_lps += state.q_in_lps;
            sum.q_ex_lps += q_ex_lps;
            sum.q_lung_lps += q_lung_lps;
            sum.q_leak_lps += q_leak_lps;
            sum.q_port_lps += q_port_lps;
            sum.q_mask_lps += q_mask_lps;
            sum.q_cuff_lps += trachea.q_cuff_lps;
            sum.q_w_lps += q_w_lps;
        }
        let n = f64::from(SUBSTEPS);
        TickFlows {
            q_y_lps: sum.q_y_lps / n,
            q_in_lps: sum.q_in_lps / n,
            q_ex_lps: sum.q_ex_lps / n,
            q_lung_lps: sum.q_lung_lps / n,
            q_leak_lps: sum.q_leak_lps / n,
            q_port_lps: sum.q_port_lps / n,
            q_mask_lps: sum.q_mask_lps / n,
            q_cuff_lps: sum.q_cuff_lps / n,
            q_w_lps: sum.q_w_lps / n,
            q_px_lps: sum.q_px_lps / n,
            q_comp_lps: [sum.q_comp_lps[0] / n, sum.q_comp_lps[1] / n],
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
            aerated_ratio: 1.0,
            vpx_l: [0.0; MAX_COMPARTMENTS],
            ptr_cmh2o: 5.0,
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
