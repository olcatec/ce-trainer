//! 解離。NHLBI の A〜F(Huber 1991。主にカテーテル・バルーンによる)と、SCAD の 1〜4(Saw 2014)。
//!
//! - フラップ: 内腔の中の細い透亮線(内腔の造影剤を引く細い管)
//! - 偽腔: 真腔に平行な、壁の中の腔。少し遅れて染まり、真腔より遅く流れ去る
//! - 帽子状の染まり(C)・らせん(D)・壁の染まり(SCAD 1): 内腔の外に入り、流れ去った後も残る
//! - SCAD 2・3 型は内腔の形だけ(profile.rs の長い滑らかな狭窄)。4 型と F は閉塞
//!
//! 染まりが残る時間は、文献に数値が無い(「流れ去った後も残る」とだけある)。目安として 2〜3 拍(監修の前)。

use core::f64::consts::TAU;

use super::thrombus::{blob, stagnation};
use super::{LumenAt, Site};
use crate::anatomy::feature::{Feature, FeatureKind, FeaturePoint};
use crate::anatomy::tree::TreeBranch;
use crate::case::{Dissection, Lesion};
use crate::geom::add_scaled;

/// 残る染まりの時定数(ms。約 2〜3 拍)と、偽腔の時定数(ms。少しだけ残る)
pub const PERSISTENT_WASHOUT_MS: f64 = 2200.0;
const FALSE_LUMEN_WASHOUT_MS: f64 = 500.0;
/// フラップ(透亮線)の太さ(半径 mm)
const FLAP_RADIUS_MM: f64 = 0.25;

pub(super) fn add(branch: &TreeBranch, site: &Site, lesion: &Lesion) -> Vec<Feature> {
    let Some(kind) = lesion.dissection else {
        return vec![];
    };
    let half = site.profile.half;
    let flap_angle = site.angle + 1.2;
    let reach = 0.8 * half;
    let made = match kind {
        Dissection::NhlbiA => vec![flap(branch, site, -reach, reach, flap_angle)],
        Dissection::NhlbiB => vec![
            flap(branch, site, -reach, reach, flap_angle),
            false_lumen(
                branch,
                site,
                -reach,
                reach,
                flap_angle,
                FALSE_LUMEN_WASHOUT_MS,
                0.9,
            ),
        ],
        Dissection::NhlbiC => vec![
            flap(branch, site, -0.4 * half, 0.4 * half, flap_angle),
            cap(branch, site, flap_angle),
        ],
        Dissection::NhlbiD => return spiral(branch, site, -reach, reach, flap_angle),
        Dissection::NhlbiE => vec![
            flap(branch, site, -reach, 0.2 * half, flap_angle),
            blob(branch, site, 0.3 * half, 1.5, 0.3, 1.0, 0.0),
        ],
        Dissection::NhlbiF => vec![
            flap(branch, site, -2.0 * half, -0.4 * half, flap_angle),
            stagnation(branch, site, 6.0),
        ],
        Dissection::Scad1 => vec![
            flap(branch, site, -reach, reach, flap_angle),
            flap(branch, site, -0.5 * reach, 0.7 * reach, flap_angle + 2.2),
            false_lumen(
                branch,
                site,
                -reach,
                reach,
                flap_angle,
                PERSISTENT_WASHOUT_MS,
                0.9,
            ),
        ],
        Dissection::Scad2a | Dissection::Scad2b | Dissection::Scad3 => vec![],
        Dissection::Scad4 => vec![stagnation(branch, site, 5.0)],
    };
    made.into_iter().flatten().collect()
}

/// from〜to(病変の中ほどからの距離)を step ごとに読んだ内腔
fn along(branch: &TreeBranch, site: &Site, from: f64, to: f64, step: f64) -> Vec<(f64, LumenAt)> {
    let steps = (((to - from) / step).ceil() as usize).max(1);
    (0..=steps)
        .filter_map(|k| {
            let t = k as f64 / steps as f64;
            Some((t, site.lumen_at(branch, from + (to - from) * t)?))
        })
        .collect()
}

/// 端で細くなる形(0〜1 の t で、端は 0.35)
fn taper(t: f64) -> f64 {
    0.35 + 0.65 * libm::sin(core::f64::consts::PI * t)
}

/// フラップ: 内腔の中の、中心から少し寄った細い透亮線
fn flap(branch: &TreeBranch, site: &Site, from: f64, to: f64, angle: f64) -> Option<Feature> {
    let points = along(branch, site, from, to, 0.5)
        .into_iter()
        .filter(|(_, at)| at.radius_mm > 2.5 * FLAP_RADIUS_MM)
        .map(|(_, at)| {
            let out = (0.3 * at.radius_mm).min(0.85 * at.radius_mm - FLAP_RADIUS_MM);
            FeaturePoint::anchored(
                add_scaled(at.center, at.frame.toward(angle), out),
                FLAP_RADIUS_MM,
                (site.branch, at.nearest),
                0.0,
                1.0,
            )
        })
        .collect();
    Feature::new(FeatureKind::Defect, branch.vessel, 0.0, points)
}

/// 偽腔: 真腔の外に平行な腔(真腔との間に薄い壁を残す)
fn false_lumen(
    branch: &TreeBranch,
    site: &Site,
    from: f64,
    to: f64,
    angle: f64,
    washout_ms: f64,
    level: f64,
) -> Option<Feature> {
    let points = along(branch, site, from, to, 0.5)
        .into_iter()
        .map(|(t, at)| {
            let r = 0.6 * at.normal_radius_mm * taper(t);
            let out = at.radius_mm + 0.2 + r;
            FeaturePoint::anchored(
                add_scaled(at.center, at.frame.toward(angle), out),
                r,
                (site.branch, at.nearest),
                120.0,
                level,
            )
        })
        .collect();
    Feature::new(FeatureKind::Stain, branch.vessel, washout_ms, points)
}

/// C 型: 内腔の外の、帽子状の造影剤の溜まり(流れ去った後も残る)
fn cap(branch: &TreeBranch, site: &Site, angle: f64) -> Option<Feature> {
    let points = along(branch, site, -2.6, 2.6, 0.4)
        .into_iter()
        .map(|(t, at)| {
            let r = 0.8 * at.normal_radius_mm * taper(t);
            let out = at.normal_radius_mm + 0.7 * r;
            FeaturePoint::anchored(
                add_scaled(at.frame.axis, at.frame.toward(angle), out),
                r,
                (site.branch, at.nearest),
                250.0,
                1.0,
            )
        })
        .collect();
    Feature::new(
        FeatureKind::Stain,
        branch.vessel,
        PERSISTENT_WASHOUT_MS,
        points,
    )
}

/// D 型: らせん状の欠損と、その外を巻く染まり(ピッチ約 6 mm)
fn spiral(branch: &TreeBranch, site: &Site, from: f64, to: f64, angle: f64) -> Vec<Feature> {
    const PITCH_MM: f64 = 6.0;
    let samples = along(branch, site, from, to, 0.35);
    let turn =
        |k: usize| angle + TAU * (k as f64 * (to - from) / samples.len().max(1) as f64) / PITCH_MM;
    let defect = samples
        .iter()
        .enumerate()
        .filter(|(_, (_, at))| at.radius_mm > 0.3)
        .map(|(k, (_, at))| {
            FeaturePoint::anchored(
                add_scaled(at.center, at.frame.toward(turn(k)), 0.55 * at.radius_mm),
                0.25 * at.radius_mm,
                (site.branch, at.nearest),
                0.0,
                0.8,
            )
        })
        .collect();
    let stain = samples
        .iter()
        .enumerate()
        .map(|(k, (t, at))| {
            let r = 0.3 * at.normal_radius_mm * taper(*t);
            FeaturePoint::anchored(
                add_scaled(at.center, at.frame.toward(turn(k)), at.radius_mm + 0.12 + r),
                r,
                (site.branch, at.nearest),
                200.0,
                0.7,
            )
        })
        .collect();
    [
        Feature::new(FeatureKind::Defect, branch.vessel, 0.0, defect),
        Feature::new(FeatureKind::Stain, branch.vessel, 1800.0, stain),
    ]
    .into_iter()
    .flatten()
    .collect()
}
