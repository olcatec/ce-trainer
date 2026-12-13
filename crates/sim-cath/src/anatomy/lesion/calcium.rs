//! 石灰化。血管の壁(プラークの底)にある、弧・厚み・長さを持つ殻を、壁に沿う細い管の束で表す(骨のチャンネル)。
//!
//! 透視では、X 線が殻を接線の向きに通る所(血管の両のふち)で厚みが重なり、平行な 2 本の線(tram track)になる。
//! 束にしておけば、この見え方は投影から自然に出る。中等度は拍動で動くときにだけ見え、高度は造影の前から両側に見える
//! (Mintz 1995: 弧が大きいほど造影で見つかりやすい)。値は目安(監修の前)。

use sim_common::rng::Rng;

use super::Site;
use crate::anatomy::feature::{Feature, FeatureKind, FeaturePoint};
use crate::anatomy::tree::TreeBranch;
use crate::case::{Calcification, Lesion};
use crate::geom::add_scaled;

/// 管と管の間の角度(度)
const SPACING_DEG: f64 = 15.0;

struct Grade {
    /// 弧(度)
    arc_deg: f64,
    /// 殻の厚み(mm)
    thickness_mm: f64,
    /// 骨に対する濃さ
    level: f64,
    /// 病変の長さに対する、殻の長さの割合
    reach: f64,
}

fn grade(calcification: Calcification) -> Option<Grade> {
    match calcification {
        Calcification::None => None,
        Calcification::Mild => Some(Grade {
            arc_deg: 140.0,
            thickness_mm: 0.35,
            level: 2.0,
            reach: 1.0,
        }),
        Calcification::Severe => Some(Grade {
            arc_deg: 300.0,
            thickness_mm: 0.6,
            level: 3.0,
            reach: 1.35,
        }),
    }
}

/// 病変の石灰化(CTO では cto.calcification と強い方)
pub(super) fn shell(
    branch: &TreeBranch,
    site: &Site,
    lesion: &Lesion,
    rng: &mut Rng,
) -> Vec<Feature> {
    let level = lesion.cto.as_ref().map_or(lesion.calcification, |cto| {
        cto.calcification.max(lesion.calcification)
    });
    let Some(grade) = grade(level) else {
        return vec![];
    };
    let strands = (grade.arc_deg / SPACING_DEG).round() as usize;
    let reach = (site.profile.half * grade.reach).max(2.5);
    let mut out = vec![];
    for k in 0..strands {
        let theta = site.plaque_angle()
            + (k as f64 + 0.5 - strands as f64 / 2.0) * SPACING_DEG.to_radians();
        // 殻はところどころ途切れる(管ごとに始まりと終わりをずらす)
        let mut jitter = || 1.0 - 0.3 * f64::from(rng.below(1000)) / 1000.0;
        let (start, end) = (-reach * jitter(), reach * jitter());
        let points: Vec<FeaturePoint> = site
            .frames
            .iter()
            .zip(&branch.points)
            .filter_map(|(frame, point)| {
                let offset = point.from_ostium_mm - site.at_mm;
                if offset < start || offset > end {
                    return None;
                }
                // 端は細く
                let edge = ((offset - start).min(end - offset) / 1.5).clamp(0.3, 1.0);
                let wall = point.normal_radius_mm + grade.thickness_mm * 0.5;
                Some(FeaturePoint::timed(
                    add_scaled(frame.axis, frame.toward(theta), wall),
                    grade.thickness_mm * 0.55 * edge,
                    f64::INFINITY,
                    grade.level,
                ))
            })
            .collect();
        out.extend(Feature::new(
            FeatureKind::Calcium,
            branch.vessel,
            0.0,
            points,
        ));
    }
    out
}
