//! 気管の圧 `Ptr` の解と、Y ピースの圧 `Py` の半陰の積分(docs/models/ventilator.md「解き方」)。
//!
//! 気管に量はためないので、`Ptr` は「チューブを通る流量 = 区画へ入る流量の合計 + カフ漏れ」になるように決める。
//! 左辺は `Ptr` が上がると減り、右辺は増えるので、解は 1 つ(呼気の流量の頭打ちがかかっていても同じ)。
//! 1 区画でカフ漏れが無いときは 2 次方程式の解の公式で、そのほかは決まった回数の二分法で解く。

use super::leak::Leak;
use super::tube::Tube;
use crate::lung::MAX_COMPARTMENTS;
use crate::lung::airway::Airway;

/// 二分法の回数。収束の具合で変えない(同じ入力から同じ結果を出すため)
pub const BISECT_ITERATIONS: u32 = 24;

/// 気管から 1 つの区画への枝
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Branch {
    /// 区画の肺胞内圧(cmH2O)
    pub palv_cmh2o: f64,
    pub airway: Airway,
    /// 呼気の流量の頭打ち(L/s。`None` は頭打ちなし)
    pub qlim_lps: Option<f64>,
}

impl Branch {
    /// 気管の圧が `ptr_cmh2o` のときに、区画へ入る流量(L/s。吸気で正)
    pub fn flow_lps(&self, ptr_cmh2o: f64) -> f64 {
        self.airway
            .flow_lps(ptr_cmh2o, self.palv_cmh2o, self.qlim_lps)
    }
}

/// 気管の圧と、そこから決まる流量
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Trachea {
    pub ptr_cmh2o: f64,
    /// 区画へ入る流量(L/s。吸気で正)。使わない区画は 0
    pub q_lps: [f64; MAX_COMPARTMENTS],
    /// カフから外へ漏れる流量(L/s)
    pub q_cuff_lps: f64,
    /// Y ピースから気管への流量(L/s)= 区画の合計 + カフ漏れ
    pub q_y_lps: f64,
}

/// 気管の圧を解く。`branches` は 1 つか 2 つ
pub fn solve(py_cmh2o: f64, tube: &Tube, branches: &[Branch], cuff: Option<&Leak>) -> Trachea {
    match (branches, cuff) {
        ([branch], None) => solve_closed(py_cmh2o, tube, branch),
        _ => solve_bisect(py_cmh2o, tube, branches, cuff),
    }
}

/// 1 区画・カフ漏れなしの解(2 次方程式の解の公式)。
/// 吸気は `Py − Palv = (R1 + Rin)·q + K2·q²`、呼気は `Palv − Py = (R1 + Rex)·|q| + K2·q²`(頭打ちまで)
pub fn solve_closed(py_cmh2o: f64, tube: &Tube, branch: &Branch) -> Trachea {
    let dp_cmh2o = py_cmh2o - branch.palv_cmh2o;
    let magnitude = dp_cmh2o.abs();
    let series = |r_airway_cpls: f64| {
        let r_cpls = tube.r1_cpls + r_airway_cpls;
        2.0 * magnitude / (r_cpls + (r_cpls * r_cpls + 4.0 * tube.k2_cpls2 * magnitude).sqrt())
    };
    let q_lps = if dp_cmh2o >= 0.0 {
        series(branch.airway.rin_cpls)
    } else {
        let out_lps = series(branch.airway.rex_cpls);
        match branch.qlim_lps {
            Some(limit_lps) => -out_lps.min(limit_lps),
            None => -out_lps,
        }
    };
    let mut flows_lps = [0.0; MAX_COMPARTMENTS];
    flows_lps[0] = q_lps;
    Trachea {
        ptr_cmh2o: py_cmh2o - tube.dp_cmh2o(q_lps),
        q_lps: flows_lps,
        q_cuff_lps: 0.0,
        q_y_lps: q_lps,
    }
}

/// 二分法の解(区画が 2 つ・カフ漏れがあるとき)。1 区画でも使える
pub fn solve_bisect(
    py_cmh2o: f64,
    tube: &Tube,
    branches: &[Branch],
    cuff: Option<&Leak>,
) -> Trachea {
    // 解は、つながっている圧(Y ピース・各区画・カフ漏れがあれば大気)の最小と最大の間にある
    let mut low_cmh2o = py_cmh2o;
    let mut high_cmh2o = py_cmh2o;
    for branch in branches {
        low_cmh2o = low_cmh2o.min(branch.palv_cmh2o);
        high_cmh2o = high_cmh2o.max(branch.palv_cmh2o);
    }
    if cuff.is_some() {
        low_cmh2o = low_cmh2o.min(0.0);
        high_cmh2o = high_cmh2o.max(0.0);
    }
    let outflow_lps = |ptr_cmh2o: f64| {
        let to_lungs: f64 = branches.iter().map(|b| b.flow_lps(ptr_cmh2o)).sum();
        to_lungs + cuff.map_or(0.0, |leak| leak.flow_lps(ptr_cmh2o))
    };
    for _ in 0..BISECT_ITERATIONS {
        let mid_cmh2o = 0.5 * (low_cmh2o + high_cmh2o);
        // 余り = チューブから入る流量 − 気管から出ていく流量。気管の圧が上がると減る
        let residual_lps = tube.flow_lps(py_cmh2o - mid_cmh2o) - outflow_lps(mid_cmh2o);
        if residual_lps > 0.0 {
            low_cmh2o = mid_cmh2o;
        } else {
            high_cmh2o = mid_cmh2o;
        }
    }
    let ptr_cmh2o = 0.5 * (low_cmh2o + high_cmh2o);
    let mut flows_lps = [0.0; MAX_COMPARTMENTS];
    let mut total_lps = 0.0;
    for (flow_lps, branch) in flows_lps.iter_mut().zip(branches) {
        *flow_lps = branch.flow_lps(ptr_cmh2o);
        total_lps += *flow_lps;
    }
    let q_cuff_lps = cuff.map_or(0.0, |leak| leak.flow_lps(ptr_cmh2o));
    Trachea {
        ptr_cmh2o,
        q_lps: flows_lps,
        q_cuff_lps,
        // 量の保存のために、Y ピースの流量は「出ていく側の合計」で決める(二分法の余りを区画に押し込まない)
        q_y_lps: total_lps + q_cuff_lps,
    }
}

/// Y ピースの圧を 1 つの小さい刻みだけ進める(半陰)。
///
/// ```text
/// Py ← Py + (dt · F / Cc) / (1 + dt · G / Cc)
/// ```
///
/// `f_lps` は回路に入る正味の流量(いまの `Py` での値)、`g_lps_per_cmh2o` は `Py` が上がると
/// 正味の流量が減る傾きの見積もり。回路の時定数が刻みに近いので、陽に進めると振動する
pub fn step_py(py_cmh2o: f64, f_lps: f64, g_lps_per_cmh2o: f64, cc_lpc: f64, dt_s: f64) -> f64 {
    py_cmh2o + (dt_s * f_lps / cc_lpc) / (1.0 + dt_s * g_lps_per_cmh2o / cc_lpc)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn tube() -> Tube {
        Tube::new(7.5, 7.5, 0.0)
    }

    fn branch(palv_cmh2o: f64, w: f64, qlim_lps: Option<f64>) -> Branch {
        Branch {
            palv_cmh2o,
            airway: Airway::new(6.0, 9.0, w),
            qlim_lps,
        }
    }

    /// 解の公式の解は、チューブの式と気道の式の両方を満たす
    #[test]
    fn closed_form_satisfies_both_equations() {
        let tube = tube();
        for (py, palv) in [(25.0, 8.0), (5.0, 18.0), (7.0, 7.0), (0.0, 0.3)] {
            let branch = branch(palv, 1.0, None);
            let solution = solve_closed(py, &tube, &branch);
            let through_tube = tube.flow_lps(py - solution.ptr_cmh2o);
            let into_lung = branch.flow_lps(solution.ptr_cmh2o);
            assert!((through_tube - solution.q_y_lps).abs() < 1e-10);
            assert!((into_lung - solution.q_y_lps).abs() < 1e-10);
        }
    }

    /// 二分法は解の公式と合う(1 区画。吸気・呼気・頭打ちあり)
    #[test]
    fn bisection_matches_closed_form() {
        let tube = tube();
        for qlim in [None, Some(0.3)] {
            for (py, palv) in [
                (30.0, 5.0),
                (12.0, 11.0),
                (5.0, 25.0),
                (5.0, 6.0),
                (9.0, 9.0),
            ] {
                let branch = branch(palv, 1.0, qlim);
                let closed = solve_closed(py, &tube, &branch);
                let bisect = solve_bisect(py, &tube, &[branch], None);
                assert!(
                    (closed.q_y_lps - bisect.q_y_lps).abs() < 2e-6,
                    "Py {py} Palv {palv}: {} と {}",
                    closed.q_y_lps,
                    bisect.q_y_lps
                );
                // 頭打ちの間は気管の圧が決まらない側(気道)ではなく、チューブの式で決まる
                assert!((closed.ptr_cmh2o - bisect.ptr_cmh2o).abs() < 1e-5);
            }
        }
    }

    /// 2 区画の左右が同じ肺胞内圧なら、1 区画の解の公式と同じ
    #[test]
    fn two_equal_compartments_match_one() {
        let tube = tube();
        for (py, palv) in [(30.0, 5.0), (5.0, 25.0), (14.0, 13.5)] {
            let one = solve_closed(py, &tube, &branch(palv, 1.0, None));
            let two = solve(
                py,
                &tube,
                &[branch(palv, 0.55, None), branch(palv, 0.45, None)],
                None,
            );
            assert!((one.q_y_lps - two.q_y_lps).abs() < 2e-6);
            assert!((two.q_lps[0] - 0.55 * one.q_y_lps).abs() < 2e-6);
            assert!((two.q_lps[1] - 0.45 * one.q_y_lps).abs() < 2e-6);
        }
    }

    /// 左右の肺胞内圧が違えば、Y ピースの流量が 0 でも左右の間で気体が動く(振り子)
    #[test]
    fn unequal_compartments_exchange_gas() {
        let tube = tube();
        let branches = [branch(20.0, 0.55, None), branch(10.0, 0.45, None)];
        // Y ピースの流量が 0 になる Py を探すより、流量の釣り合いを確かめる
        let solution = solve(15.0, &tube, &branches, None);
        assert!(solution.q_lps[0] < 0.0);
        assert!(solution.q_lps[1] > 0.0);
        let through_tube = tube.flow_lps(15.0 - solution.ptr_cmh2o);
        assert!((through_tube - solution.q_y_lps).abs() < 1e-5);
        assert!(solution.ptr_cmh2o > 10.0 && solution.ptr_cmh2o < 20.0);
    }

    /// カフ漏れがあると、チューブを通る流量 = 区画へ入る流量 + 漏れ
    #[test]
    fn cuff_leak_balance() {
        let tube = tube();
        let cuff = Leak::new(1000, 50);
        let branch = branch(12.0, 1.0, None);
        let sealed = solve(25.0, &tube, &[branch], None);
        let leaking = solve(25.0, &tube, &[branch], Some(&cuff));
        assert!(leaking.q_cuff_lps > 0.0);
        assert!(leaking.ptr_cmh2o < sealed.ptr_cmh2o);
        assert!(leaking.q_y_lps > sealed.q_y_lps);
        assert!(leaking.q_lps[0] < sealed.q_lps[0]);
        let through_tube = tube.flow_lps(25.0 - leaking.ptr_cmh2o);
        assert!((through_tube - leaking.q_lps[0] - leaking.q_cuff_lps).abs() < 1e-5);
        // 気管が陰圧なら、カフから吸い込む
        let sucking = solve(
            -6.0,
            &tube,
            &[Branch {
                palv_cmh2o: -8.0,
                ..branch
            }],
            Some(&cuff),
        );
        assert!(sucking.q_cuff_lps < 0.0);
    }

    /// 半陰の積分は、刻みが時定数より長くても釣り合いの圧を行き過ぎない(振動しない)
    #[test]
    fn semi_implicit_step_does_not_overshoot() {
        // 呼気弁(Rexv 2)だけがつながった回路。Cc 0.5 mL/cmH2O で時定数 1 ms、刻みは 5 ms
        let (cc_lpc, rexv_cpls, peep) = (0.0005, 2.0, 5.0);
        let mut py = 30.0;
        let mut previous = py;
        for _ in 0..200 {
            let f = -(py - peep) / rexv_cpls;
            py = step_py(py, f, 1.0 / rexv_cpls, cc_lpc, 0.005);
            assert!(py >= peep - 1e-12 && py <= previous);
            previous = py;
        }
        assert!((py - peep).abs() < 1e-6);
    }
}
