//! 冠動脈の蛇行。幹に沿う緩い曲がりと、枝の一部で強くなる屈曲を別々に作る。
//! 係数は投影した中心線と実写の比較による表示用の近似(docs/research/cath-anatomy-variation.md)。

use core::f64::consts::TAU;
use sim_common::rng::Rng;

use super::tree::{TreePoint, TreeSpec};
use crate::geom::{
    Curve, add_scaled, cross, distance, lerp, perpendicular, smoothstep, sub, unit_or,
};
use crate::segment::Segment;

/// 局所の屈曲は枝ごとに位置・向き・強さを変える。長さと位置の単位は mm。
struct Bend {
    start_mm: f64,
    center_mm: f64,
    wavelength_mm: f64,
    amplitude_mm: f64,
    phase_rad: f64,
    axis: [f64; 2],
}

impl Bend {
    fn new(spec: &TreeSpec, name: &str, points: &[TreePoint]) -> Option<Self> {
        let pct = f64::from(spec.branch_tortuosity_pct?.min(100));
        if pct == 0.0 {
            return None;
        }
        let origin_mm = points.first()?.from_ostium_mm;
        let length_mm = points.last()?.from_ostium_mm - origin_mm;
        let (start_mm, end_mm, gain) = match name {
            "LAD" => {
                let at = points.iter().find(|p| p.segment == Some(Segment::S8))?;
                (at.from_ostium_mm - origin_mm, length_mm, 1.0)
            }
            "RCA" => {
                let at = points.iter().find(|p| p.segment == Some(Segment::S3))?;
                (5.0, at.from_ostium_mm - origin_mm, 0.35)
            }
            "LCx" | "LM" => return None,
            "RI" | "RP" | "RPL3" | "RD" | "CD" => (0.0, length_mm, 0.62),
            "S1" | "S2" | "S3" => (0.0, length_mm, 0.35),
            _ => (0.0, length_mm, 1.0),
        };
        // この枝だけの乱数列。病変・ほかの枝の抽選順を変えない。
        let key = name.bytes().fold(0x4649_4e45_u64, |h, b| {
            h.wrapping_mul(31).wrapping_add(u64::from(b))
        }) ^ (origin_mm * 10.0) as u64;
        let mut rng = Rng::new(spec.seed ^ key);
        let mut unit = || f64::from(rng.below(10_001)) / 10_000.0;
        let slope = if unit() < 0.45 {
            1.1 + 0.45 * unit()
        } else {
            0.54 + 0.5 * unit()
        };
        let wavelength_mm = 15.0 + 8.0 * unit();
        // 短い間隔で大振幅を許すと鋸歯状になる。傾きから振幅を決め、絶対量も抑える。
        let amplitude_mm = (slope * wavelength_mm / TAU).min(3.6) * gain * pct / (30.0 + 0.7 * pct);
        let angle_rad = TAU * unit();
        Some(Self {
            start_mm,
            center_mm: start_mm + (end_mm - start_mm) * (0.35 + 0.4 * unit()),
            wavelength_mm,
            amplitude_mm,
            phase_rad: TAU * unit(),
            axis: [libm::cos(angle_rad), libm::sin(angle_rad)],
        })
    }

    fn offset_mm(&self, s_mm: f64) -> [f64; 2] {
        let d = (s_mm - self.center_mm) / self.wavelength_mm;
        let envelope = 1.0 - smoothstep(0.35, 1.8, d.abs());
        let gain =
            self.amplitude_mm * smoothstep(self.start_mm, self.start_mm + 8.0, s_mm) * envelope;
        let angle = TAU * d + self.phase_rad;
        let a = gain * libm::sin(angle + 0.5 * libm::sin(2.1 * d + self.phase_rad));
        let b = gain * 0.42 * libm::cos(0.67 * angle);
        let [x, y] = self.axis;
        [a * x - b * y, a * y + b * x]
    }
}

/// 起点と点数を保ち、位置だけを変える。元の中心線は約 1 mm 間隔。
pub(super) fn apply(
    spec: &TreeSpec,
    name: &str,
    phase: [f64; 2],
    curve: &Curve,
    points: &mut [TreePoint],
) {
    let pct = f64::from(spec.tortuosity_pct.min(100));
    let amount_mm = 1.8 * pct / (60.0 + 0.4 * pct);
    let bend = Bend::new(spec, name, points);
    if points.len() < 2 || (amount_mm == 0.0 && bend.is_none()) {
        return;
    }
    // 直前の横軸を次の断面に投影する。進行方向が頭尾軸を横切っても左右が反転しない。
    let last = curve.points.len() - 1;
    let mut u = [0.0, 0.0, 1.0];
    for (i, point) in points.iter_mut().enumerate() {
        let tangent = unit_or(
            sub(
                curve.points[(i + 3).min(last)],
                curve.points[i.saturating_sub(3)],
            ),
            [0.0, 0.0, 1.0],
        );
        u = perpendicular(u, tangent, [1.0, 0.0, 0.0]);
        let v = cross(tangent, u);
        let s = curve.along[i];
        let [a, b] = bend.as_ref().map_or([0.0, 0.0], |bend| bend.offset_mm(s));
        let ramp = amount_mm * smoothstep(0.0, 10.0, s);
        let t = s + 2.5 * libm::sin(s / 11.0 + phase[1]);
        let x = a + ramp * libm::sin(TAU * t / 24.0 + phase[0]);
        let y = b + ramp * libm::sin(TAU * s / 39.0 + phase[1]);
        point.position = add_scaled(add_scaled(point.position, u, x), v, y);
    }
    // 2 種類の曲がりが同じ向きに重なり、点間隔が開く枝だけ変位を縮める。
    // 枝の途中で振幅を切り替えて折れを作らない。元の点間隔は弧長の刻み以下。
    const MAX_STEP_MM: f64 = 1.9;
    let longest_mm = points
        .windows(2)
        .map(|p| distance(p[0].position, p[1].position))
        .fold(0.0, f64::max);
    if longest_mm > MAX_STEP_MM {
        let step_mm = curve.total() / last as f64;
        let factor = (MAX_STEP_MM - step_mm) / (longest_mm - step_mm);
        for (point, &base) in points.iter_mut().zip(&curve.points) {
            point.position = lerp(base, point.position, factor);
        }
    }
}
