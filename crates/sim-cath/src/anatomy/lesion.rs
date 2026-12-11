//! 病変(狭窄・閉塞)を冠動脈の木に入れる。内腔を、病変の長さの中で なめらかに細くし、偏心なら内腔を片側へずらす。
//!
//! 病変の指定は症例の形(`case::Lesion`)をそのまま使う。形は表示用(浮動小数)で、採点とハッシュには使わない。
//! 値は目安(監修の前)。

use sim_common::rng::Rng;

use super::tree::TreeBranch;
use crate::case::{Lesion, LesionKind, Stump};
use crate::geom::{add_scaled, cross, perpendicular, scale, sub, unit_or};

/// 病変の場所(流れの計算に使う)
#[derive(Clone, Copy, Debug)]
pub struct LesionMark {
    pub branch: usize,
    /// 病変の中ほどの点の番号
    pub center: usize,
    /// 病変の先へ流れる血流の割合(0〜1)
    pub flow: f64,
}

/// 狭窄度(直径の %)と、安静時に病変の先へ流れる血流の割合の目安。
/// 安静時は自己調節で 85 % くらいまでは保たれ、90 % で少し、99 % で大きく減る(TIMI 2 の遅い流れ)。100 % は順行性に流れない
const FLOW_BY_SEVERITY: [(f64, f64); 6] = [
    (0.0, 1.0),
    (50.0, 1.0),
    (75.0, 0.97),
    (90.0, 0.8),
    (99.0, 0.25),
    (100.0, 0.0),
];

pub fn flow_fraction(severity_pct: u32) -> f64 {
    let x = f64::from(severity_pct.min(100));
    for pair in FLOW_BY_SEVERITY.windows(2) {
        let ((x0, y0), (x1, y1)) = (pair[0], pair[1]);
        if x <= x1 {
            return y0 + (y1 - y0) * (x - x0) / (x1 - x0);
        }
    }
    0.0
}

/// 病変の窓(0〜1): 中ほどは 1、端へ向かって なめらかに 0 へ。`proximal_extra` は近位の側の傾きを長くする(先細りの断端)
fn window(offset_mm: f64, half_mm: f64, proximal_extra_mm: f64) -> f64 {
    let half = if offset_mm < 0.0 {
        half_mm + proximal_extra_mm
    } else {
        half_mm
    };
    let flat = half_mm * 0.4;
    let u = offset_mm.abs();
    if u <= flat {
        1.0
    } else if u >= half {
        0.0
    } else {
        let t = (u - flat) / (half - flat);
        let c = libm::cos(t * core::f64::consts::FRAC_PI_2);
        c * c
    }
}

/// 病変を入れる。区域がその木に無い病変は飛ばす。入れた病変の場所を返す
pub fn apply(branches: &mut [TreeBranch], lesions: &[Lesion], seed: u64) -> Vec<LesionMark> {
    let mut rng = Rng::new(seed ^ 0x4c45_5349_4f4e);
    let mut marks = vec![];
    for lesion in lesions {
        let Some((b, indices)) = branches.iter().enumerate().find_map(|(b, branch)| {
            let indices: Vec<usize> = (0..branch.points.len())
                .filter(|&i| branch.points[i].segment == Some(lesion.segment))
                .collect();
            (!indices.is_empty()).then_some((b, indices))
        }) else {
            continue;
        };
        let span = (indices.len() - 1) as f64;
        let center =
            indices[0] + (span * f64::from(lesion.position_pct.min(100)) / 100.0).round() as usize;
        let severity = f64::from(lesion.severity_pct.min(100)) / 100.0;
        let half = (f64::from(lesion.length_dmm) / 20.0).max(1.5);
        let occluded = lesion.severity_pct >= 100 || lesion.kind != LesionKind::Stenosis;
        // CTO の先細りの断端は、近位の側へ長く細くなる。鈍な断端は急に途切れる
        let proximal_extra = match lesion.cto.as_ref().map(|c| c.stump) {
            Some(Stump::Tapered) => half,
            Some(Stump::Blunt) => -half * 0.6,
            None => 0.0,
        };
        let eccentric = f64::from(lesion.eccentricity_pct.min(100)) / 100.0;
        // 偏心の向き(血管の軸のまわりの角度)は種から
        let angle = f64::from(rng.below(6_284)) / 1_000.0;
        let branch = &mut branches[b];
        let at = branch.points[center].from_ostium_mm;
        let count = branch.points.len();
        for i in 0..count {
            let offset = branch.points[i].from_ostium_mm - at;
            let w = window(offset, half, proximal_extra);
            if w <= 0.0 {
                continue;
            }
            let previous = branch.points[i.saturating_sub(1)].position;
            let next = branch.points[(i + 1).min(count - 1)].position;
            let point = &mut branch.points[i];
            let narrowed = point.radius_mm * (1.0 - severity * w);
            if eccentric > 0.0 && !occluded {
                let tangent = unit_or(sub(next, previous), [0.0, 0.0, 1.0]);
                let u = perpendicular([0.0, 0.0, 1.0], tangent, [1.0, 0.0, 0.0]);
                let v = cross(tangent, u);
                let side = add_scaled(scale(u, libm::cos(angle)), v, libm::sin(angle));
                point.position = add_scaled(
                    point.position,
                    side,
                    (point.radius_mm - narrowed) * eccentric,
                );
            }
            point.radius_mm = if occluded && w >= 0.999 {
                0.0
            } else {
                narrowed
            };
        }
        let flow = if occluded {
            0.0
        } else {
            flow_fraction(lesion.severity_pct)
        };
        marks.push(LesionMark {
            branch: b,
            center,
            flow,
        });
    }
    marks
}
