//! 大動脈の形(基部・入口部・上行・弓・下行・腕へ向かう分枝)。カテーテルの道筋と、カスプへの造影剤の広がりに使う。
//!
//! 位置は呼び出す側が渡す(いまは測定用の仮の場面。BodyParts3D の位置合わせができたら、その値を渡す)。
//! 寸法の目安と出典は docs/research/cath-catheters.md(入口部の高さ・左右の開きは CT の実測。向きは解剖からの推定)。

use libm::{cos, sin};
use serde::{Deserialize, Serialize};

use crate::error::CathError;
use crate::geom::{
    Curve, Vec3, add_scaled, cross, lerp, perpendicular, scale, smoothstep, unit_or,
};
use crate::segment::Vessel;

/// 大動脈の形の指定(患者の座標・mm)
#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct AortaSpec {
    /// 弁輪の中心
    pub annulus: Vec3,
    /// 基部の軸(左室から大動脈へ)
    pub axis: Vec3,
    /// 体の前の向き(軸に直交させて使う)
    pub anterior: Vec3,
    pub annulus_radius_mm: f64,
    pub sinus_radius_mm: f64,
    /// 弁輪から ST 接合部まで
    pub sinus_height_mm: f64,
    pub stj_radius_mm: f64,
    pub ascending_radius_mm: f64,
    pub arch_radius_mm: f64,
    pub descending_radius_mm: f64,
    /// 入口部の高さ(弁輪から)
    pub left_ostium_height_mm: f64,
    pub right_ostium_height_mm: f64,
    /// 右の入口部の向き(前を 0 度、患者の左へ回る向きを正)
    pub right_ostium_angle_deg: f64,
    /// 右の入口部から左の入口部までの開き(度)
    pub ostia_separation_deg: f64,
    /// ST 接合部より先の、中心線の通る点(上行 → 弓 → 下行。足の側まで)
    pub centerline: Vec<Vec3>,
    /// `centerline` の中で、弓が始まる点と終わる点の番号
    pub arch_start: usize,
    pub arch_end: usize,
    /// 腕頭動脈〜右鎖骨下動脈の通る点(弓から右腕へ)
    pub brachiocephalic: Vec<Vec3>,
    /// 左鎖骨下動脈の通る点(弓から左腕へ)
    pub left_subclavian: Vec<Vec3>,
}

/// 冠動脈の入口部
#[derive(Clone, Copy, Debug)]
pub struct Ostium {
    pub position: Vec3,
    /// 大動脈の壁から外へ向かう向き(冠動脈が出ていく向き)
    pub outward: Vec3,
    /// 中心線の上の道のり(弁輪から)
    pub along: f64,
}

/// カスプ(バルサルバ洞)の中で、造影剤が溜まる所(楕円体で近似する)
#[derive(Clone, Copy, Debug)]
pub struct SinusPool {
    pub center: Vec3,
    /// 楕円体の軸の向き(壁へ・周り・基部の軸)と、それぞれの半径(mm)
    pub axes: [Vec3; 3],
    pub radii: [f64; 3],
}

#[derive(Clone, Debug)]
pub struct Aorta {
    pub spec: AortaSpec,
    pub axis: Vec3,
    anterior: Vec3,
    leftward: Vec3,
    /// 弁輪から足の側までの中心線
    pub line: Curve,
    pub arch_start: f64,
    pub arch_end: f64,
    pub brachiocephalic: Curve,
    pub left_subclavian: Curve,
}

impl Aorta {
    pub fn new(spec: AortaSpec) -> Result<Self, CathError> {
        let fail = |message: &str| Err(CathError::Case(format!("大動脈: {message}")));
        if spec.centerline.len() < 4 || spec.arch_start >= spec.arch_end {
            return fail("中心線の点が足りないか、弓の番号が正しくありません");
        }
        if spec.arch_end >= spec.centerline.len() {
            return fail("弓の終わりの番号が、中心線の点の数を超えています");
        }
        if spec.brachiocephalic.len() < 2 || spec.left_subclavian.len() < 2 {
            return fail("腕へ向かう分枝の点が足りません");
        }
        let axis = unit_or(spec.axis, [0.0, 0.0, 1.0]);
        let anterior = perpendicular(spec.anterior, axis, [0.0, -1.0, 0.0]);
        // 軸が頭の向き・anterior が前なら、患者の左
        let leftward = cross(axis, anterior);
        let mut control = vec![
            spec.annulus,
            add_scaled(spec.annulus, axis, spec.sinus_height_mm),
        ];
        control.extend(spec.centerline.iter().copied());
        let line = Curve::through(&control, 1.0);
        let arch_start = line.nearest(spec.centerline[spec.arch_start]).0;
        let arch_end = line.nearest(spec.centerline[spec.arch_end]).0;
        let brachiocephalic = Curve::through(&spec.brachiocephalic, 1.0);
        let left_subclavian = Curve::through(&spec.left_subclavian, 1.0);
        Ok(Aorta {
            spec,
            axis,
            anterior,
            leftward,
            line,
            arch_start,
            arch_end,
            brachiocephalic,
            left_subclavian,
        })
    }

    /// 入口部の向き(基部の軸に直交する面の中)
    fn ostium_direction(&self, vessel: Vessel) -> Vec3 {
        let degrees = match vessel {
            Vessel::Rca => self.spec.right_ostium_angle_deg,
            Vessel::Lca => self.spec.right_ostium_angle_deg + self.spec.ostia_separation_deg,
        };
        let angle = degrees.to_radians();
        add_scaled(scale(self.anterior, cos(angle)), self.leftward, sin(angle))
    }

    pub fn ostium(&self, vessel: Vessel) -> Ostium {
        let height = match vessel {
            Vessel::Lca => self.spec.left_ostium_height_mm,
            Vessel::Rca => self.spec.right_ostium_height_mm,
        };
        let outward = self.ostium_direction(vessel);
        let on_axis = add_scaled(self.spec.annulus, self.axis, height);
        Ostium {
            position: add_scaled(on_axis, outward, self.radius_at(height)),
            outward,
            along: height,
        }
    }

    /// 中心線の道のり `s`(弁輪から)での、内腔の半径
    pub fn radius_at(&self, s: f64) -> f64 {
        let spec = &self.spec;
        let height = spec.sinus_height_mm.max(1.0);
        if s <= height {
            // 洞のふくらみ: 弁輪から ST 接合部へ細くなりつつ、中ほどで最も広い
            let t = (s / height).clamp(0.0, 1.0);
            let base = spec.annulus_radius_mm + (spec.stj_radius_mm - spec.annulus_radius_mm) * t;
            let bulge = spec.sinus_radius_mm - (spec.annulus_radius_mm + spec.stj_radius_mm) / 2.0;
            return base + bulge.max(0.0) * sin(core::f64::consts::PI * t);
        }
        let ascending = spec.stj_radius_mm
            + (spec.ascending_radius_mm - spec.stj_radius_mm)
                * smoothstep(height, height + 15.0, s);
        let arch = ascending
            + (spec.arch_radius_mm - ascending)
                * smoothstep(self.arch_start - 10.0, self.arch_start + 10.0, s);
        arch + (spec.descending_radius_mm - arch)
            * smoothstep(self.arch_end - 10.0, self.arch_end + 10.0, s)
    }

    /// 道のり `s` の断面で、向き `toward` の側の壁から `inset` だけ内側の点
    pub fn wall_point(&self, s: f64, toward: Vec3, inset: f64) -> Vec3 {
        let tangent = self.line.tangent(s);
        let direction = perpendicular(toward, tangent, self.anterior);
        add_scaled(
            self.line.at(s),
            direction,
            (self.radius_at(s) - inset).max(0.0),
        )
    }

    /// 道のり `s` の断面で、中心から向き `toward` へ、半径の `fraction` 倍だけ寄った点
    pub fn lumen_point(&self, s: f64, toward: Vec3, fraction: f64) -> Vec3 {
        let tangent = self.line.tangent(s);
        let direction = perpendicular(toward, tangent, self.anterior);
        add_scaled(self.line.at(s), direction, self.radius_at(s) * fraction)
    }

    /// その入口部のある洞の、造影剤が溜まる所(入口部より下の、壁と弁尖の間)
    pub fn sinus_pool(&self, vessel: Vessel) -> SinusPool {
        let ostium = self.ostium(vessel);
        let height = ostium.along * 0.5;
        let radius = self.radius_at(height);
        let on_axis = add_scaled(self.spec.annulus, self.axis, height);
        let around = cross(self.axis, ostium.outward);
        SinusPool {
            center: add_scaled(on_axis, ostium.outward, radius * 0.6),
            axes: [ostium.outward, around, self.axis],
            radii: [radius * 0.38, radius * 0.55, ostium.along * 0.5],
        }
    }

    /// 収縮期に、あふれた造影剤が入口部から上行大動脈へ流れていく道筋(入口部の側の壁寄りを、上へ)
    pub fn plume_line(&self, vessel: Vessel, length_mm: f64) -> Vec<Vec3> {
        let ostium = self.ostium(vessel);
        let count = length_mm.max(2.0).ceil() as usize;
        (0..=count)
            .map(|i| {
                let t = i as f64 / count as f64;
                // 入口部の近くは壁寄り、上がるにつれて内腔の中ほどへ
                self.lumen_point(ostium.along + length_mm * t, ostium.outward, 0.7 - 0.35 * t)
            })
            .collect()
    }

    /// 2 つの向きの間を、道のりに沿って入れ替えるときの向き
    pub fn blend_direction(a: Vec3, b: Vec3, t: f64) -> Vec3 {
        unit_or(lerp(a, b, t), b)
    }
}
