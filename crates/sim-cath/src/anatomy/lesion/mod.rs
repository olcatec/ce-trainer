//! 病変(狭窄・閉塞)を冠動脈の木に入れる。内腔を、病変の長さの中で なめらかに細くし、偏心なら内腔を片側へずらす。
//! 内腔の形(滑らか・不整・潰瘍・張り出し・多発)、石灰化、血栓、解離は、内腔の形を変えるか、
//! 木の外の形(feature.rs)を足して表す。文献と値の出典は docs/research/cath-lesions.md。
//!
//! 病変の指定は症例の形(`case::Lesion`)をそのまま使う。形は表示用(浮動小数)で、採点とハッシュには使わない。
//! 値は目安(監修の前)。

mod calcium;
mod dissection;
mod profile;
mod shape;
mod thrombus;

use sim_common::rng::Rng;

use super::feature::Feature;
use super::tree::TreeBranch;
use crate::case::{Lesion, LesionKind, Morphology};
use crate::geom::{Vec3, add_scaled, cross, lerp, perpendicular, scale, sub, unit_or};
use profile::Profile;

/// 病変の場所(流れの計算と側副血行路に使う)
#[derive(Clone, Copy, Debug)]
pub struct LesionMark {
    pub branch: usize,
    /// 病変の中ほどの点の番号
    pub center: usize,
    /// 病変の先へ流れる安静時の血流の割合(0〜1。壁運動と側副血行路に使う)
    pub flow: f64,
    /// 病変の先で、造影剤が進む速さの割合(0〜1。届くまでの時間・濃さ・写る太さに使う)
    pub transit: f64,
    /// 症例の病変の並びの中の番号
    pub lesion: usize,
}

/// 狭窄度(直径の %)と、安静時に病変の先へ流れる血流の割合の目安(壁運動に使う)。
/// 安静時は自己調節で 85 % くらいまでは保たれ(Gould 1974)、90 % で少し、99 % で大きく減る。100 % は順行性に流れない
const FLOW_BY_SEVERITY: [(f64, f64); 6] = [
    (0.0, 1.0),
    (50.0, 1.0),
    (75.0, 0.97),
    (90.0, 0.8),
    (99.0, 0.25),
    (100.0, 0.0),
];

/// 狭窄度と、病変の先で造影剤が進む速さの割合の目安(届くまでの時間に使う)。
/// 75 % 以下の補正 TIMI フレームカウントはほぼ正常(Li 2021)。90 % は病変の先が遅れ、前下行枝の終わりまで約 1.1〜1.2 秒
/// (補正 TIMI フレームカウント約 35。Ozdemir 2003 のステント前 35.3)。99 % は TIMI 2 の遅い流れで約 2 秒以上(60 台。Gibson 1996)。
/// 安静時の血流(FLOW_BY_SEVERITY)より遅くする: 造影剤の注入の勢いが狭窄で止まり、病変の先は自分の流れだけで満たされるため(推定)
const TRANSIT_BY_SEVERITY: [(f64, f64); 6] = [
    (0.0, 1.0),
    (50.0, 1.0),
    (75.0, 0.97),
    (90.0, 0.55),
    (99.0, 0.2),
    (100.0, 0.0),
];

pub fn flow_fraction(severity_pct: u32) -> f64 {
    _interpolate(&FLOW_BY_SEVERITY, severity_pct)
}

pub fn transit_fraction(severity_pct: u32) -> f64 {
    _interpolate(&TRANSIT_BY_SEVERITY, severity_pct)
}

fn _interpolate(table: &[(f64, f64)], severity_pct: u32) -> f64 {
    let x = f64::from(severity_pct.min(100));
    for pair in table.windows(2) {
        let ((x0, y0), (x1, y1)) = (pair[0], pair[1]);
        if x <= x1 {
            return y0 + (y1 - y0) * (x - x0) / (x1 - x0);
        }
    }
    0.0
}

/// 内腔が途切れる病変か(100 %・CTO・急性の閉塞・TIMI 血栓 5・閉塞する解離)
pub fn occludes(lesion: &Lesion) -> bool {
    lesion.severity_pct >= 100
        || lesion.kind != LesionKind::Stenosis
        || lesion.thrombus >= 5
        || lesion.dissection.is_some_and(|d| d.occludes())
}

/// 点の向き: 狭める前の中心と、接線・それに直交する 2 本
#[derive(Clone, Copy, Debug)]
pub(crate) struct Frame {
    pub axis: Vec3,
    pub tangent: Vec3,
    pub u: Vec3,
    pub v: Vec3,
}

impl Frame {
    /// 血管の軸のまわりの角度 angle の向き
    pub fn toward(&self, angle: f64) -> Vec3 {
        add_scaled(scale(self.u, libm::cos(angle)), self.v, libm::sin(angle))
    }
}

/// 中心線の位置 s での内腔(狭めた後)
#[derive(Clone, Copy, Debug)]
pub(crate) struct LumenAt {
    pub center: Vec3,
    pub radius_mm: f64,
    pub normal_radius_mm: f64,
    pub frame: Frame,
    /// いちばん近い木の点
    pub nearest: usize,
}

/// 病変の場所と形
pub(crate) struct Site {
    pub branch: usize,
    pub at_mm: f64,
    pub profile: Profile,
    /// 偏心で内腔がずれる向き(血管の軸のまわりの角度)。プラークの厚い側はその反対
    pub angle: f64,
    pub frames: Vec<Frame>,
}

impl Site {
    /// プラークの厚い側の角度
    pub fn plaque_angle(&self) -> f64 {
        self.angle + core::f64::consts::PI
    }

    /// 中心線の位置(病変の中ほどからの距離 offset_mm)での内腔。枝の外なら None
    pub fn lumen_at(&self, branch: &TreeBranch, offset_mm: f64) -> Option<LumenAt> {
        let s = self.at_mm + offset_mm;
        let points = &branch.points;
        let last = points.len().checked_sub(1)?;
        if s < points[0].from_ostium_mm || s > points[last].from_ostium_mm {
            return None;
        }
        let i = points
            .partition_point(|p| p.from_ostium_mm <= s)
            .clamp(1, last)
            - 1;
        let (a, b) = (&points[i], &points[i + 1]);
        let span = (b.from_ostium_mm - a.from_ostium_mm).max(1e-9);
        let t = ((s - a.from_ostium_mm) / span).clamp(0.0, 1.0);
        let (fa, fb) = (self.frames[i], self.frames[i + 1]);
        let tangent = unit_or(lerp(fa.tangent, fb.tangent, t), fa.tangent);
        let u = perpendicular(lerp(fa.u, fb.u, t), tangent, fa.u);
        Some(LumenAt {
            center: lerp(a.position, b.position, t),
            radius_mm: a.radius_mm + (b.radius_mm - a.radius_mm) * t,
            normal_radius_mm: a.normal_radius_mm + (b.normal_radius_mm - a.normal_radius_mm) * t,
            frame: Frame {
                axis: lerp(fa.axis, fb.axis, t),
                tangent,
                u,
                v: cross(tangent, u),
            },
            nearest: if t < 0.5 { i } else { i + 1 },
        })
    }
}

/// 枝の点ごとの向き(狭める前に決める)
fn frames(branch: &TreeBranch, center: usize) -> Vec<Frame> {
    let points = &branch.points;
    let count = points.len();
    let mut frames: Vec<_> = (0..count)
        .map(|i| {
            let previous = points[i.saturating_sub(1)].position;
            let next = points[(i + 1).min(count - 1)].position;
            let tangent = unit_or(sub(next, previous), [0.0, 0.0, 1.0]);
            let u = perpendicular([0.0, 0.0, 1.0], tangent, [1.0, 0.0, 0.0]);
            Frame {
                axis: points[i].position,
                tangent,
                u,
                v: cross(tangent, u),
            }
        })
        .collect();
    // 中心の偏心方向を前後の断面へ移す。接線が頭尾軸を横切っても内腔を反対側へ飛ばさない。
    for i in (0..center).rev().chain(center + 1..count) {
        let previous = if i < center { i + 1 } else { i - 1 };
        let u = frames[previous].u;
        let f = &mut frames[i];
        f.u = perpendicular(u, f.tangent, f.u);
        f.v = cross(f.tangent, f.u);
    }
    frames
}

/// 狭窄の両端と前後 3 mm の比較区間に追加の枝を出さない。同じ枝なら区域の境界を越える。
pub(super) fn protect_origins(
    branches: &[TreeBranch],
    marks: &[LesionMark],
    lesions: &[Lesion],
    reference: &mut [[f32; 5]],
) {
    const MARGIN_MM: f64 = 3.0;
    for mark in marks {
        let lesion = &lesions[mark.lesion];
        let profile = Profile::of(lesion);
        let wide = if lesion.morphology == Morphology::Multiple {
            profile.multiple_half_mm()
        } else {
            0.0
        };
        let points = &branches[mark.branch].points;
        let center = points[mark.center].from_ostium_mm;
        let start = center - profile.edge_proximal.max(wide) - MARGIN_MM;
        let end = center + profile.edge_distal.max(wide) + MARGIN_MM;
        let first: usize = branches[..mark.branch].iter().map(|b| b.points.len()).sum();
        for (i, point) in points.iter().enumerate() {
            if (start..=end).contains(&point.from_ostium_mm) {
                reference[first + i][4] = 1.0;
            }
        }
    }
}

/// 病変を入れる。区域がその木に無い病変は飛ばす。入れた病変の場所と、木の外の形を返す
pub fn apply(
    branches: &mut [TreeBranch],
    lesions: &[Lesion],
    seed: u64,
) -> (Vec<LesionMark>, Vec<Feature>) {
    let mut rng = Rng::new(seed ^ 0x4c45_5349_4f4e);
    let mut marks = vec![];
    let mut features = vec![];
    for (n, lesion) in lesions.iter().enumerate() {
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
        // 偏心の向き(血管の軸のまわりの角度)は種から
        let angle = f64::from(rng.below(6_284)) / 1_000.0;
        // 形のゆらぎは病変ごとの種から(ほかの病変の向きを変えない)
        let mut local = Rng::new(seed ^ 0x4c45_5349_4f4e ^ ((n as u64 + 1) << 32));
        let branch = &mut branches[b];
        let site = Site {
            branch: b,
            at_mm: branch.points[center].from_ostium_mm,
            profile: Profile::of(lesion),
            angle,
            frames: frames(branch, center),
        };
        let occluded = occludes(lesion);
        shape::narrow(branch, &site, lesion, occluded, &mut local);
        let branch = &branches[b];
        if !occluded {
            features.extend(shape::pockets(branch, &site, lesion));
        }
        features.extend(calcium::shell(branch, &site, lesion, &mut local));
        features.extend(thrombus::add(branch, &site, lesion));
        features.extend(dissection::add(branch, &site, lesion));
        let (flow, transit) = if occluded {
            (0.0, 0.0)
        } else {
            (
                flow_fraction(lesion.severity_pct),
                transit_fraction(lesion.severity_pct),
            )
        };
        marks.push(LesionMark {
            branch: b,
            center,
            flow,
            transit,
            lesion: n,
        });
    }
    (marks, features)
}
