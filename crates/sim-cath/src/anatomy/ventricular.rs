//! 右室前壁・鋭縁と後室間溝を補う枝、回旋枝の第2後側壁枝。
//! 房室溝上の親に合わせ、心尖側へ下りながら心外膜に沿わせる。

use core::f64::consts::{PI, TAU};
use sim_common::rng::Rng;

use super::clearance::Space;
use super::tree::{TreeBranch, TreePoint, TreeSpec};
use super::twigs::{HeartAxes, profile};
use crate::geom::{Curve, smoothstep};
use crate::segment::{Dominance, Segment};

/// 角度は長軸まわりの rad。h は心尖 0、心基部 1。
struct Course {
    tip_h: f64,
    turn: f64,
    bow: f64,
    radius_mm: f64,
    phase: f64,
}

impl Course {
    fn path(
        &self,
        axes: &HeartAxes,
        source: TreePoint,
        name: &str,
        bend: f64,
        groove: Option<(f64, f64, f64)>,
    ) -> Vec<TreePoint> {
        let (h, a, depth) = axes.local(source.position);
        let r = self.radius_mm.min(0.8 * source.radius_mm);
        let controls: [_; 13] = std::array::from_fn(|i| {
            let t = i as f64 / 12.0;
            let z = h + (self.tip_h - h) * t;
            let wave = libm::sin(PI * t);
            // 鋭縁枝と右室枝は房室溝から離れた後で曲がる。起点と終点は保つ。
            let drift = if matches!(name, "AM" | "RV") {
                let cycles = 1.55 + 0.54 * libm::cos(self.phase);
                let shift = 0.075 * libm::sin(PI * t) * libm::sin(self.phase);
                let width = 0.055 + 0.022 * libm::sin(self.phase + 1.0);
                width * wave * libm::sin(self.phase + TAU * (cycles * t + shift))
            } else {
                0.035 * wave * libm::sin(self.phase + TAU * t)
            };
            let mut theta = a + self.turn * t + bend * wave + drift;
            let mut d = depth * profile(z) / profile(h);
            // 後室間溝に入る枝は、溝へ寄せてから弧長と太さを計算する。
            if let Some((end_h, angle, radius)) = groove {
                let weight = smoothstep(0.0, end_h - self.tip_h, end_h - z);
                theta += weight * angle_delta(angle, theta);
                d += weight * (radius * profile(z) / profile(end_h) - d);
            }
            axes.world(z, theta, d)
        });
        let line = Curve::through(&controls, 1.0);
        let inset = 0.6 * source.radius_mm;
        let length = line.total() - inset;
        if length < 5.0 {
            return vec![];
        }
        let steps = length.round() as usize;
        (0..=steps)
            .map(|i| {
                let t = i as f64 / steps as f64;
                let s = inset + length * t;
                let radius_mm = r * (1.0 - 0.64 * t * (0.6 + 0.4 * t));
                TreePoint {
                    position: line.at(s),
                    from_ostium_mm: source.from_ostium_mm + s,
                    radius_mm,
                    normal_radius_mm: radius_mm,
                    segment: (name == "CI").then_some(Segment::S14),
                    ..source
                }
            })
            .collect()
    }

    fn place(
        &self,
        axes: &HeartAxes,
        branches: &mut Vec<TreeBranch>,
        space: &mut Space,
        origin: (usize, usize),
        name: &'static str,
    ) {
        let source = branches[origin.0].points[origin.1];
        let paths = [
            self.bow,
            self.bow * 0.5,
            0.0,
            -0.08,
            0.08,
            -0.18,
            0.18,
            -0.26,
            0.26,
        ]
        .into_iter()
        .map(|bend| self.path(axes, source, name, bend, None));
        space.place(branches, origin, name, paths);
    }
}

fn angle_delta(to: f64, from: f64) -> f64 {
    libm::atan2(libm::sin(to - from), libm::cos(to - from))
}

fn draw(rng: &mut Rng) -> f64 {
    f64::from(rng.below(10_001)) / 10_000.0
}

pub(super) fn grow(
    branches: &mut Vec<TreeBranch>,
    axes: &HeartAxes,
    spec: &TreeSpec,
    ci_phase: Option<[f64; 2]>,
) {
    let mut space = Space::new(branches);
    if let Some(phase) = ci_phase {
        left_lateral(branches, axes, spec, &mut space, phase);
    }
    let Some(rca) = branches.iter().position(|b| b.name == "RCA") else {
        return;
    };
    let trunk = &branches[rca].points;
    let last = |seg| trunk.iter().rposition(|p| p.segment == Some(seg));
    let (Some(rv), Some(am), Some(distal)) =
        (last(Segment::S1), last(Segment::S2), last(Segment::S3))
    else {
        return;
    };
    let local = |i: usize| axes.local(trunk[i].position);
    let (h, a, _) = local(am);
    let (hv, av, _) = local(rv);
    let forward = libm::sin(a - av).signum();
    let mut rng = Rng::new(spec.seed ^ 0x5256_414d);
    let reach = spec.pd_reach_pct.unwrap_or(75);
    let diagonal = spec.dominance == Dominance::Right && reach < 50 && rng.below(100) < 39;
    // 同じ面を担当する枝の発達を連動させる。#1/#2 と #2/#3 の境界は動かさない。
    let strength = draw(&mut rng) * if diagonal { 0.55 } else { 1.0 };
    let scale = (f64::from(spec.size_pct.rca) / 100.0).clamp(0.7, 1.3);
    let marginal = Course {
        tip_h: (h - 0.34 - 0.42 * strength).max(0.085),
        turn: forward * (0.11 - 0.42 * draw(&mut rng)),
        bow: forward * (0.09 + 0.11 * draw(&mut rng)),
        radius_mm: (0.61 + 0.41 * strength) * scale,
        phase: TAU * draw(&mut rng),
    };
    marginal.place(axes, branches, &mut space, (rca, am), "AM");
    let anterior = Course {
        tip_h: (hv - 0.28 - 0.22 * draw(&mut rng) + 0.09 * strength).max(0.25),
        turn: forward * (0.18 - 0.52 * draw(&mut rng)),
        bow: forward * (0.04 + 0.09 * draw(&mut rng)),
        radius_mm: (0.51 + 0.24 * draw(&mut rng)) * scale,
        phase: TAU * draw(&mut rng),
    };
    anterior.place(axes, branches, &mut space, (rca, rv), "RV");
    if diagonal {
        posterior_diagonal(branches, axes, &mut space, rca, am, distal, &mut rng);
    }
}

/// 短い後下行枝の先を補う右後対角枝。十字部の手前から斜めに内側へ下り、
/// 末梢は後室間溝に沿う。LAD や後下行枝への側副路にはしない。
fn posterior_diagonal(
    branches: &mut Vec<TreeBranch>,
    axes: &HeartAxes,
    space: &mut Space,
    rca: usize,
    am: usize,
    distal: usize,
    rng: &mut Rng,
) {
    let Some(pd) = branches.iter().find(|b| b.name == "RD") else {
        return;
    };
    let Some(&last) = pd.points.last() else {
        return;
    };
    let (end_h, angle, depth) = axes.local(last.position);
    let tip_h = (0.09 + 0.10 * draw(rng)).min(end_h * 0.6);
    let phase = TAU * draw(rng);
    let radius = 0.60 + 0.25 * draw(rng);
    let first = 0.28 + 0.23 * draw(rng);
    for part in [first, 0.25, 0.55] {
        let at = am + ((distal - am) as f64 * part).round() as usize;
        if at <= am + 6 || at + 7 >= distal {
            continue;
        }
        let source = branches[rca].points[at];
        let (_, a, _) = axes.local(source.position);
        let turn = angle_delta(angle, a);
        let route = Course {
            tip_h,
            turn,
            bow: -0.08 * turn.signum(),
            radius_mm: radius,
            phase,
        };
        let before = branches.len();
        let paths = [0.0, -0.07, 0.07].into_iter().map(|offset| {
            route.path(
                axes,
                source,
                "PRDA",
                route.bow + offset,
                Some((end_h, angle, depth)),
            )
        });
        space.place(branches, (rca, at), "PRDA", paths);
        if branches.len() > before {
            break;
        }
    }
}

/// #14 の代表となる CP を残し、LCx の残る長さと鈍縁枝の発達に応じて CI を追加する。
fn left_lateral(
    branches: &mut Vec<TreeBranch>,
    axes: &HeartAxes,
    spec: &TreeSpec,
    space: &mut Space,
    phase: [f64; 2],
) {
    let Some((lcx, at)) = branches
        .iter()
        .find(|b| b.name == "CP")
        .and_then(|b| b.parent)
    else {
        return;
    };
    let end = branches[lcx].points.len() - 1;
    let balanced = spec.dominance == Dominance::Balanced;
    let reserve = if balanced { 0 } else { 7 };
    if end < at + 7 + reserve {
        return;
    }
    let room = end - reserve - at;
    let weight = (room as f64 / 28.0 + 0.20 - 0.1 * f64::from(spec.marginals.unwrap_or(1)))
        .clamp(0.25, 0.90);
    if spec.marginals.is_some() && phase[0] / TAU > weight {
        return;
    }
    let fork = if balanced {
        end
    } else {
        at + 7 + ((room - 7) as f64 * (0.45 + 0.36 * phase[1] / TAU)).round() as usize
    };
    let (h, a, _) = axes.local(branches[lcx].points[fork].position);
    let toward = libm::sin(a - axes.local(branches[lcx].points[at].position).1).signum();
    let growth = phase[0] / TAU;
    let route = Course {
        tip_h: (h - 0.30 - 0.29 * growth).max(0.14),
        turn: toward * (if balanced { 0.36 } else { 0.04 } + 0.20 * libm::cos(phase[1])),
        bow: toward * 0.10,
        radius_mm: 0.62 + 0.24 * growth,
        phase: phase[1],
    };
    route.place(axes, branches, space, (lcx, fork), "CI");
}
