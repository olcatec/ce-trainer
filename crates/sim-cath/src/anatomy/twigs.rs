//! 細い枝(論文の表に無い小枝)。実際の造影では、主な枝の間に、径 0.5〜1 mm の小枝がたくさん見える。
//! 種から、心外膜の枝(左主幹部と中隔枝を除く)に沿って、心臓の表面を走る小枝を生やす。
//!
//! - 間隔は 6〜14 mm(多さ `twigs_pct` で変える)。起始の半径は親の 0.28〜0.45 倍(0.25〜0.5 mm)
//! - 長さは 10〜40 mm(親が太いほど長い)。先へ細くなる
//! - 心臓の軸のまわりの座標(高さ h・角度・軸からの距離)で、親の向きから 35〜75° 開いて進み、心尖の側へゆるく曲がる。
//!   房室間溝を走る枝(回旋枝・右冠動脈)の小枝は、心尖の側へ出る(心室の枝)
//! - 2 段目(`twig2`): 太めの小枝(起始の半径 0.32 mm 以上・長さ 18 mm 以上)の中ほどから、さらに細い枝を 1〜2 本
//!   (起始の半径 0.15〜0.3 mm・長さ 5〜14 mm)
//! - 中隔枝の小枝(`septal-twig`): 中隔枝から 8〜14 mm ごと(多さで変える)に、中隔の面(中隔枝と心臓の軸を含む面)の中で
//!   35〜65° 開いて、まっすぐに近く 6〜15 mm 伸ばす(中隔枝は心筋の中を走るので、表面には沿わせない)
//! - 後方中隔穿通枝(`posterior-septal`): 後下行枝から心室中隔内へ向け、心外膜の小枝と別に作る。
//! - 番号の無い枝(区域は None)。流れは親から受け継ぐ(病変の先の小枝は遅れて染まる)
//!
//! 形は表示用で、採点とハッシュには使わない。値は目安(監修の前)。

use sim_common::rng::Rng;

use super::tree::{HeartFit, TreeBranch, TreePoint};
use crate::geom::{Vec3, add_scaled, cross, dot, length, lerp, sub, unit_or};
use crate::segment::Segment;

/// 小枝を出す親の、いちばん細い半径(mm)
const PARENT_MIN_RADIUS_MM: f64 = 0.55;
/// 小枝の起始の半径の範囲(mm)と、先の細さ(起始に対する割合)
const RADIUS_MM: (f64, f64) = (0.25, 0.5);
const TIP_FRACTION: f64 = 0.45;
/// 多さ 100 のときの間隔(mm)
const SPACING_MM: (f64, f64) = (6.0, 14.0);

/// 小枝の段ごとの大きさ: 起始の半径(親の半径に対する割合の範囲・mm での範囲)と長さ(mm の範囲)
struct Size {
    factor: (f64, f64),
    radius: (f64, f64),
    length: (f64, f64),
}

const FIRST: Size = Size {
    factor: (0.28, 0.45),
    radius: RADIUS_MM,
    length: (10.0, 40.0),
};
const SECOND: Size = Size {
    factor: (0.55, 0.75),
    radius: (0.15, 0.3),
    length: (7.0, 20.0),
};
/// 2 段目を出す小枝の、起始の半径と長さの下限
const SECOND_FROM: (f64, usize) = (0.32, 18);
/// 中隔枝の小枝: 間隔・起始の半径・長さ(mm)
const SEPTAL_SPACING_MM: (f64, f64) = (8.0, 14.0);
const SEPTAL_RADIUS_MM: (f64, f64) = (0.15, 0.35);
const SEPTAL_LENGTH_MM: (f64, f64) = (6.0, 15.0);

/// 心臓の軸のまわりの座標
pub(super) struct HeartAxes {
    apex: Vec3,
    axis: Vec3,
    left: Vec3,
    third: Vec3,
    length: f64,
}

impl HeartAxes {
    pub(super) fn new(heart: &HeartFit) -> Self {
        let along = sub(heart.frame.base, heart.frame.apex);
        let length = length(along).max(1.0);
        let axis = unit_or(along, [0.0, 0.0, 1.0]);
        let left = unit_or(
            add_scaled(heart.frame.left, axis, -dot(heart.frame.left, axis)),
            [1.0, 0.0, 0.0],
        );
        HeartAxes {
            apex: heart.frame.apex,
            axis,
            left,
            third: cross(axis, left),
            length,
        }
    }

    /// (h, 角度 rad, 軸からの距離)
    pub(super) fn local(&self, p: Vec3) -> (f64, f64, f64) {
        let rel = sub(p, self.apex);
        let x = dot(rel, self.left);
        let y = dot(rel, self.third);
        (
            dot(rel, self.axis) / self.length,
            libm::atan2(y, x),
            libm::sqrt(x * x + y * y),
        )
    }

    pub(super) fn world(&self, h: f64, angle: f64, distance: f64) -> Vec3 {
        let p = add_scaled(self.apex, self.axis, h * self.length);
        let p = add_scaled(p, self.left, distance * libm::cos(angle));
        add_scaled(p, self.third, distance * libm::sin(angle))
    }
}

/// 心室の卵形の断面の大きさ(房室弁輪で 1、心尖で 0 へ)。小枝が表面に沿って細る心尖へ近づくときに使う
pub(super) fn profile(h: f64) -> f64 {
    if h >= 1.0 {
        1.0
    } else {
        let x = 1.0 - h.max(0.0);
        libm::sqrt((1.0 - x * x).max(0.04))
    }
}

/// 一様な値(0〜1)
fn unit(rng: &mut Rng) -> f64 {
    f64::from(rng.below(10_001)) / 10_000.0
}

/// 小枝を足す。`amount_pct` は多さ(0 で足さない)
pub fn grow(branches: &mut Vec<TreeBranch>, heart: &HeartFit, amount_pct: u32, seed: u64) {
    if amount_pct == 0 {
        return;
    }
    let density = f64::from(amount_pct.min(100)) / 100.0;
    let mut rng = Rng::new(seed ^ 0x5457_4947);
    let axes = HeartAxes::new(heart);
    let parents = branches.len();
    for b in 0..parents {
        if is_septal(&branches[b]) {
            septal_twigs(branches, b, axes.axis, density, &mut rng);
            continue; // 中隔枝は心筋の中を走る(表面の小枝は出さない)
        }
        let mut s = SPACING_MM.0 + unit(&mut rng) * (SPACING_MM.1 - SPACING_MM.0);
        let count = branches[b].points.len();
        let mut i = 8;
        while i + 6 < count {
            let gap =
                (SPACING_MM.0 + unit(&mut rng) * (SPACING_MM.1 - SPACING_MM.0)) / density.max(0.1);
            s -= 1.0;
            if s > 0.0 {
                i += 1;
                continue;
            }
            s = gap;
            let parent = branches[b].points[i];
            if parent.radius_mm < PARENT_MIN_RADIUS_MM || parent.segment == Some(Segment::S5) {
                i += 1;
                continue;
            }
            let twig = sprout(&axes, &branches[b], i, &FIRST, &mut rng);
            if let Some(mut twig) = twig {
                twig.parent = Some((b, i));
                branches.push(twig);
            }
            i += 1;
        }
    }
    // 2 段目: 太めの小枝の中ほどから
    let firsts = branches.len();
    for b in parents..firsts {
        let twig = &branches[b];
        if twig.name != "twig"
            || twig.points[0].radius_mm < SECOND_FROM.0
            || twig.points.len() < SECOND_FROM.1
        {
            continue;
        }
        let count = 1 + rng.below(2) as usize;
        for _ in 0..count {
            let len = branches[b].points.len();
            let at = ((0.35 + 0.4 * unit(&mut rng)) * len as f64) as usize;
            if let Some(mut child) =
                sprout(&axes, &branches[b], at.clamp(2, len - 3), &SECOND, &mut rng)
            {
                child.name = "twig2";
                child.parent = Some((b, at.clamp(2, len - 3)));
                branches.push(child);
            }
        }
    }
    // 他の小枝の乱数列は変えない。左優位では #15 から同じように分ける。
    if let Some(b) = branches[..parents]
        .iter()
        .position(|p| matches!(p.name, "RD" | "CD"))
    {
        posterior_septals(
            branches,
            b,
            &axes,
            density,
            &mut Rng::new(seed ^ 0x5044_5345),
        );
    }
}

fn posterior_septals(
    branches: &mut Vec<TreeBranch>,
    b: usize,
    axes: &HeartAxes,
    density: f64,
    rng: &mut Rng,
) {
    let parent = &branches[b];
    let mut offsets = Vec::new();
    let first_mm = parent.points[0].from_ostium_mm;
    let end_mm = parent.points[parent.points.len() - 1].from_ostium_mm;
    let mut next_mm = (3.0 + 3.5 * unit(rng)).min(0.35 * (end_mm - first_mm));
    for (i, p) in parent.points.iter().enumerate() {
        if p.from_ostium_mm - first_mm < next_mm
            || end_mm - p.from_ostium_mm < 5.0
            || p.radius_mm < 0.42
        {
            continue;
        }
        // 同じ位置で心表面の小枝と重なるのを避ける。
        if branches
            .iter()
            .any(|w| w.parent.is_some_and(|(id, j)| id == b && i.abs_diff(j) < 2))
        {
            continue;
        }
        offsets.push(i);
        next_mm = p.from_ostium_mm - first_mm + (4.5 + 4.0 * unit(rng)) / density;
    }
    for i in offsets {
        let parent = &branches[b];
        let here = parent.points[i];
        let (h, angle, depth) = axes.local(here.position);
        // 後室間溝から同じ高さの前室間溝の側へ。長軸側に寄せ、外膜を走る枝と分ける。
        let center = axes.world(h, angle, 0.0);
        let anterior = branches[0]
            .points
            .iter()
            .filter(|p| matches!(p.segment, Some(Segment::S7 | Segment::S8)))
            .min_by(|a, b| {
                let gap = |p: &TreePoint| dot(sub(p.position, center), axes.axis).abs();
                gap(a).total_cmp(&gap(b))
            })
            .map_or(center, |p| p.position);
        let inward = unit_or(sub(lerp(center, anterior, 0.32), here.position), axes.axis);
        let tilt = (unit(rng) - 0.5) * 0.55;
        let direction = unit_or(add_scaled(inward, axes.axis, tilt), inward);
        let radius = (here.radius_mm * (0.30 + 0.19 * unit(rng))).clamp(0.20, 0.49);
        let length_mm = (5.0 + 10.0 * unit(rng)).min(depth * 0.75);
        if length_mm < 4.0 {
            continue;
        }
        let inset = here.radius_mm * 0.6;
        let steps = length_mm.ceil() as usize;
        let bend = (unit(rng) - 0.5) * 2.0;
        let points = (0..=steps)
            .map(|k| {
                let t = k as f64 / steps as f64;
                let s = inset + length_mm * t;
                let position = add_scaled(
                    add_scaled(here.position, direction, s),
                    axes.axis,
                    bend * t * t,
                );
                let r = radius * (1.0 - 0.63 * t);
                TreePoint {
                    position,
                    radius_mm: r,
                    normal_radius_mm: r,
                    segment: None,
                    from_ostium_mm: here.from_ostium_mm + s,
                    ..here
                }
            })
            .collect();
        branches.push(TreeBranch {
            name: "posterior-septal",
            vessel: parent.vessel,
            parent: Some((b, i)),
            points,
        });
    }
}

fn is_septal(branch: &TreeBranch) -> bool {
    branch.name.starts_with('S') && branch.name.len() == 2
}

/// 中隔枝の小枝: 中隔の面の中で開いて、まっすぐに近く伸ばす
fn septal_twigs(branches: &mut Vec<TreeBranch>, b: usize, axis: Vec3, density: f64, rng: &mut Rng) {
    let gap = |rng: &mut Rng| {
        (SEPTAL_SPACING_MM.0 + unit(rng) * (SEPTAL_SPACING_MM.1 - SEPTAL_SPACING_MM.0))
            / density.max(0.1)
    };
    let mut i = 4 + gap(rng) as usize / 2;
    while i + 3 < branches[b].points.len() {
        let mut twig = septal_sprout(&branches[b], i, axis, rng);
        twig.parent = Some((b, i));
        branches.push(twig);
        i += gap(rng).max(2.0) as usize;
    }
}

fn septal_sprout(parent: &TreeBranch, at: usize, axis: Vec3, rng: &mut Rng) -> TreeBranch {
    let here = parent.points[at];
    let ahead = parent.points[(at + 2).min(parent.points.len() - 1)].position;
    let behind = parent.points[at.saturating_sub(2)].position;
    let tangent = unit_or(sub(ahead, behind), [0.0, 0.0, -1.0]);
    // 中隔の面(中隔枝の向きと心臓の軸を含む面)の中で開く(どちらの側へ開くかは種で)
    let normal = unit_or(cross(tangent, axis), [1.0, 0.0, 0.0]);
    let side = cross(normal, tangent);
    let sign = if rng.below(2) == 0 { 1.0 } else { -1.0 };
    let mut angle = sign * (35.0 + 30.0 * unit(rng)).to_radians();
    let r0 =
        (here.radius_mm * (0.5 + 0.2 * unit(rng))).clamp(SEPTAL_RADIUS_MM.0, SEPTAL_RADIUS_MM.1);
    let length = SEPTAL_LENGTH_MM.0 + unit(rng) * (SEPTAL_LENGTH_MM.1 - SEPTAL_LENGTH_MM.0);
    let steps = length.round() as usize;
    let inset = here.radius_mm * 0.6;
    let direction = |angle: f64| {
        add_scaled(
            [
                tangent[0] * libm::cos(angle),
                tangent[1] * libm::cos(angle),
                tangent[2] * libm::cos(angle),
            ],
            side,
            libm::sin(angle),
        )
    };
    let mut position = add_scaled(here.position, direction(angle), inset);
    let mut points = Vec::with_capacity(steps + 1);
    for k in 0..=steps {
        let t = k as f64 / steps as f64;
        let radius = (r0 * (1.0 - (1.0 - TIP_FRACTION) * t)).max(0.12);
        points.push(TreePoint {
            position,
            radius_mm: radius,
            from_ostium_mm: here.from_ostium_mm + inset + k as f64,
            segment: None,
            normal_radius_mm: radius,
            arrival_ms: 0.0,
            density: 1.0,
            cross_arrival_ms: f64::INFINITY,
            cross_density: 0.0,
            flow_fraction: 1.0,
        });
        angle += 0.06 * (unit(rng) - 0.5);
        position = add_scaled(position, direction(angle), 1.0);
    }
    TreeBranch {
        name: "septal-twig",
        vessel: parent.vessel,
        points,
        parent: None,
    }
}

fn sprout(
    axes: &HeartAxes,
    parent: &TreeBranch,
    at: usize,
    size: &Size,
    rng: &mut Rng,
) -> Option<TreeBranch> {
    let here = parent.points[at];
    let ahead = parent.points[(at + 2).min(parent.points.len() - 1)].position;
    let behind = parent.points[at.saturating_sub(2)].position;
    let (h0, a0, d0) = axes.local(here.position);
    let (h1, a1, d1) = axes.local(ahead);
    let (h2, a2, _) = axes.local(behind);
    // 親の進む向き(心臓の表面の上で。高さの成分と、まわりの成分を mm で)
    let mut da = a1 - a2;
    if da > core::f64::consts::PI {
        da -= core::f64::consts::TAU;
    } else if da < -core::f64::consts::PI {
        da += core::f64::consts::TAU;
    }
    let along_h = (h1 - h2) * axes.length;
    let along_a = da * (d0 + d1) / 2.0;
    let parent_dir = libm::atan2(along_a, along_h);
    // 開く角度と側。房室間溝のように横へ走る親では、心尖の側(高さが下がる側)へ
    let open = (35.0 + 40.0 * unit(rng)).to_radians();
    let candidates = [parent_dir + open, parent_dir - open];
    let toward_apex = |dir: f64| libm::cos(dir);
    let horizontal = libm::cos(parent_dir).abs() < 0.5;
    let mut dir = if horizontal {
        if toward_apex(candidates[0]) < toward_apex(candidates[1]) {
            candidates[0]
        } else {
            candidates[1]
        }
    } else if rng.below(2) == 0 {
        candidates[0]
    } else {
        candidates[1]
    };
    let r0 = (here.radius_mm * (size.factor.0 + (size.factor.1 - size.factor.0) * unit(rng)))
        .clamp(size.radius.0, size.radius.1);
    let length = (size.length.0 + (size.length.1 - size.length.0) * unit(rng))
        * (0.6 + 0.4 * (here.radius_mm / 1.5).min(1.0));
    let steps = length.round().max(4.0) as usize;
    // 親の壁の少し内側から始める(継ぎ目で造影剤が二重にならないように)
    let mut h = h0;
    let mut a = a0;
    let surface = d0;
    let mut wander = 0.0;
    let mut points = Vec::with_capacity(steps + 1);
    let inset = here.radius_mm * 0.6;
    for k in 0..=steps {
        let t = k as f64 / steps as f64;
        let distance = surface * profile(h) / profile(h0).max(0.2);
        let mut position = axes.world(h, a, distance);
        if k == 0 {
            let first = axes.world(
                h + libm::cos(dir) * 0.5 / axes.length,
                a + libm::sin(dir) * 0.5 / distance.max(5.0),
                distance,
            );
            position = add_scaled(
                here.position,
                unit_or(sub(first, here.position), [1.0, 0.0, 0.0]),
                inset,
            );
        }
        points.push(TreePoint {
            position,
            radius_mm: (r0 * (1.0 - (1.0 - TIP_FRACTION) * t)).max(0.15),
            from_ostium_mm: here.from_ostium_mm + inset + k as f64,
            segment: None,
            normal_radius_mm: (r0 * (1.0 - (1.0 - TIP_FRACTION) * t)).max(0.15),
            arrival_ms: 0.0,
            density: 1.0,
            cross_arrival_ms: f64::INFINITY,
            cross_density: 0.0,
            flow_fraction: 1.0,
        });
        // 1 mm 進む。ゆるく揺れ、心尖の側(向き π)へ少しずつ曲がる
        wander = 0.8 * wander + 0.08 * (unit(rng) - 0.5);
        let down = core::f64::consts::PI;
        let mut toward = down - dir;
        while toward > core::f64::consts::PI {
            toward -= core::f64::consts::TAU;
        }
        while toward < -core::f64::consts::PI {
            toward += core::f64::consts::TAU;
        }
        dir += wander + 0.015 * toward;
        h += libm::cos(dir) / axes.length;
        a += libm::sin(dir) / distance.max(5.0);
        if h < 0.03 {
            break; // 心尖を越えない
        }
    }
    if points.len() < 5 {
        return None;
    }
    Some(TreeBranch {
        name: "twig",
        vessel: parent.vessel,
        points,
        parent: None,
    })
}
