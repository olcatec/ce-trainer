//! 内腔の形。狭窄度と偏心で狭め、形(Ambrose)に合わせて、ふちを不整にし、潰瘍のくぼみ・張り出した縁の下の回り込みを足す。
//!
//! 狭窄は病変の長さの中で一様ではなく、狭まりが強まったり弱まったりしながら、一番狭い 1 か所(最小内腔径)で症例の狭窄度になる
//! (狭窄度は最小内腔径と参照径の比。QCA の定義)。起伏(Relief)は一番狭い所から離れるほど狭まりを弱め、
//! 最後に、病変の中の一番強い狭まりが狭窄度にちょうど合うように割り戻す。SCAD の長い滑らかな狭窄と閉塞には起伏を入れない。
//!
//! 造影は内腔の影だけを写すので、繊維性か脂質性かは形からは分からない。破綻したプラーク(多くは脂質に富む)は、
//! 不整・偏心・潰瘍・張り出した縁になりやすい(Ambrose 1985 の II 型)。値は目安(監修の前)。

use core::f64::consts::{PI, TAU};

use sim_common::rng::Rng;

use super::Site;
use crate::anatomy::feature::{Feature, FeatureKind, FeaturePoint};
use crate::anatomy::tree::TreeBranch;
use crate::case::{Dissection, Lesion, Morphology};
use crate::geom::add_scaled;

/// ふちのゆらぎ。波長の違う 2 つの正弦波の和(-1〜1)
struct Ripple {
    /// プラークの厚みに対する、ゆらぎの割合
    amount: f64,
    /// 病変の外まで広がる、細かな不整(多発の不整。半径に対する割合)
    wide: f64,
    /// 中心の横ずれ(プラークの厚みに対する割合)
    sway: f64,
    phases: [f64; 3],
}

impl Ripple {
    fn new(morphology: Morphology, rng: &mut Rng) -> Ripple {
        let (amount, wide, sway) = match morphology {
            Morphology::Smooth => (0.0, 0.0, 0.0),
            Morphology::Irregular => (0.35, 0.0, 0.25),
            Morphology::Ulcerated => (0.15, 0.0, 0.1),
            Morphology::Overhanging => (0.1, 0.0, 0.0),
            Morphology::Multiple => (0.5, 0.12, 0.3),
        };
        let mut phase = || f64::from(rng.below(6_284)) / 1_000.0;
        Ripple {
            amount,
            wide,
            sway,
            phases: [phase(), phase(), phase()],
        }
    }

    fn at(&self, s: f64, k: usize) -> f64 {
        let p = self.phases[k];
        0.6 * libm::sin(TAU * s / 1.4 + p) + 0.4 * libm::sin(TAU * s / 3.1 + 1.7 * p)
    }
}

/// 狭窄の起伏: 一番狭い所(中ほどから shift_mm)で 0、離れると波打ちながら 0〜1。
/// 狭まりは `1 − depth × 起伏` 倍になる(一番狭い所では弱めない)
struct Relief {
    depth: f64,
    shift_mm: f64,
    /// 2 つの波の(波長 mm・重み)
    waves: [(f64, f64); 2],
}

impl Relief {
    /// SCAD の長い滑らかな狭窄・閉塞には入れない
    fn new(lesion: &Lesion, site: &Site, occluded: bool, rng: &mut Rng) -> Option<Relief> {
        let scad = matches!(
            lesion.dissection,
            Some(
                Dissection::Scad1
                    | Dissection::Scad2a
                    | Dissection::Scad2b
                    | Dissection::Scad3
                    | Dissection::Scad4
            )
        );
        if occluded || scad {
            return None;
        }
        let mut unit = || f64::from(rng.below(1_001)) / 1_000.0;
        let depth = 0.4 + 0.2 * unit();
        // 一番狭い所は、平らな所の中で中ほどから少しずれる
        let flat = site.profile.flat_proximal.min(site.profile.flat_distal);
        let shift_mm = (unit() - 0.5) * flat;
        let first = 3.0 + 2.0 * unit();
        let second = 5.5 + 3.0 * unit();
        let share = 0.5 + 0.3 * unit();
        Some(Relief {
            depth,
            shift_mm,
            waves: [(first, share), (second, 1.0 - share)],
        })
    }

    /// 狭まりに掛ける倍率(1 − depth 〜 1)
    fn factor(&self, offset_mm: f64) -> f64 {
        let s = offset_mm - self.shift_mm;
        let rise: f64 = self
            .waves
            .iter()
            .map(|&(length, weight)| weight * 0.5 * (1.0 - libm::cos(TAU * s / length)))
            .sum();
        // 一番狭い所のすぐ近くは、波の始まりで狭まりが急に弱まらないよう、なだらかにする
        let near = (s.abs() / 1.2).min(1.0);
        1.0 - self.depth * rise * near
    }
}

/// 内腔を狭める(狭窄度・起伏・偏心・ふちの不整)
pub(super) fn narrow(
    branch: &mut TreeBranch,
    site: &Site,
    lesion: &Lesion,
    occluded: bool,
    rng: &mut Rng,
) {
    let severity = f64::from(lesion.severity_pct.min(100)) / 100.0;
    let eccentric = f64::from(lesion.eccentricity_pct.min(100)) / 100.0;
    let ripple = Ripple::new(lesion.morphology, rng);
    let relief = Relief::new(lesion, site, occluded, rng);
    let side_angle = site.angle;
    // 点ごとの、病変の狭まり(狭窄度に掛ける割合。起伏とふちの不整を入れたもの)と、多発の不整の広がり
    let shares: Vec<(f64, f64, f64)> = site
        .frames
        .iter()
        .enumerate()
        .map(|(i, _)| {
            let offset = branch.points[i].from_ostium_mm - site.at_mm;
            let w = site.profile.weight(offset);
            let shaped = relief.as_ref().map_or(1.0, |r| r.factor(offset));
            let share = w * shaped * (1.0 + ripple.amount * ripple.at(offset, 0));
            // 多発の不整は、病変の倍ほどの長さに広がる
            let wide = if ripple.wide > 0.0 {
                let u = offset.abs() / (2.2 * site.profile.half);
                if u < 1.0 { 1.0 - u * u } else { 0.0 }
            } else {
                0.0
            };
            (w, share, wide)
        })
        .collect();
    // 一番強い狭まりが、ちょうど狭窄度になるように割り戻す(閉塞は中ほどを 0 にするので割り戻さない)
    let peak = shares
        .iter()
        .filter(|&&(w, _, _)| w > 0.0)
        .map(|&(_, share, _)| share)
        .fold(0.0, f64::max);
    let norm = if occluded || peak <= 0.0 {
        1.0
    } else {
        1.0 / peak
    };
    for (i, frame) in site.frames.iter().enumerate() {
        let offset = branch.points[i].from_ostium_mm - site.at_mm;
        let (w, share, wide) = shares[i];
        if w <= 0.0 && wide <= 0.0 {
            continue;
        }
        let point = &mut branch.points[i];
        let r = point.radius_mm;
        let mut plaque = r * severity * share * norm;
        plaque += r * ripple.wide * wide * ripple.at(offset * 0.7, 1);
        let narrowed = (r - plaque).clamp(r * 0.01, r * 1.1);
        if occluded && w >= 0.999 {
            point.radius_mm = 0.0;
            continue;
        }
        let mut center = point.position;
        if eccentric > 0.0 && !occluded {
            center = add_scaled(center, frame.toward(side_angle), (r - narrowed) * eccentric);
        }
        if ripple.sway > 0.0 {
            let sway = ripple.sway * (r - narrowed).max(0.0) * ripple.at(offset, 2);
            center = add_scaled(center, frame.toward(side_angle + PI / 2.0), sway);
        }
        point.position = center;
        point.radius_mm = narrowed;
    }
}

/// 潰瘍のくぼみ(約 2.4 mm × 深さ 0.9 mm)と、張り出した縁の下への回り込み。内腔とつながり、造影剤で満ちる
pub(super) fn pockets(branch: &TreeBranch, site: &Site, lesion: &Lesion) -> Vec<Feature> {
    let half = site.profile.half;
    let plaque = site.plaque_angle();
    let eccentric = f64::from(lesion.eccentricity_pct.min(100)) / 100.0;
    let made = match lesion.morphology {
        Morphology::Ulcerated => vec![crater(
            branch,
            site,
            0.2 * half,
            plaque,
            0.9,
            2.4,
            eccentric,
        )],
        Morphology::Multiple => vec![
            crater(
                branch,
                site,
                -0.35 * half,
                plaque - 0.6,
                0.6,
                1.6,
                eccentric,
            ),
            crater(branch, site, 0.5 * half, plaque + 0.7, 0.6, 1.6, eccentric),
        ],
        Morphology::Overhanging => vec![undercut(branch, site, plaque)],
        Morphology::Smooth | Morphology::Irregular => vec![],
    };
    made.into_iter().flatten().collect()
}

/// 潰瘍のくぼみ: 内腔のふちから、プラークの側へ depth だけ入る短い管
fn crater(
    branch: &TreeBranch,
    site: &Site,
    offset: f64,
    angle: f64,
    depth: f64,
    length: f64,
    eccentric: f64,
) -> Option<Feature> {
    const SHAPE: [f64; 5] = [0.5, 0.9, 1.0, 0.9, 0.5];
    let middle = site.lumen_at(branch, offset)?;
    // プラークの厚み(偏心では厚い側が厚い)より深くはしない
    let room = (middle.normal_radius_mm - middle.radius_mm) * (1.0 + eccentric);
    let depth = depth.min(0.8 * room).max(0.25);
    let radius = 0.6 * depth;
    let points = SHAPE
        .iter()
        .enumerate()
        .filter_map(|(k, &shape)| {
            let at = site.lumen_at(branch, offset + length * (k as f64 / 4.0 - 0.5))?;
            let out = at.radius_mm + depth - radius;
            Some(FeaturePoint::anchored(
                add_scaled(at.center, at.frame.toward(angle), out),
                radius * shape,
                (site.branch, at.nearest),
                40.0,
                1.0,
            ))
        })
        .collect();
    Feature::new(FeatureKind::Lumen, branch.vessel, 0.0, points)
}

/// 張り出した縁: 切り立った近位の肩の下へ、プラークに沿って造影剤が回り込む小さな袋
fn undercut(branch: &TreeBranch, site: &Site, angle: f64) -> Option<Feature> {
    let start = site.profile.proximal_shoulder();
    let points = (0..5)
        .filter_map(|k| {
            let at = site.lumen_at(branch, start + 0.4 * k as f64)?;
            let r = at.normal_radius_mm;
            let shape = if k == 0 || k == 4 { 0.6 } else { 1.0 };
            Some(FeaturePoint::anchored(
                add_scaled(at.frame.axis, at.frame.toward(angle), 0.72 * r),
                0.2 * r * shape,
                (site.branch, at.nearest),
                60.0,
                1.0,
            ))
        })
        .collect();
    Feature::new(FeatureKind::Lumen, branch.vessel, 0.0, points)
}
