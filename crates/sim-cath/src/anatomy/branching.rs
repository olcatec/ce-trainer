//! 分岐位置・開き方・側枝の発達の個人差。数値の根拠と比較は docs/research/cath-anatomy-variation.md。
//! 発生する枝の本数や、病変の有無で別の枝の乱数列を進めない。

use super::tree::{TreeBranch, TreePoint, TreeSpec};
use super::twigs::{HeartAxes, profile};
use crate::geom::{
    Vec3, add, add_scaled, cross, distance, dot, length, lerp, scale, smoothstep, sub, unit_or,
};
use crate::segment::Segment;
use sim_common::rng::Rng;

pub(super) fn weight(spec: &TreeSpec) -> f64 {
    let c = f64::from(spec.course_pct.min(100));
    c / (24.0 + 0.76 * c)
}

fn draw(spec: &TreeSpec, key: u64) -> impl FnMut() -> f64 {
    let mut rng = Rng::new(spec.seed ^ 0x4252_414e_4348 ^ key);
    move || f64::from(rng.below(10_001)) / 10_000.0
}

/// 3 つの一様乱数を合わせ、端ほど少ない分布にする。標準偏差は約 1。
fn deviation(mut next: impl FnMut() -> f64) -> f64 {
    2.0 * (next() + next() + next()) - 3.0
}

/// 分岐近くを回し、遠位の走行へ滑らかに戻す。起始から約 10 mm の向きで比較する。
fn rotate(points: &mut [TreePoint], center: Vec3, axis: Vec3, degrees: f64, span_mm: f64) {
    let mut mm = 0.0;
    let mut previous = center;
    let mut moved = Vec::new();
    for p in points.iter() {
        mm += distance(previous, p.position);
        if mm >= span_mm {
            moved.push(p.position);
            break;
        }
        previous = p.position;
        // 遠位までの横ずれは頭打ちにする。長い後下行枝が溝の手前で急に戻るのを避ける。
        let arm = libm::sqrt(1.0 + (mm / 13.0).powi(4));
        let angle = degrees.to_radians() * (1.0 - smoothstep(9.0, span_mm, mm)) / libm::sqrt(arm);
        let v = sub(p.position, center);
        let (c, s) = (libm::cos(angle), libm::sin(angle));
        let turned = add_scaled(scale(v, c), cross(axis, v), s);
        moved.push(add(
            center,
            add_scaled(turned, axis, dot(axis, v) * (1.0 - c)),
        ));
    }
    // もとの蛇行と回転が重なっても、戻り際に点が飛んだり詰まったりしない。
    let fraction = points
        .windows(2)
        .zip(moved.windows(2))
        .map(|(base, new)| {
            super::tortuosity::step_factor(
                sub(base[1].position, base[0].position),
                sub(new[1], new[0]),
            )
        })
        .fold(1.0, f64::min);
    for (p, q) in points.iter_mut().zip(moved) {
        p.position = lerp(p.position, q, fraction);
    }
}

/// 起始を移した後で、短い側枝の最初の制御点が中間点を追い越さないようにする。
pub(super) fn forward(origin: Vec3, p: Vec3, m: Vec3) -> (Vec3, Vec3) {
    let axis = unit_or(sub(m, origin), unit_or(sub(p, origin), [1.0, 0.0, 0.0]));
    let span = distance(origin, m).max(9.0);
    let along = dot(sub(p, origin), axis);
    let normal = sub(p, add_scaled(origin, axis, along));
    let at = add_scaled(origin, axis, along.clamp(span * 0.28, span * 0.57));
    let off = (0.22 * span / length(normal).max(0.01)).min(1.0);
    (add_scaled(at, normal, off), add_scaled(origin, axis, span))
}

fn opening(center: Vec3, a: Vec3, b: Vec3) -> (Vec3, f64) {
    let (a, b) = (sub(a, center), sub(b, center));
    let axis = cross(a, b);
    (
        unit_or(axis, [0.0; 3]),
        libm::atan2(length(axis), dot(a, b)).to_degrees(),
    )
}

pub(super) fn left_main(spec: &TreeSpec, lad: &mut [TreePoint], lcx: &mut [TreePoint]) {
    if spec.course_pct == 0 || lad.len() <= 10 || lcx.len() <= 9 {
        return;
    }
    let fork = lad[0].position;
    let (axis, angle) = opening(fork, lad[10].position, lcx[9].position);
    if length(axis) < 0.9 {
        return;
    }
    let (mean, spread) = if spec.ramus.unwrap_or(0) > 0 {
        (91.0, 24.0)
    } else {
        (75.0, 27.0)
    };
    let target = (mean + spread * deviation(draw(spec, 1))).clamp(33.0, 136.0);
    let change = weight(spec) * (target - angle).clamp(-54.0, 54.0);
    rotate(lad, fork, axis, -0.49 * change, 38.0);
    rotate(lcx, fork, axis, 0.58 * change, 38.0);
}

/// RV と AM の起始を、それぞれの区域の長さとともに動かす。十字部は固定する。
pub(super) fn right_landmarks(spec: &TreeSpec, points: &mut [TreePoint]) {
    let end = |s| points.iter().rposition(|p| p.segment == Some(s));
    let (Some(rv), Some(am), Some(last)) = (end(Segment::S1), end(Segment::S2), end(Segment::S3))
    else {
        return;
    };
    if spec.course_pct == 0 || last < 45 {
        return;
    }
    let mut next = draw(spec, 3);
    let offset = |f: f64| (weight(spec) * f).round() as isize;
    let shift = 13.0 * next() - 7.0;
    let rv = rv.saturating_add_signed(offset(shift)).clamp(14, last - 28);
    let am = am
        .saturating_add_signed(offset(0.35 * shift + 13.0 * next() - 7.0))
        .clamp(rv + 14, last - 14);
    for (i, p) in points[..=last].iter_mut().enumerate() {
        p.segment = Some(if i <= rv {
            Segment::S1
        } else if i <= am {
            Segment::S2
        } else {
            Segment::S3
        });
    }
}

/// 右優位の十字部で後下行枝の出る向きを変える。溝の走行は遠位で保つ。
pub(super) fn crux(spec: &TreeSpec, parent: &TreeBranch, at: usize, branch: &mut TreeBranch) {
    let Some(ahead) = parent.points.get(at + 10) else {
        return;
    };
    if spec.course_pct == 0 || branch.points.len() < 11 {
        return;
    }
    let center = parent.points[at].position;
    let (axis, angle) = opening(center, ahead.position, branch.points[9].position);
    let goal = (57.0 + 27.0 * deviation(draw(spec, 4))).clamp(28.0, 116.0);
    if length(axis) > 0.9 {
        rotate(
            &mut branch.points,
            center,
            axis,
            weight(spec) * (goal - angle).clamp(-34.0, 34.0),
            64.0,
        );
    }
}

/// 同じ幹から出る枝をまとめて配置する。距離の基点は左主幹部の分岐。
fn site(spec: &TreeSpec, name: &str) -> Option<(f64, usize)> {
    let mut next = draw(spec, 2);
    let s = 13.0 + 17.0 * next();
    let d1 = 10.0 + 23.0 * next();
    let d2 = (d1 + 16.0 + 33.0 * next()).max(s + 16.0);
    let d3 = d2 + 10.0 + 17.0 * next();
    let m1 = 12.0
        + (if spec.marginals == Some(1) {
            25.0
        } else {
            19.0
        }) * next();
    let m2 = m1 + 9.0 + 17.0 * next();
    let m3 = m2 + 8.0 + 11.0 * next();
    let d = spec.diagonals.unwrap_or(3).min(3) as usize;
    let m = spec.marginals.unwrap_or(3).min(3) as usize;
    Some(match name {
        "S1" => (s, 0),
        "D1" => (d1, d.saturating_sub(1)),
        "D2" => (d2, d.saturating_sub(2)),
        "D3" => (d3, 0),
        "M1" => (m1, m.saturating_sub(1)),
        "M2" => (m2, m.saturating_sub(2)),
        "M3" => (m3, 0),
        _ => return None,
    })
}

pub(super) fn attach(spec: &TreeSpec, name: &str, parent: &TreeBranch, old: usize) -> usize {
    let Some((target, remaining)) = site(spec, name).filter(|_| spec.course_pct > 0) else {
        return old;
    };
    let points = &parent.points;
    let start = points
        .iter()
        .rposition(|p| p.segment == Some(Segment::S5))
        .unwrap_or(0);
    let last = points.len().saturating_sub(10 + remaining * 7);
    if last <= start + 7 {
        return old;
    }
    let position = points[start].from_ostium_mm + target * f64::from(spec.heart.size_pct) / 100.0;
    let current = points[old].from_ostium_mm;
    let desired = current + weight(spec) * (position - current);
    points
        .partition_point(|p| p.from_ostium_mm < desired)
        .clamp(start + 7, last)
}

pub(super) struct Side {
    factor: f64,
    angle: f64,
    weight: f64,
}

impl Side {
    pub fn new(spec: &TreeSpec, name: &str) -> Option<Self> {
        if spec.course_pct == 0 {
            return None;
        }
        let (key, short, long, center, sd) = match name {
            "D1" => (10, 0.43, 1.60, 53.0, 21.0),
            "D2" => (11, 0.47, 1.39, 48.0, 18.0),
            "D3" => (12, 0.47, 1.17, 46.0, 18.0),
            "M1" => (20, 0.30, 1.42, 56.0, 29.0),
            "M2" => (21, 0.44, 1.18, 52.0, 22.0),
            "M3" => (22, 0.41, 1.08, 52.0, 20.0),
            "RM" => (30, 0.25, 0.85, 0.0, 0.0),
            _ => return None,
        };
        let mut next = draw(spec, key);
        let weight = weight(spec);
        let u = next();
        let reach = short + (long - short) * smoothstep(0.0, 1.0, u);
        let angle = (center + sd * deviation(next)).clamp(24.0, 108.0);
        Some(Self {
            factor: 1.0 + weight * (reach - 1.0),
            angle,
            weight,
        })
    }

    /// 表 7 の短・中・長の径を、側枝の伸び方に応じて補間する。
    pub fn diameter(&self, values: &[Option<f64>], medium: f64) -> f64 {
        let (column, span) = if self.factor < 1.0 {
            (0, 0.58)
        } else {
            (2, 0.4)
        };
        let end = values[column].unwrap_or(medium);
        medium + (end - medium) * ((self.factor - 1.0).abs() / span).min(1.0)
    }

    /// 起始の移動を心臓の長軸まわりの座標に移し、末梢ほどもとの領域に寄せる。
    pub fn control(&self, axes: &HeartAxes, old: Vec3, new: Vec3, p: Vec3, distal: bool) -> Vec3 {
        let (h0, a0, d0) = axes.local(old);
        let (h1, a1, d1) = axes.local(new);
        let (h, a, d) = axes.local(p);
        let delta = libm::atan2(libm::sin(a - a0), libm::cos(a - a0));
        let shift = if distal { 0.68 } else { 0.92 };
        let t = self.factor;
        let z = (h1 + (h - h0) * t + (h0 - h1) * (1.0 - shift) * t).max(0.14);
        let da = libm::atan2(libm::sin(a0 - a1), libm::cos(a0 - a1));
        let angle = a1 + (delta + da * (1.0 - shift)) * t;
        let radius = d1 / profile(h1) + (d / profile(h) - d0 / profile(h0)) * t.min(1.0);
        let moved = axes.world(z, angle, radius.max(5.0) * profile(z));
        lerp(p, moved, self.weight)
    }

    pub fn guide(&self, parent: &TreeBranch, at: usize, branch: &mut TreeBranch) {
        if branch.name == "RM" || branch.points.len() < 11 {
            return;
        }
        let Some(ahead) = parent.points.get(at + 10) else {
            return;
        };
        let center = parent.points[at].position;
        let (axis, angle) = opening(center, ahead.position, branch.points[9].position);
        if length(axis) > 0.9 {
            let change = self.weight * (self.angle - angle).clamp(-38.0, 38.0);
            rotate(&mut branch.points, center, axis, 1.06 * change, 38.0);
        }
    }
}
