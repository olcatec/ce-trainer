//! カテーテルの道筋。包装の中の形ではなく、「冠動脈にかかった状態の形」を作る。
//!
//! かかった状態では、あらかじめ付いた曲がりは大動脈の壁で大きく開かれるので、もとの形はあまり効かない
//! (2026-12-11 オーナー指摘)。そこで、どこから入り、大動脈のどの壁にもたれ、どの角度で内腔を渡り、
//! 入口部にどう入るかから作る。基本のカテーテルは JL・JR・IL(2026-12-11 オーナー決定)。
//! 調査と、形を読み取った図は docs/research/cath-catheters.md。
//!
//! - JL(左): 入口部の向かい(対側)の壁に 1 点でもたれ、そこから「腕」が内腔を斜めに渡って左の入口部へ下りる。
//!   腕と対側の壁の角度は、模型の写真で大腿から約 63°・右腕から約 37°(右腕からは腕が立ち、かぎの底が入口部より
//!   下がって、先が下から上がる)。腕が長いほど角度は小さい。短すぎると突っ張れず、先が上を向く
//! - IL(左・右): 対側の壁に長く沿い、入口部とほぼ同じ高さで、壁にほぼ直角(約 78°)に内腔を渡る。先は同軸に近い。
//!   右冠動脈にも同じカテーテルでかかる(JR に似たなめらかな曲がりで、対側の壁にもたれる)
//! - JR(右): 対側の壁の支えが無い。内腔の中ほどを下り、なめらかな曲がりで右の入口部へ。先は少し下を向く
//!
//! 道筋は「まっすぐな部分」と「決まった半径の曲がり」をつないで作る(`geom::fillet_path`)。拡張末期の形。
//! 拍動での動き(先は基部と一緒に動き、弓のあたりはほぼ動かない)は、描く側が重みを付けて足す。
//! 値は目安で、監修の前。

use libm::{acos, asin, cos, sin};
use serde::{Deserialize, Serialize};

use crate::aorta::Aorta;
use crate::error::CathError;
use crate::geom::{Vec3, add_scaled, distance, dot, fillet_path, scale, sub, unit_or};
use crate::segment::Vessel;

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum CatheterKind {
    /// Judkins Left
    Jl,
    /// Judkins Right
    Jr,
    /// Ikari Left(左右のどちらにもかかる)
    Il,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Approach {
    /// 大腿動脈から(下行大動脈を上がり、弓の外回りを越える)
    Femoral,
    /// 右腕から(腕頭動脈から上行大動脈へ。弓を越えない)
    RightArm,
    /// 左腕から(左鎖骨下動脈から、弓の内回りを通る)
    LeftArm,
}

#[derive(Clone, Copy, Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct CatheterSpec {
    pub kind: CatheterKind,
    pub approach: Approach,
    /// かける冠動脈。省くと JL・IL は左、JR は右。JL を右、JR を左にはかけられない
    #[serde(default)]
    pub vessel: Option<Vessel>,
    /// 番号(JL 4 なら 4.0)。JL・IL では「腕」の長さを決める。JR では使わない
    pub size: f64,
    /// 太さ(Fr)。外径は Fr ÷ 3 mm
    pub french: f64,
    /// 入口部に入る深さ(mm)
    pub depth_mm: f64,
}

/// できあがった道筋(手元の側 → 先)
#[derive(Clone, Debug)]
pub struct CatheterPath {
    pub points: Vec<Vec3>,
    pub radius_mm: f64,
    /// かかっている冠動脈
    pub vessel: Vessel,
    /// 対側の壁にもたれる点(JR には無い)
    pub contact: Option<Vec3>,
    /// 腕と対側の壁の角度(度。JR には無い)
    pub contact_angle_deg: Option<f64>,
    /// 先の向き
    pub tip_direction: Vec3,
}

/// シャフトの曲がりの半径(mm)
const SHAFT_RADIUS_MM: f64 = 30.0;
/// 角どうしの間をこれより詰めない(mm)。詰まると曲がりがきつくなる
const VERTEX_GAP_MM: f64 = 10.0;
/// 模型の写真で角度を読んだときの、上行大動脈の径の目安(mm)
const REFERENCE_DIAMETER_MM: f64 = 32.0;
/// 腕が壁に突っ張れる角度の上限(度)。これを超える長さの不足は、先の上向きになる
const BRACE_LIMIT_DEG: f64 = 85.0;
/// 腕が立つ(角度が小さい)ほど、かぎの底が下がって先が下から上がる: 先の上向き = 係数 × (80° − 角度)
const TILT_PER_DEG: f64 = 0.45;
const TILT_COAXIAL_AT_DEG: f64 = 80.0;
/// 腕が短すぎて突っ張れないときの、先の上向きの強さ(度)と上限
const TILT_SHORT_GAIN_DEG: f64 = 250.0;
const TILT_LIMIT_DEG: f64 = 30.0;
/// JR の曲がりの半径(mm)と、先の下向き(度)
const JR_RADIUS_MM: f64 = 14.0;
const JR_TILT_DEG: f64 = -10.0;

type Vertex = (Vec3, f64);

/// 対側の壁にもたれてかかる形(JL・IL)の決まり
struct Brace {
    /// 腕と対側の壁の角度(度)
    angle_deg: f64,
    /// 先の傾き(度。入口部の向きから、上が正)
    tilt_deg: f64,
    /// 当たる点から上へ、壁に沿う長さ(mm)
    along_wall_mm: f64,
    /// 壁から離れる所の曲がりと、先の手前の曲がりの半径(mm)
    secondary_radius_mm: f64,
    primary_radius_mm: f64,
    /// 先のまっすぐな部分の長さ(mm)
    tip_mm: f64,
}

impl CatheterKind {
    /// かけられる冠動脈か
    pub fn fits(self, vessel: Vessel) -> bool {
        match self {
            CatheterKind::Jl => vessel == Vessel::Lca,
            CatheterKind::Jr => vessel == Vessel::Rca,
            CatheterKind::Il => true,
        }
    }

    pub fn default_vessel(self) -> Vessel {
        match self {
            CatheterKind::Jl | CatheterKind::Il => Vessel::Lca,
            CatheterKind::Jr => Vessel::Rca,
        }
    }
}

/// 腕の長さと大動脈の太さから、腕と壁の角度と、先の傾きを出す。
/// `reference_deg` は、腕の長さ `reference_arm_mm`・径 32 mm のときの角度
fn brace_angle(
    reference_deg: f64,
    reference_arm_mm: f64,
    arm_mm: f64,
    diameter_mm: f64,
) -> (f64, f64) {
    // 渡る幅は同じなので、腕が長いほど立つ: sin(角度) ∝ 径 ÷ 腕
    let ratio = sin(reference_deg.to_radians())
        * (reference_arm_mm / arm_mm.max(5.0))
        * (diameter_mm / REFERENCE_DIAMETER_MM);
    let limit = sin(BRACE_LIMIT_DEG.to_radians());
    if ratio <= limit {
        let angle = asin(ratio).to_degrees();
        (angle, TILT_PER_DEG * (TILT_COAXIAL_AT_DEG - angle))
    } else {
        // 腕が短すぎて突っ張れない: 曲がりが開かず、先が上を向く
        let tilt = TILT_PER_DEG * (TILT_COAXIAL_AT_DEG - BRACE_LIMIT_DEG)
            + TILT_SHORT_GAIN_DEG * (ratio - limit);
        (BRACE_LIMIT_DEG, tilt.min(TILT_LIMIT_DEG))
    }
}

fn brace(aorta: &Aorta, spec: &CatheterSpec, vessel: Vessel) -> Brace {
    let diameter = 2.0 * aorta.spec.ascending_radius_mm;
    match (spec.kind, vessel) {
        (CatheterKind::Il, Vessel::Rca) => Brace {
            // 右では JR に似た大きな曲がり 1 つで、対側の壁にもたれる。番号の影響は小さい
            angle_deg: 80.0,
            tilt_deg: -5.0,
            along_wall_mm: 25.0,
            secondary_radius_mm: 16.0,
            primary_radius_mm: 10.0,
            tip_mm: 8.0,
        },
        (CatheterKind::Il, Vessel::Lca) => {
            // 腕は IL 3.5 で約 26 mm。0.5 上がるごとに 2 mm 長い(メーカーの手引き)
            let arm = 26.0 + (spec.size - 3.5) * 4.0;
            let (angle_deg, tilt_deg) = brace_angle(78.0, 26.0, arm, diameter);
            Brace {
                angle_deg,
                tilt_deg,
                along_wall_mm: 30.0,
                secondary_radius_mm: 10.0,
                primary_radius_mm: 8.0,
                tip_mm: 10.0,
            }
        }
        _ => {
            // JL: 番号の長さ(cm)から、曲がりに使われる分を引いたものが、まっすぐな腕
            let arm = spec.size * 10.0 - 9.0;
            let reference = if spec.approach == Approach::RightArm {
                37.0
            } else {
                63.0
            };
            let (angle_deg, tilt_deg) = brace_angle(reference, 31.0, arm, diameter);
            Brace {
                angle_deg,
                tilt_deg,
                along_wall_mm: 14.0,
                secondary_radius_mm: 12.0,
                primary_radius_mm: 7.0,
                tip_mm: 10.0,
            }
        }
    }
}

/// 角を足す。前の角に近すぎるときは、前の角を捨てる(後から足す角のほうが、形を決める)
fn push_spaced(list: &mut Vec<Vertex>, point: Vec3, radius: f64) {
    while list.len() > 1 && distance(list[list.len() - 1].0, point) < VERTEX_GAP_MM {
        list.pop();
    }
    list.push((point, radius));
}

/// 上行大動脈に入るまでの道筋の角と、入ってきたときにもたれている側の向き
fn route(aorta: &Aorta, approach: Approach, radius: f64) -> (Vec<Vertex>, Vec3) {
    let line = &aorta.line;
    let fallback = [-1.0, 0.0, 0.0];
    let outer_at = |s: f64| line.outward(s).unwrap_or(fallback);
    let mut list: Vec<Vertex> = Vec::new();
    match approach {
        Approach::Femoral => {
            // 下行大動脈を上がる(内腔の中で、弓の外回りの側へ少し寄る)
            let lean = outer_at(aorta.arch_end - 8.0);
            let mut s = line.total();
            while s > aorta.arch_end + 20.0 {
                let point = aorta.lumen_point(s, lean, 0.4);
                push_spaced(&mut list, point, SHAFT_RADIUS_MM * 2.0);
                s -= 45.0;
            }
            // 弓は外回りの壁に沿う
            let mut s = aorta.arch_end;
            while s > aorta.arch_start {
                let point = aorta.wall_point(s, outer_at(s), radius + 0.3);
                push_spaced(&mut list, point, SHAFT_RADIUS_MM);
                s -= 12.0;
            }
            (list, outer_at(aorta.arch_start))
        }
        Approach::RightArm => {
            // 腕頭動脈を下りて、弓を越えずに上行大動脈へ入る
            let branch = &aorta.brachiocephalic;
            let mut s = branch.total();
            while s > 6.0 {
                push_spaced(&mut list, branch.at(s), SHAFT_RADIUS_MM);
                s -= 22.0;
            }
            push_spaced(&mut list, branch.at(0.0), SHAFT_RADIUS_MM);
            (list, outer_at(aorta.arch_start))
        }
        Approach::LeftArm => {
            let branch = &aorta.left_subclavian;
            let mut s = branch.total();
            while s > 6.0 {
                push_spaced(&mut list, branch.at(s), SHAFT_RADIUS_MM);
                s -= 22.0;
            }
            // 分かれ目から、弓の内回りを通って上行大動脈へ
            let mut s = line.nearest(branch.at(0.0)).0 - 14.0;
            while s > aorta.arch_start {
                let point = aorta.lumen_point(s, scale(outer_at(s), -1.0), 0.55);
                push_spaced(&mut list, point, SHAFT_RADIUS_MM);
                s -= 12.0;
            }
            (list, scale(outer_at(aorta.arch_start), -1.0))
        }
    }
}

/// 入口部の向きを、基部の軸の側へ `degrees` だけ傾けた向き(正は上)
fn tilted(outward: Vec3, axis: Vec3, degrees: f64) -> Vec3 {
    let angle = degrees.to_radians();
    unit_or(
        add_scaled(scale(outward, cos(angle)), axis, sin(angle)),
        outward,
    )
}

pub fn build(aorta: &Aorta, spec: &CatheterSpec) -> Result<CatheterPath, CathError> {
    let vessel = spec.vessel.unwrap_or(spec.kind.default_vessel());
    if !spec.kind.fits(vessel) {
        return Err(CathError::Case(
            "カテーテル: JL は左冠動脈、JR は右冠動脈にだけかけられます".to_string(),
        ));
    }
    let radius = (spec.french / 3.0 / 2.0).clamp(0.5, 1.6);
    let ostium = aorta.ostium(vessel);
    let (mut list, lean) = route(aorta, spec.approach, radius);
    let top = aorta.arch_start - 4.0;
    let tip_end = add_scaled(ostium.position, ostium.outward, spec.depth_mm);
    let (contact, contact_angle_deg, tip_direction);
    if spec.kind == CatheterKind::Jr {
        let away = scale(ostium.outward, -1.0);
        tip_direction = tilted(ostium.outward, aorta.axis, JR_TILT_DEG);
        // シャフトは内腔の中ほど(対側へ少し寄る)を下りる。そこから先までを、1 つの曲がりでつなぐ
        let shaft_offset = 0.15;
        let across = aorta.radius_at(ostium.along) * (1.0 + shaft_offset) + spec.depth_mm;
        let reach = across / dot(tip_direction, ostium.outward).max(0.3);
        let corner = add_scaled(tip_end, tip_direction, -reach);
        push_spaced(
            &mut list,
            aorta.lumen_point(top, lean, 0.35),
            SHAFT_RADIUS_MM,
        );
        let above = aorta.lumen_point(ostium.along + 45.0, away, shaft_offset + 0.05);
        push_spaced(&mut list, above, SHAFT_RADIUS_MM);
        list.push((corner, JR_RADIUS_MM));
        contact = None;
        contact_angle_deg = None;
    } else {
        let shape = brace(aorta, spec, vessel);
        let contra = scale(ostium.outward, -1.0);
        let on_wall = |s: f64| aorta.wall_point(s, contra, radius + 0.2);
        tip_direction = tilted(ostium.outward, aorta.axis, shape.tilt_deg);
        // 先の手前の曲がり(かぎの底)の角
        let heel = add_scaled(tip_end, tip_direction, -shape.tip_mm);
        // 対側の壁の上で、腕と壁の角度が決まりの値になる点を探す(下から上へ。上ほど腕が立つ)
        let angle_at = |s: f64| {
            let arm = unit_or(sub(heel, on_wall(s)), ostium.outward);
            let down = scale(aorta.line.tangent(s), -1.0);
            acos(dot(arm, down).clamp(-1.0, 1.0)).to_degrees()
        };
        let mut contact_at = (ostium.along - 6.0).max(3.0);
        while contact_at < top - 12.0 && angle_at(contact_at) > shape.angle_deg {
            contact_at += 0.5;
        }
        let touch = on_wall(contact_at);
        let wall_top = contact_at + shape.along_wall_mm;
        // 上行大動脈の上の方: 入ってきた側から、対側の壁へ寄っていく
        let upper_at = (wall_top + 38.0).min(top);
        let toward = Aorta::blend_direction(lean, contra, 0.6);
        let upper = aorta.wall_point(upper_at, toward, radius + 0.6);
        push_spaced(&mut list, upper, SHAFT_RADIUS_MM);
        if wall_top + VERTEX_GAP_MM < upper_at {
            push_spaced(&mut list, on_wall(wall_top), SHAFT_RADIUS_MM);
        }
        push_spaced(&mut list, touch, shape.secondary_radius_mm);
        list.push((heel, shape.primary_radius_mm));
        contact = Some(touch);
        contact_angle_deg = Some(angle_at(contact_at));
    }
    list.push((tip_end, 0.0));
    Ok(CatheterPath {
        points: fillet_path(&list, 1.0).points,
        radius_mm: radius,
        vessel,
        contact,
        contact_angle_deg,
        tip_direction,
    })
}
