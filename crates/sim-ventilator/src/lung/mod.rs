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

use crate::modifiers::{Modifiers, PERMIL};
use crate::scenario::{Scenario, TestLung};
use crate::units::{ccm_to_cmh2o, cres_to_cpls, ml_to_l, pct_to_ratio, ulpc_to_lpc};
use airway::{Airway, FlowLimit};
use chest::ChestWall;
use curve::Curve;

/// 区画の数の上限(右と左)
pub const MAX_COMPARTMENTS: usize = 2;
/// テスト肺の圧–量曲線の幅(cmH2O)。非常に大きく取り、曲線の中央を使うので、線形(± 100 cmH2O で 1e-7 の違い)
const TEST_LUNG_D_CMH2O: f64 = 100_000.0;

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

    /// 胸腔内圧(cmH2O)。`Ppl_i = Ppl0 + Ecw_i · V_i − Pmus + (気胸の分)`。
    /// 気胸の分(`rise_i + k_med · Ecw_j · Vpx_j`。`Lung::pleural_extra_cmh2o`)は、`Pmus` から引いて渡す
    /// (どちらも、胸腔内圧に同じ形で足される項)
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
    /// 縦隔の押し `k_med`(0〜1)。胸腔の空気の量のうち、反対側の胸郭を狭くする割合(押しの圧は `k_med · Ecw_i · Vpx_i`)
    pub push: f64,
}

impl Lung {
    /// 検査を通った症例から作る
    pub fn from_scenario(scenario: &Scenario) -> Self {
        if let Some(test_lung) = scenario.test_lung() {
            return Lung::test_lung(test_lung);
        }
        let (Some(config), Some(chest_wall), Some(airway)) =
            (&scenario.lung, &scenario.chest_wall, &scenario.airway)
        else {
            // 検査を通った患者の症例には、必ずある
            return Lung {
                compartments: Vec::new(),
                frc_l: 0.0,
                push: 0.0,
            };
        };
        let b_l = ml_to_l(to_i32(config.b_ml));
        let c_cmh2o = ccm_to_cmh2o(config.c_ccm);
        let d_cmh2o = ccm_to_cmh2o(to_i32(config.d_ccm));
        let pl0_cmh2o = ccm_to_cmh2o(config.pl0_ccm);
        let ecw_cpl = 1.0 / ulpc_to_lpc(to_i32(chest_wall.compliance_ulpc));
        let cap_l = ml_to_l(to_i32(scenario.chest_cap_ml()));
        let stiff_l = ml_to_l(to_i32(scenario.chest_cap_stiff_ml()));
        let rin_cpls = cres_to_cpls(to_i32(airway.rin_cres));
        let rex_cpls = cres_to_cpls(to_i32(airway.rex_cres));
        let limit = airway.flow_limit.as_ref();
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
                    chest: ChestWall::new(ecw_cpl, w, pl0_cmh2o).with_capacity(cap_l, stiff_l, w),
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
            push: f64::from(scenario.mediastinal_push_permil()) / f64::from(PERMIL),
        }
    }

    /// テスト肺: 線形のコンプライアンスと抵抗だけの 1 区画。胸壁は無い(エラスタンス 0)。
    /// 圧–量曲線は、幅を非常に大きく取った S 字の中央(`b = 4 · d · C` で、中央の傾きが `C`)
    fn test_lung(test_lung: TestLung) -> Self {
        let c_lpc = ulpc_to_lpc(to_i32(test_lung.compliance_ulpc));
        let r_cpls = cres_to_cpls(to_i32(test_lung.resistance_cres));
        Lung {
            compartments: vec![Compartment {
                w: 1.0,
                curve: Curve::new(4.0 * TEST_LUNG_D_CMH2O * c_lpc, 0.0, TEST_LUNG_D_CMH2O, 0.0),
                chest: ChestWall::new(0.0, 1.0, 0.0),
                airway: Airway::new(r_cpls, r_cpls, 1.0),
                flow_limit: None,
            }],
            frc_l: 0.0,
            push: 0.0,
        }
    }

    /// 出来事の効いた肺を作る(自分は症例のままの肺)。気道抵抗・流量の頭打ち・圧–量曲線の `b`・胸壁を、倍率で変える
    pub fn modified(&self, m: &Modifiers) -> Lung {
        let ratio = |permil: u32| f64::from(permil) / f64::from(PERMIL);
        let compartments = self
            .compartments
            .iter()
            .zip(m.airway_permil)
            .map(|(base, airway_permil)| {
                let mut compartment = *base;
                if airway_permil != PERMIL {
                    let factor = ratio(airway_permil);
                    compartment.airway = Airway {
                        rin_cpls: base.airway.rin_cpls * factor,
                        rex_cpls: base.airway.rex_cpls * factor,
                    };
                }
                if m.q0_permil != PERMIL || m.g_permil != PERMIL {
                    compartment.flow_limit = base.flow_limit.map(|limit| FlowLimit {
                        q0_lps: limit.q0_lps * ratio(m.q0_permil),
                        g_per_s: limit.g_per_s * ratio(m.g_permil),
                        qs_lps: limit.qs_lps,
                    });
                }
                if m.lung_b_permil != PERMIL {
                    let curve = &base.curve;
                    compartment.curve = Curve::new(
                        curve.b_l * ratio(m.lung_b_permil),
                        curve.c_cmh2o,
                        curve.d_cmh2o,
                        curve.pl0_cmh2o,
                    );
                }
                if m.chest_compliance_permil != PERMIL {
                    compartment.chest.ecw_cpl =
                        base.chest.ecw_cpl / ratio(m.chest_compliance_permil);
                }
                compartment
            })
            .collect();
        Lung {
            compartments,
            frc_l: self.frc_l,
            push: self.push,
        }
    }

    /// 胸腔の空気だけによる、その側の胸腔内圧の上がり `Ecw_i · Vpx_i`(cmH2O。区画ごと)。
    /// 縦隔の偏り(気管の位置)は、この左右の差で決める(容量の限界の項は、吸気と呼気で大きく動くので入れない)
    pub fn pleural_air_cmh2o(&self, vpx_l: &[f64; MAX_COMPARTMENTS]) -> [f64; MAX_COMPARTMENTS] {
        let mut rise = [0.0; MAX_COMPARTMENTS];
        for ((rise, compartment), &air_l) in rise.iter_mut().zip(&self.compartments).zip(vpx_l) {
            *rise = compartment.chest.ecw_cpl * air_l;
        }
        rise
    }

    /// 気胸の分の、その側の胸腔内圧の上がり `rise_i = Ecw_i · Vpx_i + Pcap_i`(cmH2O。区画ごと)。
    /// 胸腔に空気が無ければ 0(容量の限界は、気胸のときだけ効かせる)
    pub fn pleural_rise_cmh2o(
        &self,
        v_l: &[f64; MAX_COMPARTMENTS],
        vpx_l: &[f64; MAX_COMPARTMENTS],
    ) -> [f64; MAX_COMPARTMENTS] {
        let mut rise = [0.0; MAX_COMPARTMENTS];
        if vpx_l.iter().all(|&air_l| air_l == 0.0) {
            return rise;
        }
        for (index, (rise, compartment)) in rise.iter_mut().zip(&self.compartments).enumerate() {
            // 反対側の空気が縦隔を押して、この側の胸郭が `k_med · Vpx_j` だけ狭くなる
            let shift_l = self.push * vpx_l[MAX_COMPARTMENTS - 1 - index];
            *rise = compartment
                .chest
                .rise_cmh2o(v_l[index], vpx_l[index], shift_l);
        }
        rise
    }

    /// 気胸の分の胸腔内圧の上がり(cmH2O。区画ごと)。その側の `rise_i` に、反対側の空気からの押し
    /// `k_med · Ecw_j · Vpx_j` を足す。押しは反対側の空気の量だけで決め、反対側の肺の量には寄らない
    /// (寄せると、左右の肺の間の力が釣り合わず、吸気を止めた後に圧が上がる)
    pub fn pleural_extra_cmh2o(
        &self,
        v_l: &[f64; MAX_COMPARTMENTS],
        vpx_l: &[f64; MAX_COMPARTMENTS],
    ) -> [f64; MAX_COMPARTMENTS] {
        let mut extra = self.pleural_rise_cmh2o(v_l, vpx_l);
        for (index, (extra, compartment)) in extra.iter_mut().zip(&self.compartments).enumerate() {
            let other = MAX_COMPARTMENTS - 1 - index;
            let ecw_other_cpl = self
                .compartments
                .get(other)
                .map_or(compartment.chest.ecw_cpl, |c| c.chest.ecw_cpl);
            *extra += self.push * ecw_other_cpl * vpx_l[other];
        }
        extra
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

    /// 力を抜いたとき(`Pmus` 0)の肺胞内圧の、区画の中の最高(cmH2O)。吸気の終わりなら「プラトー圧に当たる値」。
    /// `extra_cmh2o` は気胸の分の胸腔内圧の上がり(`pleural_extra_cmh2o`)
    pub fn max_static_palv_cmh2o(
        &self,
        volumes_l: &[f64],
        extra_cmh2o: &[f64; MAX_COMPARTMENTS],
    ) -> f64 {
        self.compartments
            .iter()
            .zip(volumes_l)
            .zip(extra_cmh2o)
            .map(|((c, &v), &extra)| c.palv_cmh2o(v, -extra))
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

    /// 肺胞内圧の、取り分で重み付けした平均(cmH2O。表示用)。気胸の無いとき
    pub fn mean_palv_cmh2o(&self, volumes_l: &[f64], pmus_cmh2o: f64) -> f64 {
        self.mean_palv_with_cmh2o(volumes_l, pmus_cmh2o, &[0.0; MAX_COMPARTMENTS])
    }

    /// 肺胞内圧の、取り分で重み付けした平均(cmH2O)。`extra_cmh2o` は気胸の分の胸腔内圧の上がり
    pub fn mean_palv_with_cmh2o(
        &self,
        volumes_l: &[f64],
        pmus_cmh2o: f64,
        extra_cmh2o: &[f64; MAX_COMPARTMENTS],
    ) -> f64 {
        self.compartments
            .iter()
            .zip(volumes_l)
            .zip(extra_cmh2o)
            .map(|((c, &v), &extra)| c.w * c.palv_cmh2o(v, pmus_cmh2o - extra))
            .sum()
    }

    /// 胸腔内圧の、取り分で重み付けした平均(cmH2O)。食道内圧として見せる。`extra_cmh2o` は気胸の分の上がり
    pub fn mean_ppl_cmh2o(
        &self,
        volumes_l: &[f64],
        pmus_cmh2o: f64,
        extra_cmh2o: &[f64; MAX_COMPARTMENTS],
    ) -> f64 {
        self.compartments
            .iter()
            .zip(volumes_l)
            .zip(extra_cmh2o)
            .map(|((c, &v), &extra)| c.w * c.ppl_cmh2o(v, pmus_cmh2o - extra))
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
            push: 0.5,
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

    /// 気胸の分: 空気が無ければ 0(容量の限界も効かない)。押しは反対側の空気の量だけで決まり、
    /// 反対側の肺の量には寄らない(左右の間の力が釣り合う)。反対側の空気は、この側の胸郭を狭くする
    #[test]
    fn pleural_extra_with_capacity_and_push() {
        let mut lung = lung(4.0, 8.0, 7.0, 3.0, 0.2, &[0.55, 0.45]);
        for (compartment, w) in lung.compartments.iter_mut().zip([0.55, 0.45]) {
            compartment.chest = compartment.chest.with_capacity(2.0, 0.13, w);
        }
        lung.push = 0.75;
        // 空気が無ければ、限界を超える量でも 0
        assert_eq!(
            lung.pleural_extra_cmh2o(&[3.0, 3.0], &[0.0, 0.0]),
            [0.0, 0.0]
        );
        let vpx = [1.2, 0.0];
        let base = lung.pleural_extra_cmh2o(&[0.1, 0.1], &vpx);
        // 右: Ecw_R · Vpx_R(限界の 1.1 L を 0.2 L 超える分も足す)。左: 押し 0.75 · Ecw_R · Vpx_R と、
        // 0.9 L の限界が 0.9 L 狭くなって 0.1 L 超える分
        let ecw_r = 5.0 / 0.55;
        let ecw_l = 5.0 / 0.45;
        let cap = |ecw: f64, over: f64, vs: f64| ecw * over * over * over / (3.0 * vs * vs);
        let right = ecw_r * 1.2 + cap(ecw_r, 0.2, 0.13 * 0.55);
        let left = 0.75 * ecw_r * 1.2 + cap(ecw_l, 0.1, 0.13 * 0.45);
        assert!((base[0] - right).abs() < 1e-9, "{base:?} {right}");
        assert!((base[1] - left).abs() < 1e-9, "{base:?} {left}");
        // 反対側の肺の量を変えても、この側の分は変わらない
        let moved = lung.pleural_extra_cmh2o(&[0.1, 0.3], &vpx);
        assert_eq!(moved[0], base[0]);
        let moved = lung.pleural_extra_cmh2o(&[0.3, 0.1], &vpx);
        assert_eq!(moved[1], base[1]);
        // 気管の偏りに使う上がりは、空気の分だけ
        let air = lung.pleural_air_cmh2o(&vpx);
        assert!((air[0] - ecw_r * 1.2).abs() < 1e-12 && air[1] == 0.0);
    }
}
