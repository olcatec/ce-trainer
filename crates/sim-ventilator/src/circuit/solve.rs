//! 気管の圧 `Ptr` の解と、Y ピースの圧 `Py` の半陰の積分(docs/models/ventilator.md「解き方」)。
//!
//! 気管に量はためないので、`Ptr` は「チューブを通る流量 = 区画へ入る流量の合計 + カフ漏れ」になるように決める。
//! 左辺は `Ptr` が上がると減り、右辺は増えるので、解は 1 つ(呼気の流量の頭打ちがかかっていても同じ)。
//!
//! 解き方は 3 通り。どの道でも同じ解になる(下のテストで、二分法と突き合わせる)。
//!
//! - 1 区画でカフ漏れが無い: 2 次方程式の解の公式(頭打ちに当たるときは、流量を頭打ちの値に置いてチューブの式から圧を出す)。
//! - 2 区画で頭打ちもカフ漏れも無い: 区画ごとの流量の向きの組み合わせごとの 2 次方程式。
//! - そのほか: はさみ込みつきのニュートン法(`solve_newton`)。回数に上限があり、出発点は前の小さい刻みの解。
//!   同じ入力なら同じ演算の列になる(乱数にも時間にも頼らない)。
//!
//! 二分法(`solve_bisect`)は、突き合わせの基準として残してある(力学では使わない)。

use super::leak::Leak;
use super::tube::Tube;
use crate::lung::MAX_COMPARTMENTS;
use crate::lung::airway::Airway;

/// 二分法(突き合わせの基準)の回数
pub const BISECT_ITERATIONS: u32 = 60;
/// ニュートン法の回数の上限。はさみ込みの幅は、悪くても 1 回ごとに半分になる
pub const NEWTON_MAX_ITERATIONS: u32 = 40;
/// ニュートン法を終える、流量の余りの大きさ(L/s)。1e-12 L/s は、1 刻みの量で 1e-15 L
const NEWTON_RESIDUAL_LPS: f64 = 1e-12;
/// ニュートン法を終える、はさみ込みの幅(cmH2O)
const NEWTON_WIDTH_CMH2O: f64 = 1e-12;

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

    /// 区画へ入る流量(L/s)と、その気管の圧についての傾き(L/s/cmH2O)。頭打ちに当たっている間の傾きは 0
    pub fn flow_and_slope(&self, ptr_cmh2o: f64) -> (f64, f64) {
        let dp_cmh2o = ptr_cmh2o - self.palv_cmh2o;
        if dp_cmh2o >= 0.0 {
            let slope = 1.0 / self.airway.rin_cpls;
            return (dp_cmh2o * slope, slope);
        }
        let slope = 1.0 / self.airway.rex_cpls;
        let out_lps = -dp_cmh2o * slope;
        match self.qlim_lps {
            Some(limit_lps) if out_lps > limit_lps => (-limit_lps, 0.0),
            _ => (-out_lps, slope),
        }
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

/// 気管の圧を解く。`branches` は 1 つか 2 つ。`guess_cmh2o` は、前の小さい刻みの気管の圧(ニュートン法の出発点)
pub fn solve(
    py_cmh2o: f64,
    tube: &Tube,
    branches: &[Branch],
    cuff: Option<&Leak>,
    guess_cmh2o: f64,
) -> Trachea {
    match (branches, cuff) {
        ([branch], None) => solve_closed(py_cmh2o, tube, branch),
        ([first, second], None) if first.qlim_lps.is_none() && second.qlim_lps.is_none() => {
            solve_closed_pair(py_cmh2o, tube, first, second)
        }
        _ => solve_newton(py_cmh2o, tube, branches, cuff, guess_cmh2o),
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

/// 2 区画・頭打ちなし・カフ漏れなしの解(区画ごとの流量の向きの組み合わせごとの 2 次方程式)。
///
/// 向きの組み合わせを決めれば、区画へ入る流量の合計は `Ptr` の 1 次式 `A·Ptr − B`
/// (`A = Σ 1/R_i`、`B = Σ Palv_i/R_i`。`R_i` はその向きの抵抗)になり、
/// 肺胞内圧 `B/A`・抵抗 `1/A` の 1 区画と同じ 2 次方程式になる。
/// 組み合わせは、`Ptr` が 2 つの肺胞内圧の「上・間・下」のどこにあるかの 3 通り。
/// 余り(チューブから入る流量 − 区画へ出ていく流量)は `Ptr` について単調に減るので、
/// 2 つの肺胞内圧での余りの符号で、どこにあるかが決まる(試して確かめ直す必要が無い)
pub fn solve_closed_pair(py_cmh2o: f64, tube: &Tube, first: &Branch, second: &Branch) -> Trachea {
    let low_cmh2o = first.palv_cmh2o.min(second.palv_cmh2o);
    let high_cmh2o = first.palv_cmh2o.max(second.palv_cmh2o);
    let residual_lps = |ptr_cmh2o: f64| {
        tube.flow_lps(py_cmh2o - ptr_cmh2o) - first.flow_lps(ptr_cmh2o) - second.flow_lps(ptr_cmh2o)
    };
    // その区画が吸気の向きか(`Ptr` が肺胞内圧以上か)
    let (first_in, second_in) = if residual_lps(high_cmh2o) >= 0.0 {
        (true, true)
    } else if residual_lps(low_cmh2o) >= 0.0 {
        // 間: 肺胞内圧の低い側だけが吸気(左右の間で気体が動く)
        (
            first.palv_cmh2o <= second.palv_cmh2o,
            second.palv_cmh2o < first.palv_cmh2o,
        )
    } else {
        (false, false)
    };
    let resistance = |branch: &Branch, inward: bool| {
        if inward {
            branch.airway.rin_cpls
        } else {
            branch.airway.rex_cpls
        }
    };
    let (r_first, r_second) = (resistance(first, first_in), resistance(second, second_in));
    let a = 1.0 / r_first + 1.0 / r_second;
    let b = first.palv_cmh2o / r_first + second.palv_cmh2o / r_second;
    // 肺胞内圧 B/A・抵抗 1/A の 1 区画として、チューブと直列に解く
    let dp_cmh2o = py_cmh2o - b / a;
    let magnitude = dp_cmh2o.abs();
    let r_cpls = tube.r1_cpls + 1.0 / a;
    let q_abs_lps =
        2.0 * magnitude / (r_cpls + (r_cpls * r_cpls + 4.0 * tube.k2_cpls2 * magnitude).sqrt());
    let q_total_lps = if dp_cmh2o < 0.0 {
        -q_abs_lps
    } else {
        q_abs_lps
    };
    let ptr_cmh2o = (q_total_lps + b) / a;
    let mut flows_lps = [0.0; MAX_COMPARTMENTS];
    flows_lps[0] = (ptr_cmh2o - first.palv_cmh2o) / r_first;
    flows_lps[1] = (ptr_cmh2o - second.palv_cmh2o) / r_second;
    Trachea {
        ptr_cmh2o,
        q_lps: flows_lps,
        q_cuff_lps: 0.0,
        // 量の保存のために、Y ピースの流量は区画の合計で決める(丸めの差を区画に押し込まない)
        q_y_lps: flows_lps[0] + flows_lps[1],
    }
}

/// 解が入っている圧の幅: つながっている圧(Y ピース・各区画・カフ漏れがあれば大気)の最小と最大の間
fn bracket(py_cmh2o: f64, branches: &[Branch], cuff: Option<&Leak>) -> (f64, f64) {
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
    (low_cmh2o, high_cmh2o)
}

/// 気管の圧での流量から、解の形を作る
fn trachea_at(ptr_cmh2o: f64, branches: &[Branch], cuff: Option<&Leak>) -> Trachea {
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
        // 量の保存のために、Y ピースの流量は「出ていく側の合計」で決める(解の余りを区画に押し込まない)
        q_y_lps: total_lps + q_cuff_lps,
    }
}

/// はさみ込みつきのニュートン法の解(頭打ちのある 2 区画・カフ漏れがあるとき)。どの場合でも使える。
///
/// 余り `r(Ptr)` = チューブから入る流量 − 気管から出ていく流量 は、`Ptr` について単調に減る(折れ目はある)。
/// 解をはさむ幅 `[low, high]` を持ち、ニュートン法の次の点が幅の外に出たら、幅の中点を使う。
/// 終わるのは、余りが 1e-12 L/s 以下・幅が 1e-12 cmH2O 以下・回数の上限のどれか。
/// 出発点 `guess_cmh2o` は前の小さい刻みの解で、近ければ 1〜3 回で終わる。解は出発点に依らない(余りの大きさの中で)
pub fn solve_newton(
    py_cmh2o: f64,
    tube: &Tube,
    branches: &[Branch],
    cuff: Option<&Leak>,
    guess_cmh2o: f64,
) -> Trachea {
    let (mut low_cmh2o, mut high_cmh2o) = bracket(py_cmh2o, branches, cuff);
    // 出発点を幅の中に収める(有限でない出発点は、幅の中点にする)
    let mut ptr_cmh2o = if guess_cmh2o >= low_cmh2o && guess_cmh2o <= high_cmh2o {
        guess_cmh2o
    } else {
        0.5 * (low_cmh2o + high_cmh2o)
    };
    for _ in 0..NEWTON_MAX_ITERATIONS {
        let q_tube_lps = tube.flow_lps(py_cmh2o - ptr_cmh2o);
        let mut out_lps = 0.0;
        let mut out_slope = 0.0;
        for branch in branches {
            let (flow_lps, slope) = branch.flow_and_slope(ptr_cmh2o);
            out_lps += flow_lps;
            out_slope += slope;
        }
        if let Some(leak) = cuff {
            out_lps += leak.flow_lps(ptr_cmh2o);
            out_slope += leak.slope_lps_per_cmh2o(ptr_cmh2o);
        }
        let residual_lps = q_tube_lps - out_lps;
        if residual_lps > 0.0 {
            low_cmh2o = ptr_cmh2o;
        } else {
            high_cmh2o = ptr_cmh2o;
        }
        if residual_lps.abs() <= NEWTON_RESIDUAL_LPS || high_cmh2o - low_cmh2o <= NEWTON_WIDTH_CMH2O
        {
            break;
        }
        // 余りの傾きは −(チューブの傾き + 出ていく側の傾き)。チューブの傾きは正なので、0 にならない
        let slope = tube.conductance(q_tube_lps) + out_slope;
        let next_cmh2o = ptr_cmh2o + residual_lps / slope;
        ptr_cmh2o = if next_cmh2o > low_cmh2o && next_cmh2o < high_cmh2o {
            next_cmh2o
        } else {
            0.5 * (low_cmh2o + high_cmh2o)
        };
    }
    trachea_at(ptr_cmh2o, branches, cuff)
}

/// 二分法の解。突き合わせの基準(力学では使わない)
pub fn solve_bisect(
    py_cmh2o: f64,
    tube: &Tube,
    branches: &[Branch],
    cuff: Option<&Leak>,
) -> Trachea {
    let (mut low_cmh2o, mut high_cmh2o) = bracket(py_cmh2o, branches, cuff);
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
    trachea_at(0.5 * (low_cmh2o + high_cmh2o), branches, cuff)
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
                py,
            );
            assert!((one.q_y_lps - two.q_y_lps).abs() < 1e-12);
            assert!((two.q_lps[0] - 0.55 * one.q_y_lps).abs() < 1e-12);
            assert!((two.q_lps[1] - 0.45 * one.q_y_lps).abs() < 1e-12);
        }
    }

    /// 2 区画の解(向きの組み合わせごとの 2 次方程式)は、二分法と合う。
    /// 両方が吸気・両方が呼気・片方ずつ(左右の間で気体が動く)・境目(気管の圧が肺胞内圧と同じ)を通す。
    /// 吸気と呼気で抵抗が違うので、向きを取り違えると合わない
    #[test]
    fn pair_closed_form_matches_bisection() {
        for tube in [tube(), Tube::new(6.0, 5.0, 3.0), Tube::new(12.0, 12.0, 0.0)] {
            for (py, right, left) in [
                (30.0, 5.0, 6.0),
                (30.0, 12.0, 4.0),
                (5.0, 25.0, 22.0),
                (5.0, 9.0, 30.0),
                (15.0, 20.0, 10.0),
                (15.0, 10.0, 20.0),
                (12.0, 12.0, 12.0),
                (12.0, 12.0, 3.0),
                (12.0, 40.0, 12.0),
                (-3.0, -8.0, 2.0),
                (0.0, 0.0, 1e-7),
                (7.0, 7.0 + 1e-9, 7.0 - 1e-9),
            ] {
                let branches = [branch(right, 0.55, None), branch(left, 0.45, None)];
                let closed = solve_closed_pair(py, &tube, &branches[0], &branches[1]);
                let bisect = solve_bisect(py, &tube, &branches, None);
                let name = format!("Py {py} 右 {right} 左 {left}");
                assert!(
                    (closed.ptr_cmh2o - bisect.ptr_cmh2o).abs() < 1e-5,
                    "{name}: 気管の圧 {} と {}",
                    closed.ptr_cmh2o,
                    bisect.ptr_cmh2o
                );
                assert!((closed.q_y_lps - bisect.q_y_lps).abs() < 2e-6, "{name}");
                for i in 0..2 {
                    assert!((closed.q_lps[i] - bisect.q_lps[i]).abs() < 2e-6, "{name}");
                    // 区画の流量は、気道の式を満たす
                    let expected = branches[i].flow_lps(closed.ptr_cmh2o);
                    assert!((closed.q_lps[i] - expected).abs() < 1e-10, "{name}");
                }
                // チューブの式も満たす
                let through_tube = tube.flow_lps(py - closed.ptr_cmh2o);
                assert!((through_tube - closed.q_y_lps).abs() < 1e-9, "{name}");
            }
        }
    }

    /// `solve` は、条件に合う速い道を選ぶ。頭打ちのある 2 区画・カフ漏れはニュートン法
    #[test]
    fn solve_picks_the_matching_path() {
        let tube = tube();
        let pair = [branch(20.0, 0.55, None), branch(10.0, 0.45, None)];
        assert_eq!(
            solve(15.0, &tube, &pair, None, 0.0),
            solve_closed_pair(15.0, &tube, &pair[0], &pair[1])
        );
        let limited = [branch(20.0, 0.55, Some(0.2)), branch(10.0, 0.45, None)];
        assert_eq!(
            solve(5.0, &tube, &limited, None, 7.0),
            solve_newton(5.0, &tube, &limited, None, 7.0)
        );
        let cuff = Leak::new(1000, 50);
        assert_eq!(
            solve(15.0, &tube, &pair, Some(&cuff), 12.0),
            solve_newton(15.0, &tube, &pair, Some(&cuff), 12.0)
        );
        // 1 区画は、頭打ちに当たっても解の公式(流量を頭打ちの値に置き、チューブの式から圧を出す)
        let one = branch(25.0, 1.0, Some(0.3));
        let closed = solve(5.0, &tube, &[one], None, 0.0);
        assert_eq!(closed, solve_closed(5.0, &tube, &one));
        assert_eq!(closed.q_y_lps, -0.3);
        assert!((closed.ptr_cmh2o - (5.0 + tube.dp_cmh2o(0.3))).abs() < 1e-12);
    }

    /// 左右の肺胞内圧が違えば、Y ピースの流量が 0 でも左右の間で気体が動く(振り子)
    #[test]
    fn unequal_compartments_exchange_gas() {
        let tube = tube();
        let branches = [branch(20.0, 0.55, None), branch(10.0, 0.45, None)];
        // Y ピースの流量が 0 になる Py を探すより、流量の釣り合いを確かめる
        let solution = solve(15.0, &tube, &branches, None, 15.0);
        assert!(solution.q_lps[0] < 0.0);
        assert!(solution.q_lps[1] > 0.0);
        let through_tube = tube.flow_lps(15.0 - solution.ptr_cmh2o);
        assert!((through_tube - solution.q_y_lps).abs() < 1e-9);
        assert!(solution.ptr_cmh2o > 10.0 && solution.ptr_cmh2o < 20.0);
    }

    /// カフ漏れがあると、チューブを通る流量 = 区画へ入る流量 + 漏れ
    #[test]
    fn cuff_leak_balance() {
        let tube = tube();
        let cuff = Leak::new(1000, 50);
        let branch = branch(12.0, 1.0, None);
        let sealed = solve(25.0, &tube, &[branch], None, 25.0);
        let leaking = solve(25.0, &tube, &[branch], Some(&cuff), 25.0);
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
            -6.0,
        );
        assert!(sucking.q_cuff_lps < 0.0);
    }

    /// ニュートン法は、二分法(60 回)と同じ解に着く。出発点(遠い・近い・幅の外・有限でない)に依らず、
    /// 頭打ちの折れ目・カフ漏れ・向きの境目でも合う
    #[test]
    fn newton_matches_bisection() {
        let cuff = Leak::new(1500, 50);
        for tube in [tube(), Tube::new(6.0, 4.5, 3.0), Tube::new(8.0, 8.0, 0.0)] {
            for (py, right, left, limit) in [
                (30.0, 5.0, 6.0, Some(0.2)),
                (5.0, 25.0, 22.0, Some(0.2)),
                (5.0, 25.0, 22.0, Some(0.05)),
                (5.0, 9.0, 30.0, Some(0.4)),
                (15.0, 20.0, 10.0, Some(0.1)),
                (12.0, 12.0, 12.0, Some(0.3)),
                (0.0, 8.0, 7.0, Some(0.25)),
                (-3.0, -8.0, 2.0, None),
                (25.0, 10.0, 10.0, None),
                (5.0, 5.0 + 1e-9, 5.0, Some(0.2)),
            ] {
                let branches = [branch(right, 0.55, limit), branch(left, 0.45, limit)];
                for leak in [None, Some(&cuff)] {
                    let bisect = solve_bisect(py, &tube, &branches, leak);
                    for guess in [py, right, -50.0, 80.0, bisect.ptr_cmh2o + 1e-6, f64::NAN] {
                        let newton = solve_newton(py, &tube, &branches, leak, guess);
                        let name = format!("Py {py} 右 {right} 左 {left} 出発点 {guess}");
                        assert!(
                            (newton.ptr_cmh2o - bisect.ptr_cmh2o).abs() < 1e-8,
                            "{name}: {} と {}",
                            newton.ptr_cmh2o,
                            bisect.ptr_cmh2o
                        );
                        assert!((newton.q_y_lps - bisect.q_y_lps).abs() < 1e-8, "{name}");
                        // 量の保存: Y ピースの流量 = 区画の合計 + カフ漏れ
                        let total = newton.q_lps[0] + newton.q_lps[1] + newton.q_cuff_lps;
                        assert!((newton.q_y_lps - total).abs() < 1e-15, "{name}");
                    }
                }
            }
        }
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
