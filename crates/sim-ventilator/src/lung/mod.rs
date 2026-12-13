//! 呼吸器系(肺・胸壁・気道)。肺は 1 区画か、並列の 2 区画(右と左)。
//!
//! 区画の量 `V_i`(L)は、気道を大気に開いて力を抜いたときの量を 0 とする(PEEP 0 の呼気終末)。
//! 内因性 PEEP は入力にせず、吐ききれずに残った量の結果として出る。
//!
//! 1 区画の係数を区画に分ける決まり: `b_i = w_i · b`・`Rin_i = Rin / w_i`・`Rex_i = Rex / w_i`・
//! `q0_i = w_i · q0`・`g_i = g`・`qs_i = w_i · qs`・`Ecw_i = Ecw / w_i`。
//! 左右が同じ状態なら、1 区画と同じ結果になる。左右で違う病変は、症例が区画ごとに上書きする
//! (気道抵抗の倍率と、圧–量曲線の係数。係数は 1 区画にまとめたときの値で書き、同じ決まりで分ける)。

pub mod airway;
pub mod chest;
pub mod curve;

use crate::scenario::Scenario;
use crate::units::{ccm_to_cmh2o, cres_to_cpls, ml_to_l, pct_to_ratio, ulpc_to_lpc};
use airway::{Airway, FlowLimit};
use chest::ChestWall;
use curve::Curve;

/// 区画の数の上限(右と左)
pub const MAX_COMPARTMENTS: usize = 2;

/// 1 つの区画(肺・胸壁・気道)
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Compartment {
    /// 区画の取り分(0〜1)
    pub w: f64,
    pub curve: Curve,
    pub chest: ChestWall,
    pub airway: Airway,
    /// 呼気の流量の頭打ち(流量制限の無い症例は無い)
    pub flow_limit: Option<FlowLimit>,
}

impl Compartment {
    /// 経肺圧(cmH2O)
    pub fn pl_cmh2o(&self, volume_l: f64) -> f64 {
        self.curve.pl_cmh2o(volume_l)
    }

    /// 胸腔内圧(cmH2O)。`Ppl_i = Ppl0 + Ecw_i · (V_i + Vpx_i) − Pmus`。
    /// 気胸はまだ無いので、胸腔の空気 `Vpx_i` と反対側からの押しは 0 の項として通す
    pub fn ppl_cmh2o(&self, volume_l: f64, pmus_cmh2o: f64) -> f64 {
        self.chest.ppl_cmh2o(volume_l, 0.0, pmus_cmh2o, 0.0)
    }

    /// 肺胞内圧(cmH2O)= 経肺圧 + 胸腔内圧
    pub fn palv_cmh2o(&self, volume_l: f64, pmus_cmh2o: f64) -> f64 {
        self.pl_cmh2o(volume_l) + self.ppl_cmh2o(volume_l, pmus_cmh2o)
    }

    /// 気道内圧 `paw_cmh2o` で流量が無く、努力も無いときの量(L)。
    /// 肺胞内圧は量について単調に増えるので、二分法で解く(始めの状態を作るときと、テストで使う)
    pub fn static_volume_l(&self, paw_cmh2o: f64) -> f64 {
        let mut low_l = -self.curve.b_l;
        let mut high_l = self.curve.b_l;
        // 幅が足りなければ倍々に広げる(回数は固定の上限つき)
        for _ in 0..60 {
            if self.palv_cmh2o(low_l, 0.0) <= paw_cmh2o {
                break;
            }
            low_l *= 2.0;
        }
        for _ in 0..60 {
            if self.palv_cmh2o(high_l, 0.0) >= paw_cmh2o {
                break;
            }
            high_l *= 2.0;
        }
        for _ in 0..80 {
            let mid_l = 0.5 * (low_l + high_l);
            if self.palv_cmh2o(mid_l, 0.0) < paw_cmh2o {
                low_l = mid_l;
            } else {
                high_l = mid_l;
            }
        }
        0.5 * (low_l + high_l)
    }

    /// その量での、肺と胸壁を合わせたコンプライアンス(L/cmH2O)
    pub fn compliance_lpc(&self, volume_l: f64) -> f64 {
        let lung_lpc = self.curve.compliance_lpc(self.pl_cmh2o(volume_l));
        1.0 / (1.0 / lung_lpc + self.chest.ecw_cpl)
    }
}

/// 呼吸器系の全体
#[derive(Clone, Debug, PartialEq)]
pub struct Lung {
    /// 区画(1 つか 2 つ)
    pub compartments: Vec<Compartment>,
    /// 力を抜いたときに肺の中にある気体の量(L)
    pub frc_l: f64,
}

impl Lung {
    /// 検査を通った症例から作る
    pub fn from_scenario(scenario: &Scenario) -> Self {
        let config = &scenario.lung;
        let b_l = ml_to_l(to_i32(config.b_ml));
        let c_cmh2o = ccm_to_cmh2o(config.c_ccm);
        let d_cmh2o = ccm_to_cmh2o(to_i32(config.d_ccm));
        let pl0_cmh2o = ccm_to_cmh2o(config.pl0_ccm);
        let ecw_cpl = 1.0 / ulpc_to_lpc(to_i32(scenario.chest_wall.compliance_ulpc));
        let rin_cpls = cres_to_cpls(to_i32(scenario.airway.rin_cres));
        let rex_cpls = cres_to_cpls(to_i32(scenario.airway.rex_cres));
        let limit = scenario.airway.flow_limit.as_ref();
        let compartments = config
            .compartments
            .iter()
            .map(|compartment| {
                let w = pct_to_ratio(to_i32(compartment.w_pct));
                // 区画ごとの上書き(左右で違う病変)。書かなければ、全体の値
                let b_l = compartment.b_ml.map_or(b_l, |b_ml| ml_to_l(to_i32(b_ml)));
                let c_cmh2o = compartment.c_ccm.map_or(c_cmh2o, ccm_to_cmh2o);
                let d_cmh2o = compartment
                    .d_ccm
                    .map_or(d_cmh2o, |d_ccm| ccm_to_cmh2o(to_i32(d_ccm)));
                let pl0_cmh2o = compartment.pl0_ccm.map_or(pl0_cmh2o, ccm_to_cmh2o);
                let factor = pct_to_ratio(to_i32(compartment.resistance_pct.unwrap_or(100)));
                Compartment {
                    w,
                    curve: Curve::new(w * b_l, c_cmh2o, d_cmh2o, pl0_cmh2o),
                    chest: ChestWall::new(ecw_cpl, w, pl0_cmh2o),
                    airway: Airway::new(rin_cpls * factor, rex_cpls * factor, w),
                    flow_limit: limit.map(|limit| {
                        FlowLimit::new(
                            ml_to_l(to_i32(limit.q0_mlps)),
                            ml_to_l(to_i32(limit.g_mlps_per_l)),
                            ml_to_l(to_i32(limit.qs_mlps)),
                            w,
                        )
                    }),
                }
            })
            .collect();
        Lung {
            compartments,
            frc_l: ml_to_l(to_i32(scenario.frc_ml())),
        }
    }

    /// 気道内圧 `paw_cmh2o` での、呼吸器系のコンプライアンス(L/cmH2O。その点の傾き)
    pub fn compliance_rs_lpc(&self, paw_cmh2o: f64) -> f64 {
        self.compartments
            .iter()
            .map(|c| c.compliance_lpc(c.static_volume_l(paw_cmh2o)))
            .sum()
    }

    /// 区画の吸気の気道抵抗の並列(cmH2O/(L/s))。Y ピースの圧の半陰の積分の傾きに、チューブと直列で入れる
    pub fn parallel_rin_cpls(&self) -> f64 {
        let conductance: f64 = self
            .compartments
            .iter()
            .map(|c| 1.0 / c.airway.rin_cpls)
            .sum();
        1.0 / conductance
    }

    /// 力を抜いたとき(`Pmus` 0)の肺胞内圧の、区画の中の最高(cmH2O)。吸気の終わりなら「プラトー圧に当たる値」
    pub fn max_static_palv_cmh2o(&self, volumes_l: &[f64]) -> f64 {
        self.compartments
            .iter()
            .zip(volumes_l)
            .map(|(c, &v)| c.palv_cmh2o(v, 0.0))
            .fold(f64::NEG_INFINITY, f64::max)
    }

    /// 経肺圧の、区画の中の最高(cmH2O)
    pub fn max_pl_cmh2o(&self, volumes_l: &[f64]) -> f64 {
        self.compartments
            .iter()
            .zip(volumes_l)
            .map(|(c, &v)| c.pl_cmh2o(v))
            .fold(f64::NEG_INFINITY, f64::max)
    }

    /// 肺胞内圧の、取り分で重み付けした平均(cmH2O。表示用)
    pub fn mean_palv_cmh2o(&self, volumes_l: &[f64], pmus_cmh2o: f64) -> f64 {
        self.compartments
            .iter()
            .zip(volumes_l)
            .map(|(c, &v)| c.w * c.palv_cmh2o(v, pmus_cmh2o))
            .sum()
    }

    /// 胸腔内圧の、取り分で重み付けした平均(cmH2O)。食道内圧として見せる
    pub fn mean_ppl_cmh2o(&self, volumes_l: &[f64], pmus_cmh2o: f64) -> f64 {
        self.compartments
            .iter()
            .zip(volumes_l)
            .map(|(c, &v)| c.w * c.ppl_cmh2o(v, pmus_cmh2o))
            .sum()
    }
}

/// 症例の検査で範囲を見た後の値なので、`i32` に収まる
fn to_i32(value: u32) -> i32 {
    i32::try_from(value).unwrap_or(i32::MAX)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn lung(b_l: f64, c: f64, d: f64, pl0: f64, ccw_lpc: f64, weights: &[f64]) -> Lung {
        Lung {
            compartments: weights
                .iter()
                .map(|&w| Compartment {
                    w,
                    curve: Curve::new(w * b_l, c, d, pl0),
                    chest: ChestWall::new(1.0 / ccw_lpc, w, pl0),
                    airway: Airway::new(1.0, 1.0, w),
                    flow_limit: None,
                })
                .collect(),
            frc_l: 2.0,
        }
    }

    /// 仕様書の例: 正常肺(b 4.0 L・c 8・d 7・PL0 3・胸壁 200)は PEEP 0 で 77.3 mL/cmH2O
    #[test]
    fn normal_lung_compliance() {
        let lung = lung(4.0, 8.0, 7.0, 3.0, 0.2, &[1.0]);
        let ml = lung.compliance_rs_lpc(0.0) * 1000.0;
        assert!((ml - 77.3).abs() < 0.05, "{ml}");
    }

    /// 仕様書の例: ARDS(b 1.6 L・c 14・d 6・PL0 2・胸壁 170)は PEEP 0 / 5 / 10 で 24.0 / 35.3 / 44.1
    #[test]
    fn ards_lung_compliance() {
        let lung = lung(1.6, 14.0, 6.0, 2.0, 0.17, &[1.0]);
        for (peep, expected) in [(0.0, 24.0), (5.0, 35.3), (10.0, 44.1)] {
            let ml = lung.compliance_rs_lpc(peep) * 1000.0;
            assert!((ml - expected).abs() < 0.05, "PEEP {peep}: {ml}");
        }
    }

    /// 2 区画に分けても、同じ気道内圧でのコンプライアンスと量の合計は 1 区画と同じ
    #[test]
    fn split_keeps_statics() {
        let one = lung(1.6, 14.0, 6.0, 2.0, 0.17, &[1.0]);
        let two = lung(1.6, 14.0, 6.0, 2.0, 0.17, &[0.55, 0.45]);
        for paw in [0.0, 5.0, 12.0, 30.0] {
            let a = one.compliance_rs_lpc(paw);
            let b = two.compliance_rs_lpc(paw);
            assert!((a - b).abs() < 1e-9, "{a} {b}");
            let volume_one = one.compartments[0].static_volume_l(paw);
            let volume_two: f64 = two
                .compartments
                .iter()
                .map(|c| c.static_volume_l(paw))
                .sum();
            assert!((volume_one - volume_two).abs() < 1e-9);
        }
    }

    /// 区画に分けても、吸気の気道抵抗の並列は 1 区画にまとめた値と同じ
    #[test]
    fn parallel_inspiratory_resistance() {
        let one = lung(4.0, 8.0, 7.0, 3.0, 0.2, &[1.0]);
        let two = lung(4.0, 8.0, 7.0, 3.0, 0.2, &[0.55, 0.45]);
        assert!((one.parallel_rin_cpls() - 1.0).abs() < 1e-12);
        assert!((two.parallel_rin_cpls() - 1.0).abs() < 1e-12);
    }

    /// 力を抜いたとき(量 0・努力なし)の肺胞内圧は 0。量の逆算も合う
    #[test]
    fn relaxed_state_and_static_volume() {
        let lung = lung(4.0, 8.0, 7.0, 3.0, 0.2, &[1.0]);
        let c = &lung.compartments[0];
        assert!(c.palv_cmh2o(0.0, 0.0).abs() < 1e-9);
        assert!(c.static_volume_l(0.0).abs() < 1e-9);
        for paw in [-5.0, 5.0, 20.0, 60.0] {
            let volume = c.static_volume_l(paw);
            assert!((c.palv_cmh2o(volume, 0.0) - paw).abs() < 1e-8);
        }
        // 吸気筋の圧は、その分だけ肺胞内圧を下げる
        assert!((c.palv_cmh2o(0.3, 4.0) - (c.palv_cmh2o(0.3, 0.0) - 4.0)).abs() < 1e-12);
    }
}
