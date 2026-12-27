//! 血栓(TIMI の血栓の分類 0〜5。Gibson 2001)。
//!
//! - 1: 血栓かもしれない(淡いかすみ・ふちの不整) → 淡い欠損
//! - 2〜4: 確かな血栓。三方を造影剤に囲まれた内腔の中の欠損。最大の長さが血管の径の 1/2 以下・1/2〜2 倍・2 倍以上
//! - 5: 閉塞。凸の形で急に途切れ、手前の造影剤が流れ去らずに残る
//!
//! 血栓には造影剤がしみ込み、流れ去った後も淡く残る(staining)。残る時間の臨床の値は見つからないので目安(監修の前)。

use super::Site;
use crate::anatomy::feature::{Feature, FeatureKind, FeaturePoint};
use crate::anatomy::tree::TreeBranch;
use crate::case::Lesion;
use crate::geom::add_scaled;

/// 血栓の染まりが流れ去る時定数(ms)と、手前の止まった造影剤の時定数(ms)
pub(super) const STAIN_WASHOUT_MS: f64 = 1500.0;
pub(super) const STAGNANT_WASHOUT_MS: f64 = 1400.0;

pub(super) fn add(branch: &TreeBranch, site: &Site, lesion: &Lesion) -> Vec<Feature> {
    let half = site.profile.half;
    // (径に対する長さ・径に対する太さ(半径)・引く割合)
    let (length, radius, level) = match lesion.thrombus {
        0 => return vec![],
        1 => (0.9, 0.3, 0.35),
        2 => (0.45, 0.22, 1.0),
        3 => (1.3, 0.32, 1.0),
        4 => (2.6, 0.36, 1.0),
        _ => return stagnation(branch, site, 7.0).into_iter().collect(),
    };
    // 疑い(1)は病変の中のかすみ。確かな血栓(2〜4)は、狭まりのすぐ先の太さの戻った内腔に、壁に付いて伸びる
    let offset = if lesion.thrombus == 1 {
        0.5 * half
    } else {
        let diameter = site
            .lumen_at(branch, 0.0)
            .map_or(3.0, |at| 2.0 * at.normal_radius_mm);
        0.8 * half + 0.5 * length * diameter
    };
    let mut out: Vec<Feature> = blob(branch, site, offset, length, radius, level, 0.0)
        .into_iter()
        .collect();
    if lesion.thrombus >= 2 {
        out.extend(blob(
            branch,
            site,
            offset,
            length,
            radius,
            0.25,
            STAIN_WASHOUT_MS,
        ));
    }
    out
}

/// 内腔の中の、片側の壁に付いた楕円体の欠損(washout_ms > 0 なら、同じ形の染まり)。
/// 長さと太さは、病変の所の正常な径に対する割合
pub(super) fn blob(
    branch: &TreeBranch,
    site: &Site,
    offset: f64,
    length: f64,
    radius: f64,
    level: f64,
    washout_ms: f64,
) -> Option<Feature> {
    let middle = site.lumen_at(branch, offset)?;
    let diameter = 2.0 * middle.normal_radius_mm;
    let length = (length * diameter).max(0.8);
    let steps = ((length / 0.4).ceil() as usize).max(2);
    let samples: Vec<_> = (0..=steps)
        .filter_map(|k| site.lumen_at(branch, offset + length * (k as f64 / steps as f64 - 0.5)))
        .collect();
    // 内腔からはみ出さない太さ
    let narrowest = samples.iter().map(|s| s.radius_mm).fold(f64::MAX, f64::min);
    let radius = (radius * diameter).min(0.85 * narrowest);
    if radius < 0.08 {
        return None;
    }
    let wall = site.angle + 2.0;
    let points = samples
        .iter()
        .enumerate()
        .map(|(k, at)| {
            let x = 2.0 * k as f64 / steps as f64 - 1.0;
            let r = (radius * libm::sqrt((1.0 - x * x).max(0.0))).max(0.04);
            // 片側の壁に寄せる(三方が造影剤に囲まれる)
            let center = add_scaled(at.center, at.frame.toward(wall), 0.85 * (at.radius_mm - r));
            FeaturePoint::anchored(center, r, (site.branch, at.nearest), 150.0, level)
        })
        .collect();
    let kind = if washout_ms > 0.0 {
        FeatureKind::Stain
    } else {
        FeatureKind::Defect
    };
    Feature::new(kind, branch.vessel, washout_ms, points)
}

/// 閉塞の手前の造影剤。上流から洗い流され、断端に近い部分ほど遅く抜ける。
pub(super) fn stagnation(branch: &TreeBranch, site: &Site, length: f64) -> Option<Feature> {
    let end = site.profile.proximal_shoulder() + 0.6;
    let steps = (length / 0.5).ceil() as usize;
    let points = (0..=steps)
        .filter_map(|k| {
            let t = k as f64 / steps as f64;
            let at = site.lumen_at(branch, end - length * (1.0 - t))?;
            (at.radius_mm > 0.05).then(|| {
                // 同じ濃さの円柱が孤立して残らないよう、近位端から幅と濃さを連続的に増やす。
                let retained = t * t * (3.0 - 2.0 * t);
                FeaturePoint::anchored(
                    at.center,
                    at.radius_mm * (0.45 + 0.5 * retained),
                    (site.branch, at.nearest),
                    0.0,
                    0.48 * retained * t,
                )
            })
        })
        .collect();
    Feature::new(
        FeatureKind::Stagnant,
        branch.vessel,
        STAGNANT_WASHOUT_MS,
        points,
    )
}
