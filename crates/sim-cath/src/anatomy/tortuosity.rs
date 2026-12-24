//! 冠動脈の蛇行。幹に沿う緩い曲がりと、枝の一部で強くなる屈曲を別々に作る。
//! 係数は投影した中心線と実写の比較による表示用の近似(docs/research/cath-anatomy-variation.md)。

use core::f64::consts::TAU;
use sim_common::rng::Rng;

use super::tree::{TreePoint, TreeSpec};
use crate::geom::{
    Curve, Vec3, add_scaled, cross, dot, length, lerp, perpendicular, smoothstep, sub, unit_or,
};
use crate::segment::Segment;

/// 直線に寄りやすい区域に一つの弧を作る。両端の位置と接線は変えない。
/// 方向と頂点は枝ごとに変え、短い区域では長さに応じて変位を抑える。
struct Bow {
    start_mm: f64,
    span_mm: f64,
    peak: f64,
    offset_mm: [f64; 2],
}

impl Bow {
    fn new(segment: Segment, points: &[TreePoint], phase: [f64; 2], strength: f64) -> Option<Self> {
        let start_mm = points
            .iter()
            .find(|p| p.segment == Some(segment))?
            .from_ostium_mm;
        let end_mm = points
            .iter()
            .rfind(|p| p.segment == Some(segment))?
            .from_ostium_mm;
        let span_mm = end_mm - start_mm;
        if span_mm < 8.0 {
            return None;
        }
        let angle = phase[0] + start_mm * 0.13;
        let spread = phase[1] + span_mm * 0.17;
        let scale = match segment {
            Segment::S1 | Segment::S7 | Segment::S14 | Segment::S4Av => 1.4,
            Segment::S11 | Segment::S15 => 1.18,
            Segment::S2 => 0.85,
            _ => 1.0,
        };
        let amplitude_mm =
            (span_mm * (0.112 + 0.039 * libm::cos(spread))).min(4.2) * strength * scale;
        Some(Self {
            start_mm,
            span_mm,
            peak: 0.5 + 0.11 * libm::sin(spread),
            offset_mm: [
                amplitude_mm * libm::cos(angle),
                amplitude_mm * libm::sin(angle),
            ],
        })
    }

    fn at(&self, from_ostium_mm: f64) -> [f64; 2] {
        let t = (from_ostium_mm - self.start_mm) / self.span_mm;
        let w = smoothstep(0.0, self.peak, t) * (1.0 - smoothstep(self.peak, 1.0, t));
        self.offset_mm.map(|x| x * w)
    }
}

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
        let pct = f64::from(
            spec.branch_tortuosity_pct
                .unwrap_or(spec.tortuosity_pct)
                .min(100),
        );
        if pct == 0.0 {
            return None;
        }
        let origin_mm = points.first()?.from_ostium_mm;
        let length_mm = points.last()?.from_ostium_mm - origin_mm;
        let (start_mm, end_mm, gain) = match name {
            "LAD" => {
                let at = points.iter().find(|p| p.segment == Some(Segment::S8))?;
                // 前下行枝の遠位には心尖を回り込む大きな曲がりがすでにある。
                (
                    at.from_ostium_mm - origin_mm,
                    length_mm,
                    0.66 + 0.20 * super::branching::weight(spec),
                )
            }
            "RCA" => {
                let at = points.iter().find(|p| p.segment == Some(Segment::S3))?;
                (5.0, at.from_ostium_mm - origin_mm, 0.35)
            }
            "LCx" | "LM" => return None,
            "RI" | "RP" | "RPL3" => (0.0, length_mm, 0.62 + 0.12 * super::branching::weight(spec)),
            "RD" => (0.0, length_mm, 0.62 - 0.17 * super::branching::weight(spec)),
            "CD" => (0.0, length_mm, 0.62),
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
        // 局所の屈曲は片方の肩を広げる。前後に同じ S 字を繰り返さない。
        let skew = 0.23 * libm::cos(self.phase_rad);
        let angle = TAU * d * (1.0 + skew * d / (1.0 + d.abs())) + self.phase_rad;
        let a = gain * libm::sin(angle + 0.5 * libm::sin(2.1 * d + self.phase_rad));
        let b = gain * 0.42 * libm::cos(0.67 * angle + 0.4 * self.phase_rad);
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
    let arcs: &[Segment] = match name {
        "LM" => &[Segment::S5],
        "LAD" => &[Segment::S6, Segment::S7],
        "RCA" => &[Segment::S1, Segment::S2, Segment::S4Av],
        "LCx" if spec.course_pct > 0 => &[Segment::S11, Segment::S13],
        "LCx" => &[Segment::S11],
        "CP" => &[Segment::S14],
        "CD" => &[Segment::S15],
        _ => &[],
    };
    let strength = pct / (12.0 + 0.88 * pct);
    let bows: Vec<_> = arcs
        .iter()
        .filter_map(|&s| {
            let gain = match s {
                Segment::S1 => 1.0 + 0.66 * super::branching::weight(spec),
                Segment::S5 => 1.0 + 0.53 * super::branching::weight(spec),
                Segment::S13 => 1.25 * super::branching::weight(spec),
                _ => 1.0,
            };
            Bow::new(s, points, phase, strength * gain)
        })
        .collect();
    // 枝ごとに緩い曲がりの間隔を変える。強い局所屈曲と重なるときは波を弱める。
    let period_mm = 24.0 + 4.5 * libm::sin(phase[1]);
    let depth_mm = 39.0 + 7.0 * libm::cos(phase[0]);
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
        let ramp = if name == "LM" {
            0.0
        } else {
            amount_mm * smoothstep(0.0, 10.0, s) / (1.0 + 0.04 * (a.abs() + b.abs()))
        };
        let t = s + 2.7 * libm::sin(s / 10.0 + phase[1]);
        let mut x = a + ramp * libm::sin(TAU * t / period_mm + phase[0]);
        let mut y = b + ramp * libm::sin(TAU * s / depth_mm + phase[1]);
        for bow in &bows {
            let offset = bow.at(point.from_ostium_mm);
            x += offset[0];
            y += offset[1];
        }
        point.position = add_scaled(add_scaled(point.position, u, x), v, y);
    }
    // 枝の途中で振幅を切り替えて折れを作らない。最も厳しい制限を枝全体に使う。
    let factor = points
        .windows(2)
        .zip(curve.points.windows(2))
        .map(|(p, q)| step_factor(sub(q[1], q[0]), sub(p[1].position, p[0].position)))
        .fold(1.0, f64::min);
    if factor < 1.0 {
        for (point, &base) in points.iter_mut().zip(&curve.points) {
            point.position = lerp(base, point.position, factor);
        }
    }
}

/// 約 1 mm の元の線分から変形後の線分へ補間できる割合。曲がりの内側で
/// 点が詰まって反転しないように、元の向きへの進みを 55 % 以上残す。
pub(super) fn step_factor(base: Vec3, bent: Vec3) -> f64 {
    let base_sq = dot(base, base);
    let advance = dot(base, bent);
    let mut factor = 1.0_f64;
    if advance < 0.55 * base_sq {
        factor = 0.45 * base_sq / (base_sq - advance);
    }
    let step_mm = length(bent);
    if step_mm > 1.9 {
        let original_mm = length(base);
        if original_mm >= 1.9 {
            return 0.0;
        }
        factor = factor.min((1.9 - original_mm) / (step_mm - original_mm));
    }
    factor
}

#[test]
fn bending_preserves_forward_travel_and_limits_stretch() {
    let base = [1.0, 0.0, 0.0];
    for bent in [[-0.35, 0.2, 0.0], [1.0, 2.2, 0.0], [-1.2, 4.0, 0.0]] {
        let step = lerp(base, bent, step_factor(base, bent));
        assert!(step[0] >= 0.55 - 1e-9 && length(step) <= 1.9 + 1e-9);
    }
    assert_eq!(step_factor(base, [0.75, 0.5, 0.0]), 1.0);
}
