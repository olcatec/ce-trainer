//! ガス交換(CO2・酸素・pH)と循環(簡易)。docs/models/ventilator.md「ガス交換」「循環(簡易)」。
//!
//! 1 刻みに 1 回、力学の後に呼ぶ(`Gas::step`)。機械の相ではなく、肺に出入りする流量 `qL` で計算する。
//!
//! - 直列の死腔: 混ざらない 1 本の管。状態は管の中の新しい気体の量 `p`(0〜`VD`)。吸気で増え(古い気体が先に肺へ戻る)、
//!   呼気で減る(新しい気体が先に出る)。呼気で管を出切った後の流量 × (1 − 肺胞死腔の割合) が、有効な換気の流量 `qA`。
//! - CO2: 2 つのため `K1·dP1/dt = G·(P2 − P1) − P1·qA/863`・`K2·dP2/dt = V̇CO2 − G·(P2 − P1)`。
//!   動脈血の PaCO2 は `P1` の 10 秒の遅れ、駆動が見る PaCO2 は、さらに 30 秒の遅れ。
//! - 酸素: `(Vgas/863)·dPAO2/dt = qA·(PIO2 − PAO2)/863 − V̇O2`。肺毛細血管の式には 10 秒の遅れの PAO2 を入れる。
//!   シャント・血流の割り直し・混合静脈血・PaO2 の二分法は `oxygen`。SpO2 は SaO2 の 20 秒の遅れ。
//! - 呼吸の区切りは、肺の流量の向きの反転(測定値 `q_lung_mlpm` が −1 L/min 以下で呼気、+1 L/min 以上で吸気に入る)。
//!   呼気から吸気へ移るとき、その呼気の量が 30 mL 以上なら、カプノグラムの値を EtCO2 にし、呼気終末の経肺圧から
//!   開き `a` の目標を決める。吸気から呼気へ移るとき、吸気の量が 30 mL 以上なら、過膨張の度合い `od` を 1/4 寄せる。
//!   呼気が 10 秒を越えて続く間は、1 秒ごとに、その時の経肺圧で `a` の目標を決め直す(回路外れ・無呼吸)。
//!   30 秒、呼吸の区切りが無ければ、EtCO2 は 0(呼吸を検出しない)【独自】。
//! - SpO2・PaO2(含量の二分法)・血圧・胸腔内圧の 20 秒の遅れ・開き `a`・換気の有無 `v` は、10 刻みごとに計算する
//!   (時定数は 10 秒以上なので、10 ms ごとで足りる)。
//!
//! 準備の時間の間は、死腔の管・カプノグラム(仮の P1)・桶・`od`・`a` の目標だけを進め、CO2・酸素・遅れ・循環は止める。
//! 終わりに、最後の 60 秒の有効な換気の量から落ち着いた状態(`P1 = 863·V̇CO2/V̇A` ほか)を作り、開き・換気の有無を目標に、
//! 胸腔内圧の遅れを最後の 20 秒の平均に合わせる(これが循環の基準)。準備の時間の長さは症例で変わる(60〜180 秒)ので、
//! 胸腔内圧は直近 20 秒ぶんの値を残しておき、終わった刻みから数える。
//!
//! 終えたときの先読みだけは、代表の区間の集計(`window`)と、ゆっくり動く量だけの大きな刻み(`Gas::advance_slow`)を使う。
//!
//! 浮動小数の状態は `GasState` だけ(状態のハッシュに丸めて入れる)。そのほかの状態は整数。

pub mod acid_base;
pub mod circulation;
pub mod oxygen;
pub mod window;

use std::collections::VecDeque;

use crate::error::SimError;
use crate::hash::Fnv;
use crate::lung::{Lung, MAX_COMPARTMENTS};
use crate::plant::Continuous;
use crate::scenario::{Humidifier, PatientKind, SHUNT_FIXED_DEFAULT_PCT, Scenario};
use crate::units::{check_finite, round_i64};
use circulation::CirculationParams;
use oxygen::{ArterialO2, SHUNT_MAX};

/// BTPS と STPD の換算の定数(mmHg)
pub const K_863: f64 = 863.0;
/// 吸気の酸素の分圧の係数(760 − 47 mmHg)
pub const DRY_MMHG: f64 = 713.0;
/// 呼吸商
pub const RQ: f64 = 0.8;
/// CO2 のための容量(mL/mmHg)と、間の移り(mL/min/mmHg)
pub const K1_ML_PER_MMHG: f64 = 8.0;
pub const K2_ML_PER_MMHG: f64 = 52.0;
pub const G_MLPM_PER_MMHG: f64 = 33.0;
/// 1 刻み(分)
const TICK_MIN: f64 = 1.0 / 60_000.0;
/// 遅れの時定数(秒)
const PACO2_LAG_S: f64 = 10.0;
const PAO2_LAG_S: f64 = 10.0;
const DRIVE_LAG_S: f64 = 30.0;
const SPO2_LAG_S: f64 = 20.0;
const PPL_LAG_S: f64 = 20.0;
const OPEN_S: f64 = 120.0;
const CLOSE_S: f64 = 30.0;
const V_COLLAPSE_S: f64 = 300.0;
const V_RECOVER_S: f64 = 120.0;
/// SpO2・PaO2・血圧を計算する間隔(刻み)
pub const SLOW_INTERVAL_MS: u64 = 10;
/// 呼吸の区切りの流量(mL/min)
const BREATH_FLOW_MLPM: i32 = 1000;
/// 区切りに数える呼吸の量(µL)
const BREATH_MIN_UL: i64 = 30_000;
/// 呼気がこれより長く続いたら、1 秒ごとに開きの目標を決め直す(ms)
const LONG_EXHALE_MS: u64 = 10_000;
/// 呼吸の区切りがこれだけ無ければ、EtCO2 は 0(ms)
const ETCO2_TIMEOUT_MS: u64 = 30_000;
/// 換気の有無の桶(秒)と、落ち着いた後の PaCO2 の桶(秒)
const V_SECONDS: usize = 30;
const VA_SECONDS: usize = 60;
/// 換気の有無: 直近 30 秒に区画へ入った量が、取り分 × この量(µL)以上
const V_THRESHOLD_UL: f64 = 500_000.0;
/// 循環の基準: 準備の時間の最後のこの長さ(ms)の胸腔内圧の平均
const PPL_REF_MS: u64 = 20_000;
/// 落ち着いた状態を作るのに足りる肺胞換気量(mL/min)。これ未満(無呼吸で始まる症例)は、駆動の開始の PaCO2 を使う
const STEADY_MIN_VA_MLPM: f64 = 500.0;
/// 肺の中の気体の量の下限(mL。酸素の式の分母)
const VGAS_MIN_ML: f64 = 100.0;
/// 過膨張の度合い: 吸気の終わりごとに新しい値へ寄せる割合
const OD_STEP: f64 = 0.25;

/// 1 次遅れの、1 刻みあたりの寄せる割合
fn lag(interval_s: f64, tau_s: f64) -> f64 {
    1.0 - libm::exp(-interval_s / tau_s)
}

/// 区画のシャントと開きの係数
#[derive(Clone, Copy, Debug, PartialEq)]
struct ZoneParams {
    fixed: f64,
    recruitable: f64,
    /// 全部開く・全部つぶれる経肺圧(cmH2O)。開くのは書かなければ `PL0`、つぶれるのは書かなければ `s = 0`
    popen_cmh2o: Option<f64>,
    pclosed_cmh2o: Option<f64>,
}

/// 症例が決める係数
#[derive(Clone, Debug, PartialEq)]
pub struct GasParams {
    /// CO2 の産生量(mL/min STPD。出来事の倍率を掛ける前)
    pub vco2_mlpm: f64,
    /// 直列の死腔(L)= 解剖学的死腔 + 器械の死腔(人工鼻)
    pub vd_l: f64,
    pub vmix_l: f64,
    pub ad0: f64,
    pub hb_gdl: f64,
    pub hco3_40_mmol: f64,
    pub low_vq: f64,
    pub low_vq_m: f64,
    zones: Vec<ZoneParams>,
    pub circulation: CirculationParams,
    /// 準備の間のカプノグラムに使う仮の P1(駆動の開始の PaCO2。mmHg)
    pub start_paco2_mmhg: f64,
}

/// 浮動小数の状態(状態のハッシュに丸めて入れる)
#[derive(Clone, Debug, PartialEq)]
pub struct GasState {
    /// 死腔の管の中の新しい気体の量(L)
    pub fresh_l: f64,
    /// CO2 の 2 つのため(mmHg)
    pub p1_mmhg: f64,
    pub p2_mmhg: f64,
    /// 動脈血の PaCO2(P1 の 10 秒の遅れ。mmHg)
    pub paco2_mmhg: f64,
    /// 肺胞の酸素分圧と、その 10 秒の遅れ(mmHg)
    pub pao2_alv_mmhg: f64,
    pub pao2_lag_mmhg: f64,
    /// カプノグラム(mmHg)
    pub cap_mmhg: f64,
    /// 過膨張の度合い(0〜1)
    pub od: f64,
    /// 区画の開き・その目標・換気の有無(0〜1)
    pub a: [f64; MAX_COMPARTMENTS],
    pub a_target: [f64; MAX_COMPARTMENTS],
    pub v: [f64; MAX_COMPARTMENTS],
    /// 胸腔内圧の重み付け平均の 20 秒の遅れ(cmH2O)
    pub ppl_lag_cmh2o: f64,
    /// 駆動が見る PaCO2(PaCO2 の 30 秒の遅れ。mmHg)と SpO2(SaO2 の 20 秒の遅れ。0〜1)。
    /// 本体が `Continuous` の同じ名前の値へ写す(テストで駆動の入力を固定している間は写さない)
    pub paco2d_mmhg: f64,
    pub spo2_ratio: f64,
}

impl GasState {
    /// 浮動小数の状態がすべて有限か(NaN・無限大ならエラー。黙って続けない)
    pub fn check_finite(&self) -> Result<(), SimError> {
        check_finite("死腔の管の新しい気体の量", self.fresh_l)?;
        check_finite("CO2 のため P1", self.p1_mmhg)?;
        check_finite("CO2 のため P2", self.p2_mmhg)?;
        check_finite("PaCO2", self.paco2_mmhg)?;
        check_finite("肺胞の酸素分圧", self.pao2_alv_mmhg)?;
        check_finite("肺胞の酸素分圧の遅れ", self.pao2_lag_mmhg)?;
        check_finite("カプノグラム", self.cap_mmhg)?;
        check_finite("過膨張の度合い", self.od)?;
        for ((&a, &a_target), &v) in self.a.iter().zip(&self.a_target).zip(&self.v) {
            check_finite("区画の開き", a)?;
            check_finite("区画の開きの目標", a_target)?;
            check_finite("区画の換気の有無", v)?;
        }
        check_finite("胸腔内圧の遅れ", self.ppl_lag_cmh2o)?;
        check_finite("駆動が見る PaCO2(ガス交換)", self.paco2d_mmhg)?;
        check_finite("駆動が見る SpO2(ガス交換)", self.spo2_ratio)?;
        Ok(())
    }
}

/// その刻みの入力
#[derive(Clone, Copy, Debug)]
pub struct GasInput<'a> {
    /// 通しの刻み
    pub clock: u64,
    /// 肺に出入りする流量(L/s。刻みの平均。区画の合計)と、区画ごとの流量
    pub q_lung_lps: f64,
    pub q_comp_lps: [f64; MAX_COMPARTMENTS],
    /// 肺に出入りする流量の測定値(mL/min)。呼吸の区切りに使う
    pub q_lung_mlpm: i32,
    pub lung: &'a Lung,
    /// 吸気の酸素濃度(0〜1。回路外れは 0.21、100 % 酸素の間は 1)
    pub fio2: f64,
    /// CO2 の産生の倍率(出来事)
    pub vco2_ratio: f64,
    /// 胸腔内圧の重み付け平均(cmH2O)。10 刻みごと(`clock` が `SLOW_INTERVAL_MS` の倍数の刻み)だけ渡す
    pub ppl_cmh2o: Option<f64>,
}

/// 画面・検査・指標に出す値(その時の状態から計算する)
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct GasReading {
    pub paco2_mmhg: f64,
    pub pao2_mmhg: f64,
    pub sao2: f64,
    pub ph: f64,
    pub hco3_mmol: f64,
    pub be_mmol: f64,
    /// シャント Qs/Qt
    pub shunt: f64,
    /// 心拍出量の基準に対する割合と、心拍出量(L/min)
    pub co_ratio: f64,
    pub q_lpm: f64,
    pub map_mmhg: f64,
    /// 肺胞の酸素分圧(遅れの前。mmHg)
    pub pao2_alv_mmhg: f64,
    /// 肺胞死腔の割合
    pub ad: f64,
    /// 区画の含気(0〜1)
    pub aerated: [f64; MAX_COMPARTMENTS],
}

/// ガス交換の全体
#[derive(Clone, Debug)]
pub struct Gas {
    pub params: GasParams,
    pub state: GasState,
    /// 数えている(準備の時間の後)
    running: bool,
    /// 呼気の中か(肺の流量の向き)・その相の量(µL)・吸気の区画ごとの量(µL)・呼気の始まりの刻み
    exhaling: bool,
    phase_ul: i64,
    insp_ul: [i64; MAX_COMPARTMENTS],
    exhale_clock: u64,
    /// 最後の呼吸の区切りの刻みと EtCO2(0.1 mmHg)
    last_breath_clock: Option<u64>,
    etco2_dmmhg: Option<i32>,
    /// 1 秒ごとの桶: 区画へ入った量(µL。30 秒)・有効な換気の量(nL。60 秒)
    inflow_ul: [[i64; MAX_COMPARTMENTS]; V_SECONDS],
    va_nl: [i64; VA_SECONDS],
    second: u64,
    /// 準備の間の、胸腔内圧の合計(0.01 cmH2O × ms)と刻みの数(循環の基準)
    ppl_sum_ccm: i64,
    ppl_count: i64,
    /// 循環の基準(準備の終わりの、胸腔内圧の平均。0.01 cmH2O × ms の合計と数で持つ)
    ppl_ref: Option<(i64, i64)>,
    /// 準備の間の、直近 20 秒の胸腔内圧(通しの刻み・0.01 cmH2O)。準備の終わりに基準を出して空にする(ハッシュに入れない)
    ppl_recent: VecDeque<(u64, i64)>,
    /// 先読みの代表の区間の集計(集めている間だけある。ハッシュに入れない)
    window: Option<Box<window::Window>>,
    /// 1 刻みあたりの寄せる割合
    f_paco2: f64,
    f_pao2: f64,
    f_drive: f64,
    f_spo2_slow: f64,
    f_ppl: f64,
    f_open: f64,
    f_close: f64,
    f_collapse: f64,
    f_recover: f64,
}

impl Gas {
    /// 検査を通った患者の症例から作る(テスト肺は無い)。`state` は準備の始めの連続量
    pub fn from_scenario(
        scenario: &Scenario,
        lung: &Lung,
        continuous: &Continuous,
    ) -> Option<Self> {
        (scenario.patient.kind != PatientKind::TestLung).then_some(())?;
        let config = scenario.gas.clone().unwrap_or_default();
        let circ = scenario.circulation.clone().unwrap_or_default();
        let pct = |value: Option<u32>, default: u32| f64::from(value.unwrap_or(default)) / 100.0;
        let cmh2o = |ccm: i32| f64::from(ccm) / 100.0;
        let pbw_kg = f64::from(scenario.pbw_g()) / 1000.0;
        // NPPV(マスク)は上気道を通るので、挿管の 0.7 を掛けない。マスクの死腔は全部を死腔に数える【近似】
        let intubated_factor = if scenario.mask.is_some() { 1.0 } else { 0.7 };
        let vd_anat_ml = config
            .vd_anat_ml
            .map_or(pbw_kg * 2.0 * intubated_factor, f64::from);
        let hme_ml = match scenario.tube.as_ref().map(|tube| tube.humidifier) {
            Some(Humidifier::Hme { .. }) => 50.0,
            _ => scenario
                .mask
                .as_ref()
                .map_or(0.0, |mask| f64::from(mask.dead_space_ml)),
        };
        let zones = scenario
            .lung
            .as_ref()
            .map(|lung_config| {
                lung_config
                    .compartments
                    .iter()
                    .map(|c| ZoneParams {
                        fixed: pct(
                            c.shunt_fixed_pct.or(config.shunt_fixed_pct),
                            SHUNT_FIXED_DEFAULT_PCT,
                        ),
                        recruitable: pct(
                            c.shunt_recruitable_pct.or(config.shunt_recruitable_pct),
                            0,
                        ),
                        popen_cmh2o: c.popen_ccm.or(config.popen_ccm).map(cmh2o),
                        pclosed_cmh2o: c.pclosed_ccm.or(config.pclosed_ccm).map(cmh2o),
                    })
                    .collect()
            })
            .unwrap_or_default();
        let params = GasParams {
            vco2_mlpm: f64::from(config.vco2_mlpm.unwrap_or(200)),
            vd_l: (vd_anat_ml + hme_ml) / 1000.0,
            vmix_l: f64::from(config.vmix_ml.unwrap_or(40)) / 1000.0,
            ad0: f64::from(config.ad0_permil.unwrap_or(50)) / 1000.0,
            hb_gdl: f64::from(config.hb_dgdl.unwrap_or(130)) / 10.0,
            hco3_40_mmol: f64::from(config.hco3_40_dmmol.unwrap_or(240)) / 10.0,
            low_vq: pct(config.low_vq_pct, 0),
            low_vq_m: f64::from(config.low_vq_m_x10.unwrap_or(30)) / 10.0,
            zones,
            circulation: CirculationParams {
                q0_lpm: f64::from(circ.cardiac_output_mlpm.unwrap_or(5000)) / 1000.0,
                map0_mmhg: f64::from(circ.map_mmhg.unwrap_or(80)),
                hr0_bpm: f64::from(circ.hr_bpm.unwrap_or(80)),
                vol: pct(circ.volume_pct, 100),
                pp0_mmhg: f64::from(circ.pulse_pressure_mmhg.unwrap_or(50)),
            },
            start_paco2_mmhg: f64::from(scenario.drive_config().paco2_dmmhg()) / 10.0,
        };
        let mut gas = Gas {
            state: GasState {
                fresh_l: 0.0,
                p1_mmhg: params.start_paco2_mmhg,
                p2_mmhg: params.start_paco2_mmhg,
                paco2_mmhg: params.start_paco2_mmhg,
                pao2_alv_mmhg: 100.0,
                pao2_lag_mmhg: 100.0,
                cap_mmhg: 0.0,
                od: 0.0,
                a: [1.0; MAX_COMPARTMENTS],
                a_target: [1.0; MAX_COMPARTMENTS],
                v: [1.0; MAX_COMPARTMENTS],
                ppl_lag_cmh2o: 0.0,
                paco2d_mmhg: continuous.paco2d_mmhg,
                spo2_ratio: continuous.spo2_ratio,
            },
            params,
            running: false,
            exhaling: false,
            phase_ul: 0,
            insp_ul: [0; MAX_COMPARTMENTS],
            exhale_clock: 0,
            last_breath_clock: None,
            etco2_dmmhg: None,
            inflow_ul: [[0; MAX_COMPARTMENTS]; V_SECONDS],
            va_nl: [0; VA_SECONDS],
            second: 0,
            ppl_sum_ccm: 0,
            ppl_count: 0,
            ppl_ref: None,
            ppl_recent: VecDeque::new(),
            window: None,
            f_paco2: lag(0.001, PACO2_LAG_S),
            f_pao2: lag(0.001, PAO2_LAG_S),
            f_drive: lag(0.001, DRIVE_LAG_S),
            f_spo2_slow: lag(0.001 * SLOW_INTERVAL_MS as f64, SPO2_LAG_S),
            f_ppl: lag(0.001 * SLOW_INTERVAL_MS as f64, PPL_LAG_S),
            f_open: lag(0.001 * SLOW_INTERVAL_MS as f64, OPEN_S),
            f_close: lag(0.001 * SLOW_INTERVAL_MS as f64, CLOSE_S),
            f_collapse: lag(0.001 * SLOW_INTERVAL_MS as f64, V_COLLAPSE_S),
            f_recover: lag(0.001 * SLOW_INTERVAL_MS as f64, V_RECOVER_S),
        };
        gas.update_a_target(lung, continuous);
        Some(gas)
    }

    /// 準備の時間が終わった(数え始める)か
    pub fn running(&self) -> bool {
        self.running
    }

    /// CO2 の産生量と酸素の消費量(mL/min STPD)
    fn vco2_vo2(&self, vco2_ratio: f64) -> (f64, f64) {
        let vco2 = self.params.vco2_mlpm * vco2_ratio;
        (vco2, vco2 / RQ)
    }

    /// 経肺圧から、開きの目標を決め直す
    fn update_a_target(&mut self, lung: &Lung, continuous: &Continuous) {
        for (index, compartment) in lung.compartments.iter().enumerate() {
            let Some(zone) = self.params.zones.get(index) else {
                continue;
            };
            let curve = &compartment.curve;
            let s_open = curve.s(zone.popen_cmh2o.unwrap_or(curve.pl0_cmh2o));
            let s_closed = zone.pclosed_cmh2o.map_or(0.0, |p| curve.s(p));
            let s = curve.s(compartment.pl_cmh2o(continuous.v_l[index]));
            self.state.a_target[index] = if s_open - s_closed > 1e-9 {
                ((s - s_closed) / (s_open - s_closed)).clamp(0.0, 1.0)
            } else {
                1.0
            };
        }
    }

    /// 過膨張の度合いを、吸気の終わりの経肺圧から 1/4 寄せる(区画の吸気の量で重み付け)。その呼吸の値を返す
    fn update_od(&mut self, lung: &Lung, continuous: &Continuous) -> Option<f64> {
        let total: i64 = self.insp_ul.iter().sum();
        if total <= 0 {
            return None;
        }
        let mut od = 0.0;
        for (index, compartment) in lung.compartments.iter().enumerate() {
            let curve = &compartment.curve;
            let pl = compartment.pl_cmh2o(continuous.v_l[index]);
            let own = ((pl - (curve.c_cmh2o + 1.317 * curve.d_cmh2o)) / (2.0 * curve.d_cmh2o))
                .clamp(0.0, 1.0);
            od += own * self.insp_ul[index] as f64 / total as f64;
        }
        self.state.od += (od - self.state.od) * OD_STEP;
        Some(od)
    }

    /// 心拍出量の基準に対する割合(準備の間は 1)
    pub fn co_ratio(&self) -> f64 {
        match self.ppl_ref {
            Some((sum, count)) if self.running => {
                let reference = sum as f64 / count.max(1) as f64 / 100.0;
                self.params
                    .circulation
                    .co_ratio(self.state.ppl_lag_cmh2o - reference)
            }
            _ => 1.0,
        }
    }

    /// 肺胞死腔の割合
    pub fn alveolar_dead_space(&self) -> f64 {
        (self.params.ad0 + 0.6 * (1.0 - self.co_ratio()) + 0.3 * self.state.od).clamp(0.0, 0.9)
    }

    /// 換気の有無の目標(直近 30 秒に区画へ入った量が、取り分 × 0.5 L 以上)
    fn v_target(&self, index: usize, w: f64) -> f64 {
        let sum: i64 = self.inflow_ul.iter().map(|bucket| bucket[index]).sum();
        if sum as f64 >= w * V_THRESHOLD_UL {
            1.0
        } else {
            0.0
        }
    }

    /// 1 刻み進める(力学の後)。数えている間は 10 刻みごとに、その時の値を返す
    pub fn step(&mut self, input: &GasInput, continuous: &Continuous) -> Option<GasReading> {
        let clock = input.clock;
        let lung = input.lung;
        // 1 秒ごとの桶を回す
        let second = clock / 1000;
        while self.second < second {
            self.second += 1;
            self.inflow_ul[(self.second % V_SECONDS as u64) as usize] = [0; MAX_COMPARTMENTS];
            self.va_nl[(self.second % VA_SECONDS as u64) as usize] = 0;
        }

        // 呼吸の区切り(肺の流量の向きの反転。整数の測定値で決める)
        if self.exhaling && input.q_lung_mlpm >= BREATH_FLOW_MLPM {
            if self.phase_ul >= BREATH_MIN_UL {
                self.etco2_dmmhg = Some(round_i32(self.state.cap_mmhg * 10.0));
                self.last_breath_clock = Some(clock);
                self.update_a_target(lung, continuous);
            }
            self.exhaling = false;
            self.phase_ul = 0;
            self.insp_ul = [0; MAX_COMPARTMENTS];
        } else if !self.exhaling && input.q_lung_mlpm <= -BREATH_FLOW_MLPM {
            if self.phase_ul >= BREATH_MIN_UL
                && let Some(own) = self.update_od(lung, continuous)
                && let Some(window) = &mut self.window
            {
                window.note_od(own);
            }
            self.exhaling = true;
            self.phase_ul = 0;
            self.exhale_clock = clock;
        } else if self.exhaling {
            let long = clock - self.exhale_clock;
            if long >= LONG_EXHALE_MS && long.is_multiple_of(1000) {
                self.update_a_target(lung, continuous);
                if let Some(window) = &mut self.window {
                    window.long_exhale = true;
                }
            }
        }
        if self.running
            && self
                .last_breath_clock
                .is_some_and(|at| clock >= at + ETCO2_TIMEOUT_MS)
        {
            self.etco2_dmmhg = Some(0);
        }

        // 死腔の管・カプノグラム・有効な換気
        let ad = self.alveolar_dead_space();
        let (vco2, vo2) = self.vco2_vo2(input.vco2_ratio);
        let state = &mut self.state;
        let p1_for_cap = if self.running {
            state.p1_mmhg
        } else {
            self.params.start_paco2_mmhg
        };
        let moved_l = input.q_lung_lps * 0.001;
        let vmix_l = self.params.vmix_l;
        let mut qa_l = 0.0;
        let mut alveolar_l = 0.0;
        if moved_l > 0.0 {
            state.fresh_l = (state.fresh_l + moved_l).min(self.params.vd_l);
            state.cap_mmhg -= state.cap_mmhg * (moved_l / vmix_l).min(1.0);
            for (index, sum) in self.insp_ul.iter_mut().enumerate() {
                *sum += round_i64(input.q_comp_lps[index].max(0.0) * 1e3);
            }
        } else if moved_l < 0.0 {
            let out_l = -moved_l;
            let from_fresh_l = state.fresh_l.min(out_l);
            state.fresh_l -= from_fresh_l;
            alveolar_l = out_l - from_fresh_l;
            state.cap_mmhg -= state.cap_mmhg * (from_fresh_l / vmix_l).min(1.0);
            let target = p1_for_cap * (1.0 - ad);
            state.cap_mmhg += (target - state.cap_mmhg) * (alveolar_l / vmix_l).min(1.0);
            qa_l = alveolar_l * (1.0 - ad);
        }
        self.phase_ul += round_i64(moved_l.abs() * 1e6);
        let bucket = &mut self.inflow_ul[(self.second % V_SECONDS as u64) as usize];
        for (sum, &q) in bucket.iter_mut().zip(&input.q_comp_lps) {
            *sum += round_i64(q.max(0.0) * 1e3);
        }
        self.va_nl[(self.second % VA_SECONDS as u64) as usize] += round_i64(qa_l * 1e9);

        if !self.running {
            // 準備の間: 循環の基準のために、直近 20 秒の胸腔内圧を残す(10 刻みごと)。次の刻み以降に準備を終えても
            // 「最後の 20 秒」に入らない値は捨てる
            if let Some(ppl) = input.ppl_cmh2o {
                self.ppl_recent.push_back((clock, round_i64(ppl * 100.0)));
            }
            while self
                .ppl_recent
                .front()
                .is_some_and(|&(at, _)| at + PPL_REF_MS <= clock)
            {
                self.ppl_recent.pop_front();
            }
            return None;
        }

        // CO2 と酸素(1 刻み = 1/60000 分)
        let qa_ml = qa_l * 1000.0;
        let exchange = G_MLPM_PER_MMHG * (state.p2_mmhg - state.p1_mmhg) * TICK_MIN;
        state.p1_mmhg += (exchange - state.p1_mmhg * qa_ml / K_863) / K1_ML_PER_MMHG;
        state.p2_mmhg += (vco2 * TICK_MIN - exchange) / K2_ML_PER_MMHG;
        let vgas_ml = ((lung.frc_l + continuous.lung_volume_l()) * 1000.0).max(VGAS_MIN_ML);
        if let Some(window) = &mut self.window {
            window.note_tick(alveolar_l, qa_l, vgas_ml, input, state);
        }
        let pio2 = input.fio2 * DRY_MMHG;
        state.pao2_alv_mmhg +=
            (qa_ml * (pio2 - state.pao2_alv_mmhg) - K_863 * vo2 * TICK_MIN) / vgas_ml;
        state.pao2_alv_mmhg = state.pao2_alv_mmhg.max(0.0);
        state.paco2_mmhg += (state.p1_mmhg - state.paco2_mmhg) * self.f_paco2;
        state.pao2_lag_mmhg += (state.pao2_alv_mmhg - state.pao2_lag_mmhg) * self.f_pao2;
        state.paco2d_mmhg += (state.paco2_mmhg - state.paco2d_mmhg) * self.f_drive;
        if let Some(ppl) = input.ppl_cmh2o {
            state.ppl_lag_cmh2o += (ppl - state.ppl_lag_cmh2o) * self.f_ppl;
        }

        // ここから 10 刻みごと: 開き・換気の有無(時定数 30 秒〜5 分)と SpO2(SaO2 の 20 秒の遅れ)
        if !clock.is_multiple_of(SLOW_INTERVAL_MS) {
            return None;
        }
        for (index, compartment) in lung.compartments.iter().enumerate() {
            let target = state.a_target[index];
            let factor = if target > state.a[index] {
                self.f_open
            } else {
                self.f_close
            };
            state.a[index] += (target - state.a[index]) * factor;
            let target_v = {
                let sum: i64 = self.inflow_ul.iter().map(|bucket| bucket[index]).sum();
                if sum as f64 >= compartment.w * V_THRESHOLD_UL {
                    1.0
                } else {
                    0.0
                }
            };
            let factor = if target_v > state.v[index] {
                self.f_recover
            } else {
                self.f_collapse
            };
            state.v[index] += (target_v - state.v[index]) * factor;
        }
        let reading = self.reading(lung, continuous, input.fio2, input.vco2_ratio);
        self.state.spo2_ratio += (reading.sao2 - self.state.spo2_ratio) * self.f_spo2_slow;
        if let Some(window) = &mut self.window {
            window.note_slow(&self.state);
        }
        Some(reading)
    }

    /// 駆動が見る含気(区画の含気を取り分で重み付けした平均。0〜1)
    pub fn aerated_ratio(&self, lung: &Lung, continuous: &Continuous) -> f64 {
        let (_, aerated) = self.shunt(lung, continuous);
        aerated_mean(lung, &aerated)
    }

    /// 準備の時間の終わりに合わせる開き `a`・換気の有無 `v`(目標の値)での含気の割合。
    /// 準備の時間の間、駆動が見る含気はこの値(`a`・`v` の既定 1 のままだと、肺がつぶれた症例で上乗せが乗らない)
    pub fn start_aerated_ratio(&self, lung: &Lung, continuous: &Continuous) -> f64 {
        let mut target = self.clone();
        target.state.a = target.state.a_target;
        for (index, compartment) in lung.compartments.iter().enumerate() {
            target.state.v[index] = target.v_target(index, compartment.w);
        }
        target.aerated_ratio(lung, continuous)
    }

    /// 区画の含気とシャント
    fn shunt(&self, lung: &Lung, continuous: &Continuous) -> (f64, [f64; MAX_COMPARTMENTS]) {
        let mut aerated = [1.0; MAX_COMPARTMENTS];
        let mut sh = [0.0; MAX_COMPARTMENTS];
        let mut flow = [0.0; MAX_COMPARTMENTS];
        for (index, compartment) in lung.compartments.iter().enumerate() {
            let Some(zone) = self.params.zones.get(index) else {
                continue;
            };
            let comp = if continuous.vpx_l[index] > 0.0 {
                let curve = &compartment.curve;
                let room_l = curve.b_l * curve.s(curve.pl0_cmh2o);
                if room_l > 0.0 {
                    (-continuous.v_l[index] / room_l).clamp(0.0, 1.0)
                } else {
                    0.0
                }
            } else {
                0.0
            };
            let v = self.state.v[index];
            let closed = zone.recruitable * (1.0 - self.state.a[index]);
            sh[index] = 1.0 - v * (1.0 - comp) * (1.0 - zone.fixed - closed);
            aerated[index] = v * (1.0 - comp) * (1.0 - closed);
            flow[index] = compartment.w * (1.0 - 0.5 * (1.0 - aerated[index]));
        }
        let total: f64 = flow.iter().sum();
        let shunt = if total > 0.0 {
            flow.iter()
                .zip(&sh)
                .map(|(f, s)| f / total * s)
                .sum::<f64>()
        } else {
            0.0
        };
        (shunt.min(SHUNT_MAX), aerated)
    }

    /// その時の状態から、動脈血・pH・循環の値を出す
    pub fn reading(
        &self,
        lung: &Lung,
        continuous: &Continuous,
        fio2: f64,
        vco2_ratio: f64,
    ) -> GasReading {
        let params = &self.params;
        let (_, vo2) = self.vco2_vo2(vco2_ratio);
        let (shunt, aerated) = self.shunt(lung, continuous);
        let co_ratio = self.co_ratio();
        let q_lpm = params.circulation.q0_lpm * co_ratio;
        let state = &self.state;
        let mut cc = oxygen::content_ml_dl(state.pao2_lag_mmhg, params.hb_gdl);
        if params.low_vq > 0.0 {
            let low = (fio2 * DRY_MMHG - params.low_vq_m * state.paco2_mmhg / RQ)
                .max(35.0)
                .min(state.pao2_lag_mmhg);
            cc = (1.0 - params.low_vq) * cc
                + params.low_vq * oxygen::content_ml_dl(low, params.hb_gdl);
        }
        let ArterialO2 {
            pao2_mmhg, sao2, ..
        } = oxygen::arterial(cc, shunt, vo2, q_lpm, params.hb_gdl);
        let hco3 = acid_base::hco3_mmol(state.paco2_mmhg, params.hco3_40_mmol);
        let ph = acid_base::ph(state.paco2_mmhg, hco3);
        GasReading {
            paco2_mmhg: state.paco2_mmhg,
            pao2_mmhg,
            sao2,
            ph,
            hco3_mmol: hco3,
            be_mmol: acid_base::base_excess_mmol(hco3, ph),
            shunt,
            co_ratio,
            q_lpm,
            map_mmhg: params.circulation.map_mmhg(co_ratio),
            pao2_alv_mmhg: state.pao2_alv_mmhg,
            ad: self.alveolar_dead_space(),
            aerated,
        }
    }

    /// 準備の時間の終わり(通しの刻み `start_clock` が刻み 0): 落ち着いた状態を作り、数え始める。開始の値を返す
    pub fn finish_warmup(
        &mut self,
        lung: &Lung,
        continuous: &Continuous,
        fio2: f64,
        vco2_ratio: f64,
        start_clock: u64,
    ) -> GasReading {
        // 循環の基準: 準備の最後の 20 秒の胸腔内圧
        for &(at, ccm) in &self.ppl_recent {
            if at + PPL_REF_MS >= start_clock {
                self.ppl_sum_ccm += ccm;
                self.ppl_count += 1;
            }
        }
        self.ppl_recent.clear();
        let (vco2, vo2) = self.vco2_vo2(vco2_ratio);
        let va_mlpm = self.va_nl.iter().sum::<i64>() as f64 / 1e6 * (60.0 / VA_SECONDS as f64);
        let pio2 = fio2 * DRY_MMHG;
        let (p1, pao2) = if va_mlpm >= STEADY_MIN_VA_MLPM {
            (K_863 * vco2 / va_mlpm, pio2 - K_863 * vo2 / va_mlpm)
        } else {
            let p1 = self.params.start_paco2_mmhg;
            (p1, pio2 - p1 / RQ)
        };
        let scale = p1 / self.params.start_paco2_mmhg.max(1.0);
        let mut v = [0.0; MAX_COMPARTMENTS];
        for (index, compartment) in lung.compartments.iter().enumerate() {
            v[index] = self.v_target(index, compartment.w);
        }
        let state = &mut self.state;
        state.cap_mmhg *= scale;
        self.etco2_dmmhg = self
            .etco2_dmmhg
            .map(|value| round_i32(f64::from(value) * scale));
        state.p1_mmhg = p1;
        state.p2_mmhg = p1 + vco2 / G_MLPM_PER_MMHG;
        state.paco2_mmhg = p1;
        state.pao2_alv_mmhg = pao2.max(0.0);
        state.pao2_lag_mmhg = state.pao2_alv_mmhg;
        state.a = state.a_target;
        state.v = v;
        self.ppl_ref = Some((self.ppl_sum_ccm, self.ppl_count.max(1)));
        self.state.ppl_lag_cmh2o = self.ppl_sum_ccm as f64 / self.ppl_count.max(1) as f64 / 100.0;
        self.last_breath_clock.get_or_insert(start_clock);
        self.running = true;
        let reading = self.reading(lung, continuous, fio2, vco2_ratio);
        self.state.paco2d_mmhg = p1;
        self.state.spo2_ratio = reading.sao2;
        reading
    }

    /// 患者のモニターの SpO2(0.1 %)
    pub fn spo2_permil(&self) -> i32 {
        round_i32(self.state.spo2_ratio * 1000.0)
    }

    /// EtCO2(0.1 mmHg)。まだ呼吸の区切りが無ければ無い
    pub fn etco2_dmmhg(&self) -> Option<i32> {
        self.etco2_dmmhg
    }

    /// 最後の 60 秒の有効な換気の量(mL/min)
    pub fn alveolar_ventilation_mlpm(&self) -> f64 {
        self.va_nl.iter().sum::<i64>() as f64 / 1e6 * (60.0 / VA_SECONDS as f64)
    }

    /// 落ち着いた後の PaCO2(mmHg)= 0.863 × V̇CO2 ÷ V̇A(最後の 60 秒)。換気が無ければ無い
    pub fn steady_paco2_mmhg(&self, vco2_ratio: f64) -> Option<f64> {
        let va = self.alveolar_ventilation_mlpm();
        let (vco2, _) = self.vco2_vo2(vco2_ratio);
        (va >= 1.0).then(|| K_863 * vco2 / va)
    }

    pub fn hash_into(&self, h: &mut Fnv) {
        let state = &self.state;
        let micro = |value: f64| round_i64(value * 1e6) as u64;
        let centi = |value: f64| round_i64(value * 100.0) as u64;
        let e4 = |value: f64| round_i64(value * 1e4) as u64;
        h.write_u64(micro(state.fresh_l));
        for value in [
            state.p1_mmhg,
            state.p2_mmhg,
            state.paco2_mmhg,
            state.pao2_alv_mmhg,
            state.pao2_lag_mmhg,
            state.cap_mmhg,
            state.ppl_lag_cmh2o,
            state.paco2d_mmhg,
        ] {
            h.write_u64(centi(value));
        }
        h.write_u64(e4(state.od));
        h.write_u64(e4(state.spo2_ratio));
        for index in 0..MAX_COMPARTMENTS {
            h.write_u64(e4(state.a[index]));
            h.write_u64(e4(state.a_target[index]));
            h.write_u64(e4(state.v[index]));
        }
        h.write_bool(self.running);
        h.write_bool(self.exhaling);
        h.write_u64(self.phase_ul as u64);
        for value in self.insp_ul {
            h.write_u64(value as u64);
        }
        h.write_u64(self.exhale_clock);
        h.write_opt(self.last_breath_clock);
        h.write_opt(self.etco2_dmmhg.map(|v| i64::from(v) as u64));
        for bucket in &self.inflow_ul {
            for &value in bucket {
                h.write_u64(value as u64);
            }
        }
        for &value in &self.va_nl {
            h.write_u64(value as u64);
        }
        h.write_u64(self.second);
        h.write_u64(self.ppl_sum_ccm as u64);
        h.write_u64(self.ppl_count as u64);
    }
}

/// 区画の含気を取り分で重み付けした平均(0〜1)
pub fn aerated_mean(lung: &Lung, aerated: &[f64; MAX_COMPARTMENTS]) -> f64 {
    let total: f64 = lung.compartments.iter().map(|c| c.w).sum();
    if total <= 0.0 {
        return 1.0;
    }
    lung.compartments
        .iter()
        .zip(aerated)
        .map(|(c, a)| c.w * a)
        .sum::<f64>()
        / total
}

fn round_i32(value: f64) -> i32 {
    i32::try_from(round_i64(value)).unwrap_or(0)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn state() -> GasState {
        GasState {
            fresh_l: 0.1,
            p1_mmhg: 40.0,
            p2_mmhg: 46.0,
            paco2_mmhg: 40.0,
            pao2_alv_mmhg: 100.0,
            pao2_lag_mmhg: 100.0,
            cap_mmhg: 35.0,
            od: 0.0,
            a: [1.0; MAX_COMPARTMENTS],
            a_target: [1.0; MAX_COMPARTMENTS],
            v: [1.0; MAX_COMPARTMENTS],
            ppl_lag_cmh2o: -5.0,
            paco2d_mmhg: 40.0,
            spo2_ratio: 0.97,
        }
    }

    /// 浮動小数の状態が NaN・無限大なら、数値の異常のエラーにする(黙って続けない)
    #[test]
    fn non_finite_state_is_an_error() {
        assert!(state().check_finite().is_ok());
        let mut broken = state();
        broken.p1_mmhg = f64::NAN;
        assert!(matches!(broken.check_finite(), Err(SimError::Numeric(_))));
        let mut broken = state();
        broken.v[MAX_COMPARTMENTS - 1] = f64::INFINITY;
        assert!(matches!(broken.check_finite(), Err(SimError::Numeric(_))));
    }
}
