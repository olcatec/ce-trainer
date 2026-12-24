//! 心臓の大きさと傾き(症例ごと)。冠動脈の木・心臓の影・大動脈の基部を、まとめて 1 つの相似変換で動かす。
//!
//! - 大きさ(`size_pct`): 100 が標準の大きさ(論文の平均の 0.85 倍。`STANDARD_SCALE` の理由を見る)。心臓の下面(右冠動脈の区域 3 の中ほど。横隔膜に載る所)を基点に拡大・縮小する。
//!   心臓は横隔膜に載ったままで、大動脈の基部が上下に動く。
//! - 傾き: 心臓の基部(大動脈の弁輪)を基点に回す。基部は大血管に吊られてあまり動かず、心尖が振れる。
//!   - `frontal_ddeg`: 正面での傾き。+ で心臓が横に寝る(心尖が上がる)。− で立つ(やせ型の「滴状心」の向き)
//!   - `axial_ddeg`: 体の軸のまわり。+ で心尖が左外側(背中側)へ回る
//!   - `roll_ddeg`: 心臓の長軸のまわり。+ で心尖の側から見て時計回り(心電図の「時計回り転位」と同じ向き。
//!     前の壁の前下行枝が左へ寄る)
//!
//! 大動脈は基部(弁輪・基部の軸)を動かし、上行大動脈の弓までの点はなめらかにつなぐ(弓から先は胸郭に固定)。
//! 基部の太さと入口部の高さは変えない。形は表示用(浮動小数)で、採点とハッシュには使わない。

use libm::{cos, sin};
use serde::{Deserialize, Serialize};

use super::tables::main_rows;
use crate::aorta::{Aorta, AortaSpec};
use crate::error::CathError;
use crate::geom::{Vec3, add, scale, sub, unit_or};
use crate::segment::Vessel;

/// 標準(`size_pct` 100)の心臓の、論文の平均(Dodge 1988 の冠動脈の位置)に対する大きさ。
///
/// 論文の平均のままでは、この胸郭(BodyParts3D)で心胸郭比が 0.59 になり、健常の成人(PA 立位で 0.46〜0.48)・
/// 心拡大の基準(0.50)より大きく見えた(2026-12-12 オーナー指摘)。0.85 倍で、心臓の影の横幅 130 mm
/// (健常の男性の実寸の横径およそ 13 cm)・前下行枝の長さ 147 mm(CT で 149 ± 25 mm)・心胸郭比 0.53 になる。
/// 残る差は胸郭の内側の幅(244 mm)が成人の目安(270〜280 mm)より狭いことによるので、胸郭を横に 1.1 倍にして
/// 心胸郭比 0.48 にした(tools/cath-anatomy/config.json の registration.scaleX)。出典は docs/research/cath-heart-size.md
pub const STANDARD_SCALE: f64 = 0.85;

/// 3×3 の行列(行ごと)
pub type Mat3 = [[f64; 3]; 3];

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct HeartPose {
    /// 心臓の大きさ(100 が標準。論文の平均は約 118)
    pub size_pct: u32,
    /// 正面での傾き(0.1 度。+ で横に寝る)
    pub frontal_ddeg: i32,
    /// 体の軸のまわりの回転(0.1 度。+ で心尖が左外側へ)
    pub axial_ddeg: i32,
    /// 長軸のまわりの回転(0.1 度。+ で心尖から見て時計回り)
    pub roll_ddeg: i32,
}

impl Default for HeartPose {
    fn default() -> Self {
        HeartPose {
            size_pct: 100,
            frontal_ddeg: 0,
            axial_ddeg: 0,
            roll_ddeg: 0,
        }
    }
}

impl HeartPose {
    /// 論文の平均に対する大きさ
    pub fn scale(&self) -> f64 {
        f64::from(self.size_pct) / 100.0 * STANDARD_SCALE
    }

    /// 向きの回転(長軸のまわり → 正面での傾き → 体の軸のまわり の順に当てる)
    pub fn rotation(&self) -> Mat3 {
        multiply(&self.tilt(), &self.roll())
    }

    /// 長軸のまわりの回転。心尖から基部への向き(心尖から見る向き)のまわりに右ねじで回すと、心尖から見て時計回り
    fn roll(&self) -> Mat3 {
        rotation_about(base_from_apex().1, f64::from(self.roll_ddeg) / 10.0)
    }

    /// 正面での傾きと体の軸のまわりの回転
    fn tilt(&self) -> Mat3 {
        let degrees = |d: i32| f64::from(d) / 10.0;
        // 前の向き(−Y)のまわりに右ねじで回すと、左下を向く心尖が上がる
        let frontal = rotation_about([0.0, -1.0, 0.0], degrees(self.frontal_ddeg));
        // 頭の向き(+Z)のまわりに右ねじで回すと、左前を向く心尖が左外側へ
        let axial = rotation_about([0.0, 0.0, 1.0], degrees(self.axial_ddeg));
        multiply(&axial, &frontal)
    }

    /// 論文の平均の形のまま(動かさない)か
    pub fn is_identity(&self) -> bool {
        self.scale() == 1.0 && self.frontal_ddeg == 0 && self.axial_ddeg == 0 && self.roll_ddeg == 0
    }
}

/// 論文の平均の心臓の、基部の点(左の入口部から)と、心尖から基部への向き(左の木の表だけから決める)
pub fn base_from_apex() -> (Vec3, Vec3) {
    let rows = main_rows();
    let at = |segment: &str, point: &str| {
        rows.iter()
            .find(|r| r.segment == segment && r.point == point)
            .and_then(|r| r.position)
    };
    let groove: Vec<Vec3> = [
        ("C1", "m"),
        ("C1", "d"),
        ("C2", "p"),
        ("C2", "m"),
        ("C2", "d"),
    ]
    .iter()
    .filter_map(|&(s, p)| at(s, p))
    .collect();
    let count = groove.len().max(1) as f64;
    let base = scale(
        groove.iter().fold([0.0; 3], |sum, &p| add(sum, p)),
        1.0 / count,
    );
    let apex = at("L4", "p").unwrap_or([40.0, -40.0, -40.0]);
    (base, unit_or(sub(base, apex), [0.0, 0.0, 1.0]))
}

/// 単位ベクトル axis のまわりに degrees 度(右ねじ)回す行列
pub fn rotation_about(axis: Vec3, degrees: f64) -> Mat3 {
    let [x, y, z] = unit_or(axis, [0.0, 0.0, 1.0]);
    let angle = degrees.to_radians();
    let (c, s) = (cos(angle), sin(angle));
    let t = 1.0 - c;
    [
        [t * x * x + c, t * x * y - s * z, t * x * z + s * y],
        [t * x * y + s * z, t * y * y + c, t * y * z - s * x],
        [t * x * z - s * y, t * y * z + s * x, t * z * z + c],
    ]
}

pub fn multiply(a: &Mat3, b: &Mat3) -> Mat3 {
    let mut out = [[0.0; 3]; 3];
    for (i, row) in out.iter_mut().enumerate() {
        for (j, cell) in row.iter_mut().enumerate() {
            *cell = (0..3).map(|k| a[i][k] * b[k][j]).sum();
        }
    }
    out
}

pub fn apply(m: &Mat3, v: Vec3) -> Vec3 {
    [0, 1, 2].map(|i| m[i][0] * v[0] + m[i][1] * v[1] + m[i][2] * v[2])
}

/// 心臓の姿勢の相似変換(点を動かす)
pub struct PoseTransform {
    roll: Mat3,
    tilt: Mat3,
    scale: f64,
    /// 大きさの基点(心臓の下面)・長軸のまわりの回転の基点(長軸の上の基部の点)・傾きの基点(弁輪)
    scale_pivot: Vec3,
    roll_pivot: Vec3,
    tilt_pivot: Vec3,
}

impl PoseTransform {
    /// 姿勢を当てる前の大動脈から作る
    pub fn new(pose: &HeartPose, base: &Aorta) -> Self {
        let rows = main_rows();
        let crux = rows
            .iter()
            .find(|r| r.segment == "R3" && r.point == "m")
            .and_then(|r| r.position)
            .unwrap_or([25.0, 25.0, -70.0]);
        let scale_pivot = add(base.ostium(Vessel::Rca).position, crux);
        let sized = |p: Vec3| add(scale_pivot, scale(sub(p, scale_pivot), pose.scale()));
        PoseTransform {
            roll: pose.roll(),
            tilt: pose.tilt(),
            scale: pose.scale(),
            scale_pivot,
            roll_pivot: sized(add(base.ostium(Vessel::Lca).position, base_from_apex().0)),
            tilt_pivot: sized(base.spec.annulus),
        }
    }

    pub fn point(&self, p: Vec3) -> Vec3 {
        let sized = add(
            self.scale_pivot,
            scale(sub(p, self.scale_pivot), self.scale),
        );
        let rolled = add(
            self.roll_pivot,
            apply(&self.roll, sub(sized, self.roll_pivot)),
        );
        add(
            self.tilt_pivot,
            apply(&self.tilt, sub(rolled, self.tilt_pivot)),
        )
    }

    pub fn direction(&self, v: Vec3) -> Vec3 {
        apply(&self.tilt, apply(&self.roll, v))
    }
}

/// 姿勢を当てた大動脈の指定。基部を動かし、上行大動脈の弓の手前までの点を、動きを弱めながらつなぐ
pub fn pose_aorta(base: &AortaSpec, pose: &HeartPose) -> Result<AortaSpec, CathError> {
    if pose.is_identity() {
        return Ok(base.clone());
    }
    let aorta = Aorta::new(base.clone())?;
    let transform = PoseTransform::new(pose, &aorta);
    let mut spec = base.clone();
    spec.annulus = transform.point(base.annulus);
    spec.axis = transform.direction(base.axis);
    spec.anterior = transform.direction(base.anterior);
    let reach = base.arch_start + 1;
    for (i, p) in spec.centerline.iter_mut().enumerate().take(base.arch_start) {
        let weight = 1.0 - (i + 1) as f64 / reach as f64;
        let moved = transform.point(*p);
        *p = add(*p, scale(sub(moved, *p), weight));
    }
    Ok(spec)
}
