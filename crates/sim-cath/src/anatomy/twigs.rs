//! 細い枝(論文の表に無い小枝)。実際の造影では、主な枝の間に、径 0.5〜1 mm の小枝がたくさん見える。
//! 種から、心外膜の枝(左主幹部と中隔枝を除く)に沿って、心臓の表面を走る小枝を生やす。
//!
//! - 間隔は 6〜14 mm(多さ `twigs_pct` で変える)。起始の半径は親の 0.28〜0.45 倍(0.25〜0.5 mm)
//! - 長さは 10〜40 mm(親が太いほど長い)。先へ細くなる
//! - 心臓の軸のまわりの座標(高さ h・角度・軸からの距離)で、親の向きから 35〜75° 開いて進み、心尖の側へゆるく曲がる。
//!   房室間溝を走る枝(回旋枝・右冠動脈)の小枝は、心尖の側へ出る(心室の枝)
//! - 番号の無い枝(区域は None)。流れは親から受け継ぐ(病変の先の小枝は遅れて染まる)
//!
//! 形は表示用で、採点とハッシュには使わない。値は目安(監修の前)。

use sim_common::rng::Rng;

use super::tree::{HeartFit, TreeBranch, TreePoint};
use crate::geom::{Vec3, add_scaled, cross, dot, length, sub, unit_or};
use crate::segment::Segment;

/// 小枝を出す親の、いちばん細い半径(mm)
const PARENT_MIN_RADIUS_MM: f64 = 0.55;
/// 小枝の起始の半径の範囲(mm)と、先の細さ(起始に対する割合)
const RADIUS_MM: (f64, f64) = (0.25, 0.5);
const TIP_FRACTION: f64 = 0.45;
/// 多さ 100 のときの間隔(mm)
const SPACING_MM: (f64, f64) = (6.0, 14.0);

/// 心臓の軸のまわりの座標
struct HeartAxes {
    apex: Vec3,
    axis: Vec3,
    left: Vec3,
    third: Vec3,
    length: f64,
}

impl HeartAxes {
    fn new(heart: &HeartFit) -> Self {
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
    fn local(&self, p: Vec3) -> (f64, f64, f64) {
        let rel = sub(p, self.apex);
        let x = dot(rel, self.left);
        let y = dot(rel, self.third);
        (
            dot(rel, self.axis) / self.length,
            libm::atan2(y, x),
            libm::sqrt(x * x + y * y),
        )
    }

    fn world(&self, h: f64, angle: f64, distance: f64) -> Vec3 {
        let p = add_scaled(self.apex, self.axis, h * self.length);
        let p = add_scaled(p, self.left, distance * libm::cos(angle));
        add_scaled(p, self.third, distance * libm::sin(angle))
    }
}

/// 心室の卵形の断面の大きさ(房室弁輪で 1、心尖で 0 へ)。小枝が表面に沿って細る心尖へ近づくときに使う
fn profile(h: f64) -> f64 {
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
        if branches[b].name.starts_with('S') && branches[b].name.len() == 2 {
            continue; // 中隔枝は心筋の中を走る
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
            let twig = sprout(&axes, &branches[b], i, &mut rng);
            if let Some(mut twig) = twig {
                twig.parent = Some((b, i));
                branches.push(twig);
            }
            i += 1;
        }
    }
}

fn sprout(axes: &HeartAxes, parent: &TreeBranch, at: usize, rng: &mut Rng) -> Option<TreeBranch> {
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
    let r0 = (here.radius_mm * (0.28 + 0.17 * unit(rng))).clamp(RADIUS_MM.0, RADIUS_MM.1);
    let length = (10.0 + 30.0 * unit(rng)) * (0.6 + 0.4 * (here.radius_mm / 1.5).min(1.0));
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
