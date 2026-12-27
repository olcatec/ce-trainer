//! 細い枝(論文の表に無い小枝)。実際の造影では、主な枝の間に、径 0.5〜1 mm の小枝がたくさん見える。
//! 種から、心外膜の枝(左主幹部と中隔枝を除く)に沿って、心臓の表面を走る小枝を生やす。
//!
//! - 間隔は親の弧に沿って 5〜16 mm が目安(多さ `twigs_pct` で変える)。起始の半径は親の 0.28〜0.45 倍(0.25〜0.5 mm)
//! - 長さは 10〜40 mm(親が太いほど長い)。先へ細くなる
//! - 心臓の軸のまわりの座標(高さ h・角度・軸からの距離)で、親から徐々に開き、心尖の側へゆるく曲がる。
//!   房室間溝を走る枝(回旋枝・右冠動脈)の小枝は、心尖の側へ出る(心室の枝)
//! - 2 段目(`twig2`): 太めの小枝(起始の半径 0.32 mm 以上・長さ 18 mm 以上)の中ほどから、さらに細い枝を 1〜2 本
//!   (起始の半径 0.15〜0.3 mm・長さは親の太さから決める)
//! - 中隔枝の小枝(`septal-twig`): 中隔枝から 8〜14 mm ごと(多さで変える)に、中隔の面(中隔枝と心臓の軸を含む面)の中で
//!   35〜65° 開いて、まっすぐに近く 6〜15 mm 伸ばす(中隔枝は心筋の中を走るので、表面には沿わせない)
//! - 後方中隔穿通枝(`posterior-septal`): 後下行枝から心室中隔内へ向け、心外膜の小枝と別に作る。
//! - 番号の無い枝(区域は None)。流れは親から受け継ぐ(病変の先の小枝は遅れて染まる)
//!
//! 形は表示用で、採点とハッシュには使わない。値は目安(監修の前)。

use sim_common::rng::Rng;

use super::clearance::Space;
use super::tree::{HeartFit, TreeBranch, TreePoint};
use crate::geom::{Vec3, add_scaled, cross, distance, dot, length, lerp, smoothstep, sub, unit_or};
use crate::segment::Segment;

/// 小枝を出す親の、いちばん細い半径(mm)
const PARENT_MIN_RADIUS_MM: f64 = 0.55;
/// 小枝の起始の半径の範囲(mm)と、先の細さ(起始に対する割合)
const RADIUS_MM: (f64, f64) = (0.25, 0.5);
const TIP_FRACTION: f64 = 0.45;
/// 多さ 100 のときの間隔(mm)
const SPACING_MM: (f64, f64) = (5.0, 16.0);

/// 小枝の段ごとの大きさ: 起始の半径(親の半径に対する割合の範囲・mm での範囲)と長さ(mm の範囲)
struct Size {
    name: &'static str,
    factor: (f64, f64),
    radius: (f64, f64),
    length: (f64, f64),
}

const FIRST: Size = Size {
    name: "twig",
    factor: (0.28, 0.45),
    radius: RADIUS_MM,
    length: (10.0, 40.0),
};
const SECOND: Size = Size {
    name: "twig2",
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
    let mut space = Space::new(branches);
    // 後室間溝を出る穿通枝の場所を、心外膜の小枝より先に確保する。
    if let Some(b) = branches.iter().position(|p| matches!(p.name, "RD" | "CD")) {
        posterior_septals(
            branches,
            b,
            &axes,
            density,
            &mut Rng::new(seed ^ 0x5044_5345),
            &mut space,
        );
    }
    for b in 0..parents {
        if is_septal(&branches[b]) {
            septal_twigs(branches, b, axes.axis, density, &mut rng, &mut space);
            continue; // 中隔枝は心筋の中を走る(表面の小枝は出さない)
        }
        let gap = |rng: &mut Rng| SPACING_MM.0 + unit(rng) * (SPACING_MM.1 - SPACING_MM.0);
        let mut remaining_mm = gap(&mut rng);
        let count = branches[b].points.len();
        for i in 8..count.saturating_sub(6) {
            let parent = &branches[b].points;
            remaining_mm -= distance(parent[i - 1].position, parent[i].position);
            if remaining_mm > 0.0 {
                continue;
            }
            remaining_mm += gap(&mut rng) / density.max(0.1);
            sprout(&axes, branches, (b, i), &FIRST, &mut rng, &mut space);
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
        for j in 0..count {
            let len = branches[b].points.len();
            // 二つの起点が同じ所に集まらないように前後に分ける。
            let fraction = match (count, j) {
                (2, 0) => 0.24 + 0.21 * unit(&mut rng),
                (2, _) => 0.59 + 0.22 * unit(&mut rng),
                _ => 0.32 + 0.47 * unit(&mut rng),
            };
            let at = (fraction * len as f64).round() as usize;
            sprout(
                &axes,
                branches,
                (b, at.clamp(2, len - 3)),
                &SECOND,
                &mut rng,
                &mut space,
            );
        }
    }
}

fn posterior_septals(
    branches: &mut Vec<TreeBranch>,
    b: usize,
    axes: &HeartAxes,
    density: f64,
    rng: &mut Rng,
    space: &mut Space,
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
        offsets.push(i);
        next_mm = p.from_ostium_mm - first_mm + (4.5 + 4.0 * unit(rng)) / density;
    }
    // 十字部や後側壁枝が近く、予定位置がすべて塞がっているときは、後下行枝の
    // 残りの区間から1本分の空き場所を探す。ほかの血管との余白は変えない。
    let before = branches.len();
    let planned = offsets.len();
    let count = parent.points.len();
    for (k, i) in offsets.into_iter().chain(3..count).enumerate() {
        if k >= planned && branches.len() > before {
            break;
        }
        let parent = &branches[b];
        let here = parent.points[i];
        if end_mm - here.from_ostium_mm < 5.0 || here.radius_mm < 0.42 {
            continue;
        }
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
        let radius = (here.radius_mm * (0.30 + 0.19 * unit(rng))).clamp(0.20, 0.49);
        let length_mm = (5.0 + 10.0 * unit(rng)).min(depth * 0.75);
        if length_mm < 4.0 {
            continue;
        }
        let inset = here.radius_mm * 0.6;
        let steps = length_mm.ceil() as usize;
        let bend = (unit(rng) - 0.5) * 2.0;
        let paths = [tilt, -tilt, 0.0].into_iter().map(|slope| {
            let direction = unit_or(add_scaled(inward, axes.axis, slope), inward);
            (0..=steps)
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
                .collect()
        });
        space.place(branches, (b, i), "posterior-septal", paths);
    }
}

fn is_septal(branch: &TreeBranch) -> bool {
    branch.name.starts_with('S') && branch.name.len() == 2
}

/// 中隔枝の小枝: 中隔の面の中で開いて、まっすぐに近く伸ばす
fn septal_twigs(
    branches: &mut Vec<TreeBranch>,
    b: usize,
    axis: Vec3,
    density: f64,
    rng: &mut Rng,
    space: &mut Space,
) {
    let gap = |rng: &mut Rng| {
        (SEPTAL_SPACING_MM.0 + unit(rng) * (SEPTAL_SPACING_MM.1 - SEPTAL_SPACING_MM.0))
            / density.max(0.1)
    };
    let mut i = 4 + gap(rng) as usize / 2;
    while i + 3 < branches[b].points.len() {
        septal_sprout(branches, (b, i), axis, rng, space);
        i += gap(rng).max(2.0) as usize;
    }
}

fn septal_sprout(
    branches: &mut Vec<TreeBranch>,
    (b, at): (usize, usize),
    axis: Vec3,
    rng: &mut Rng,
    space: &mut Space,
) {
    let parent = &branches[b];
    let here = parent.points[at];
    let ahead = parent.points[(at + 2).min(parent.points.len() - 1)].position;
    let behind = parent.points[at.saturating_sub(2)].position;
    let tangent = unit_or(sub(ahead, behind), [0.0, 0.0, -1.0]);
    // 中隔の面(中隔枝の向きと心臓の軸を含む面)の中で開く(どちらの側へ開くかは種で)
    let normal = unit_or(cross(tangent, axis), [1.0, 0.0, 0.0]);
    let side = cross(normal, tangent);
    let sign = if rng.below(2) == 0 { 1.0 } else { -1.0 };
    let open = sign * (35.0 + 30.0 * unit(rng)).to_radians();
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
    let turns: Vec<_> = (0..=steps).map(|_| 0.06 * (unit(rng) - 0.5)).collect();
    let paths = [open, -open].into_iter().map(|mut angle| {
        let mut position = add_scaled(here.position, direction(angle), inset);
        let mut points = Vec::with_capacity(steps + 1);
        for (k, turn) in turns.iter().enumerate() {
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
            angle += turn;
            position = add_scaled(position, direction(angle), 1.0);
        }
        points
    });
    space.place(branches, (b, at), "septal-twig", paths);
}

fn sprout(
    axes: &HeartAxes,
    branches: &mut Vec<TreeBranch>,
    (b, at): (usize, usize),
    size: &Size,
    rng: &mut Rng,
    space: &mut Space,
) {
    let len = branches[b].points.len();
    let first = size.name == "twig";
    let valid = |p: TreePoint| {
        !first || (p.radius_mm >= PARENT_MIN_RADIUS_MM && p.segment != Some(Segment::S5))
    };
    if !valid(branches[b].points[at]) {
        return;
    }
    let before = branches.len();
    let initial = rng.clone();
    surface_sprout(axes, branches, (b, at), size, rng, space);
    // 大きな分岐と同じ位置に当たったら、同じ乱数で少し先か手前から出す。
    for i in [at + 3, at.saturating_sub(3)] {
        if branches.len() != before {
            break;
        }
        if i >= 3 && i + 3 < len && valid(branches[b].points[i]) {
            surface_sprout(axes, branches, (b, i), size, &mut initial.clone(), space);
        }
    }
}

/// 1 mm ごとの進行方向の偏り(rad)。枝によって短い屈曲と長い弧が混じる。
/// 方向を滑らかにつなぎ、曲がるたびに角度の誤差が積み重ならないようにする。
fn headings(steps: usize, rng: &mut Rng) -> Vec<f64> {
    let strength = 0.18 + 0.63 * unit(rng);
    let mut sign = if rng.below(2) == 0 { 1.0 } else { -1.0 };
    let mut angles = vec![0.0];
    let mut start = 0.0;
    while angles.len() <= steps {
        let end = sign * strength * (0.4 + 0.6 * unit(rng));
        let span = (3.0 + 4.0 * unit(rng) + 2.5 * (end - start).abs()).round() as usize;
        for i in 1..=span.min(steps + 1 - angles.len()) {
            let w = smoothstep(0.0, span as f64, i as f64);
            angles.push(start + (end - start) * w);
        }
        start = end;
        if unit(rng) < 0.79 {
            sign = -sign;
        }
    }
    angles
}

fn surface_sprout(
    axes: &HeartAxes,
    branches: &mut Vec<TreeBranch>,
    (b, at): (usize, usize),
    size: &Size,
    rng: &mut Rng,
    space: &mut Space,
) {
    let parent = &branches[b];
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
    let open = (32.0 + 52.0 * unit(rng)).to_radians();
    let candidates = [parent_dir + open, parent_dir - open];
    let toward_apex = |dir: f64| libm::cos(dir);
    let horizontal = matches!(parent.name, "LCx" | "RCA") && libm::cos(parent_dir).abs() < 0.5;
    let dir = if horizontal {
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
    // どの候補でも同じ揺らぎを使い、やり直しの回数で次の枝の種を変えない。
    let turns = headings(steps, rng);
    let takeoff = 0.70 + 0.27 * unit(rng);
    let taper = 0.34 + 0.22 * unit(rng);
    let down = core::f64::consts::PI;
    let sign = (dir - parent_dir).signum();
    let narrow = sign * (0.25 * open + 0.75 * 35.0_f64.to_radians());
    let wide = sign * (0.25 * open + 0.75 * 75.0_f64.to_radians());
    let directions = [dir - parent_dir, narrow, wide, -sign * open, -narrow, -wide];
    // 房室間溝の枝は心尖側を保つ。
    let paths = directions
        .into_iter()
        .take(if horizontal { 3 } else { 6 })
        .map(|offset| {
            let mut h = h0;
            let mut a = a0;
            let surface = d0 / profile(h0);
            let mut drift = 0.0;
            let mut points = Vec::with_capacity(steps + 1);
            // 親の壁の少し内側から始め、以降も同じ表面上を約 1 mm ずつ進む。
            let inset = (here.radius_mm * 0.6).min(0.8);
            for (k, turn) in turns.iter().enumerate() {
                let t = k as f64 / steps as f64;
                let step_mm = if k == 0 { inset } else { 1.0 };
                let opening = takeoff + (1.0 - takeoff) * smoothstep(0.0, 3.0, k as f64);
                let dir = parent_dir + offset * opening + drift + turn;
                // 心尖側で断面が急に小さくなる。半径の変化も含めて長軸方向の歩幅を決める。
                let rise = |z: f64| {
                    let slope = surface * (1.0 - z).max(0.0) / profile(z);
                    step_mm * libm::cos(dir) / libm::hypot(axes.length, slope)
                };
                let mid = h + 0.5 * rise(h);
                let depth = surface * profile(mid);
                h += rise(mid);
                if h < 0.03 || depth < 5.0 {
                    break;
                }
                a += step_mm * libm::sin(dir) / depth;
                let radius = (r0 * (1.0 - (1.0 - taper) * t)).max(0.15);
                points.push(TreePoint {
                    position: axes.world(h, a, surface * profile(h)),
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
                drift += 0.025 * libm::sin(down - dir);
            }
            points
        });
    space.place(branches, (b, at), size.name, paths);
}
