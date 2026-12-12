//! 冠静脈(静脈相に造影剤が戻ってくる道)。冠動脈の木と、木に合わせた房室間溝から作る。
//!
//! - 大心静脈の系: 前室間静脈(前下行枝の遠位から、横を基部へ)→ 大心静脈(回旋枝の心房の側)
//!   → 冠静脈洞(房室間溝の後ろを、心臓の十字(crux)まで)→ 右心房への出口
//! - 中心静脈: 後下行枝の横を、心尖の側から十字へ
//! - 右心房: 冠静脈洞の口から右心房へ抜ける、太くて薄い流れ
//!
//! 太さは成人の目安(冠静脈洞の口 8〜10 mm・大心静脈 4〜6 mm・前室間静脈と中心静脈 2〜4 mm)。
//! 静脈の中を進む時間(`delay_ms`)は道のりを一定の速さ(`VEIN_SPEED_MM_S`)で割ったもの。
//! 心筋を通る時間とひろがりは、描く側が注入の曲線から作る(静脈の入口の濃さの曲線)

use crate::anatomy::tree::CoronaryTree;
use crate::geom::{Curve, Vec3, add, add_scaled, cross, dot, scale, sub, unit_or};
use crate::segment::Vessel;

/// 静脈の中を造影剤が進む速さ(mm/秒。冠静脈洞の流れ 1〜2 mL/秒・断面 0.5〜0.8 cm² から 2〜4 cm/秒、細い静脈は速い)
pub const VEIN_SPEED_MM_S: f64 = 80.0;
/// 静脈の濃さ(静脈の入口の濃さに掛ける)。静脈相は「わずかに」染まる: 冠静脈洞(径 9 mm)で、前下行枝(径 3.5 mm)の
/// 3 分の 1 ほどの暗さになるように(見た目で合わせた値)
const MAIN_DENSITY: f64 = 0.13;
const MCV_DENSITY: f64 = 0.12;
/// 右心房では、大静脈からの血液で大きく薄まる
const RA_DENSITY: f64 = 0.02;
/// 点の間隔(mm)
const STEP_MM: f64 = 1.5;

#[derive(Clone, Copy, Debug)]
pub struct VeinPoint {
    pub position: Vec3,
    pub radius_mm: f64,
    /// 静脈の始まりから、造影剤が届くまでの時間(ms)
    pub delay_ms: f64,
    /// 届く造影剤の濃さ(静脈の入口の濃さに掛ける。0〜1)
    pub density: f64,
}

#[derive(Clone, Debug)]
pub struct Vein {
    /// AIV-GCV-CS・MCV・RA
    pub name: &'static str,
    /// どちらの冠動脈の造影で染まるか [左, 右]
    pub drains: [bool; 2],
    pub points: Vec<VeinPoint>,
}

/// 房室間溝のまわりの円柱の座標(軸・左・その直交)
struct Groove {
    base: Vec3,
    axis: Vec3,
    u: Vec3,
    v: Vec3,
}

impl Groove {
    /// 点の [角度, 軸の高さ, 軸からの距離]
    fn polar(&self, p: Vec3) -> [f64; 3] {
        let rel = sub(p, self.base);
        let x = dot(rel, self.u);
        let y = dot(rel, self.v);
        [
            libm::atan2(y, x),
            dot(rel, self.axis),
            libm::sqrt(x * x + y * y),
        ]
    }

    fn point(&self, [angle, height, radius]: [f64; 3]) -> Vec3 {
        let side = add_scaled(scale(self.u, libm::cos(angle)), self.v, libm::sin(angle));
        add(
            add_scaled(self.base, self.axis, height),
            scale(side, radius),
        )
    }

    /// 心臓の表面の外向き(軸から離れる向き)
    fn outward(&self, p: Vec3) -> Vec3 {
        let rel = sub(p, self.base);
        unit_or(add_scaled(rel, self.axis, -dot(rel, self.axis)), self.u)
    }
}

/// 動脈の点の列を、横へずらして静脈の通る点にする(`side` は静脈を置く側の目安の向き)
fn beside(groove: &Groove, points: &[(Vec3, f64)], gap: f64, side: Vec3) -> Vec<Vec3> {
    let n = points.len();
    (0..n)
        .step_by(4)
        .chain(core::iter::once(n.saturating_sub(1)))
        .map(|i| {
            let (p, r) = points[i];
            let tangent = unit_or(
                sub(points[(i + 1).min(n - 1)].0, points[i.saturating_sub(1)].0),
                groove.axis,
            );
            let mut across = unit_or(cross(groove.outward(p), tangent), side);
            if dot(across, side) < 0.0 {
                across = scale(across, -1.0);
            }
            add_scaled(p, across, r + gap)
        })
        .collect()
}

/// 通る点から静脈の点を作る。半径は道のりの割合 0〜1 で `radius` から読む。delay は start_ms から足していく
fn trace(
    control: &[Vec3],
    radius: impl Fn(f64) -> f64,
    density: f64,
    start_ms: f64,
) -> Vec<VeinPoint> {
    let curve = Curve::through(control, STEP_MM);
    let total = curve.total().max(1e-9);
    curve
        .points
        .iter()
        .zip(&curve.along)
        .map(|(&position, &s)| VeinPoint {
            position,
            radius_mm: radius(s / total),
            delay_ms: start_ms + s / VEIN_SPEED_MM_S * 1000.0,
            density,
        })
        .collect()
}

/// 動脈の枝の点(位置と半径)。`from`〜`to` は道のりの割合
fn artery(tree: &CoronaryTree, index: usize, from: f64, to: f64) -> Vec<(Vec3, f64)> {
    let points = &tree.branches[index].points;
    let n = points.len();
    let a = ((n as f64 - 1.0) * from) as usize;
    let b = ((n as f64 - 1.0) * to) as usize;
    points[a.min(n - 1)..=b.min(n - 1)]
        .iter()
        .map(|p| (p.position, p.normal_radius_mm))
        .collect()
}

pub fn coronary_veins(tree: &CoronaryTree) -> Vec<Vein> {
    let frame = tree.heart.frame;
    let axis = unit_or(sub(frame.base, frame.apex), [0.0, 0.0, 1.0]);
    let u = unit_or(
        add_scaled(frame.left, axis, -dot(frame.left, axis)),
        [1.0, 0.0, 0.0],
    );
    let groove = Groove {
        base: frame.base,
        axis,
        u,
        v: cross(axis, u),
    };
    let find = |name: &str| tree.branches.iter().position(|b| b.name == name);
    let (Some(lad), Some(lcx)) = (find("LAD"), find("LCx")) else {
        return vec![];
    };
    // 心臓の十字: 後下行枝の出る所(右優位は右冠動脈の RD、左優位は回旋枝の CD)
    let pda = find("RD").or_else(|| find("CD"));
    let crux = pda
        .and_then(|i| tree.branches[i].parent)
        .map(|(parent, at)| tree.branches[parent].points[at].position)
        .unwrap_or_else(|| {
            groove.point([
                groove.polar(frame.apex)[0] + core::f64::consts::PI,
                0.0,
                tree.heart.girth_mm,
            ])
        });
    let mut out = vec![];
    // 前室間静脈: 前下行枝の遠位(道のりの 80 %)から、分岐部の少し先(20 %)まで。左(自由壁)の側。
    // 大心静脈へは、左主幹部の上を通らずに房室間溝へ曲がる(回旋枝の 12 % の所から沿う)
    let mut aiv = artery(tree, lad, 0.2, 0.8);
    aiv.reverse();
    let mut control = beside(&groove, &aiv, 2.0, u);
    // 大心静脈: 回旋枝の心房の側
    let gcv = artery(tree, lcx, 0.12, 1.0);
    control.extend(beside(&groove, &gcv, 2.5, axis).into_iter().skip(1));
    // 冠静脈洞: 回旋枝の終わりから、房室間溝を十字まで
    let last = *control.last().unwrap_or(&frame.base);
    let [a0, h0, r0] = groove.polar(last);
    let [a1, h1, r1] = groove.polar(add_scaled(crux, axis, 5.0));
    let mut turn = a1 - a0;
    while turn > core::f64::consts::PI {
        turn -= 2.0 * core::f64::consts::PI;
    }
    while turn < -core::f64::consts::PI {
        turn += 2.0 * core::f64::consts::PI;
    }
    for k in 1..=6 {
        let t = k as f64 / 6.0;
        control.push(groove.point([a0 + turn * t, h0 + (h1 - h0) * t, r0 + (r1 - r0) * t]));
    }
    // 口は十字を少し越えた、右心房の側
    let ostium = groove.point([a1 + turn.signum() * 0.18, h1 + 4.0, r1 * 0.92]);
    control.push(ostium);
    let main = trace(
        &control,
        |f| {
            if f < 0.55 {
                1.2 + 1.6 * f / 0.55
            } else {
                2.8 + 1.8 * (f - 0.55) / 0.45
            }
        },
        MAIN_DENSITY,
        0.0,
    );
    out.push(Vein {
        name: "AIV-GCV-CS",
        drains: [true, false],
        points: main,
    });
    // 中心静脈: 後下行枝の 70 % の所から、十字の近くの冠静脈洞の口まで
    if let Some(pda) = pda {
        let mut mcv = artery(tree, pda, 0.0, 0.7);
        mcv.reverse();
        let mut control = beside(&groove, &mcv, 2.0, scale(u, -1.0));
        control.push(ostium);
        let right = tree.branches[pda].vessel == Vessel::Rca;
        let points = trace(&control, |f| 1.0 + 1.5 * f, MCV_DENSITY, 0.0);
        out.push(Vein {
            name: "MCV",
            drains: [!right, right],
            points,
        });
    }
    // 右心房: 口から、心房の側(軸の向き)と右(−左)へ、太く薄く広がる。造影する側ごとに、口に届く時間から
    let toward = unit_or(add(scale(axis, 0.8), scale(u, -1.0)), axis);
    let control = [
        ostium,
        add_scaled(ostium, toward, 15.0),
        add_scaled(ostium, toward, 35.0),
    ];
    for side in 0..2 {
        let reach = out
            .iter()
            .filter(|v| v.drains[side])
            .filter_map(|v| v.points.last().map(|p| p.delay_ms))
            .fold(f64::NAN, f64::max);
        if reach.is_nan() {
            continue;
        }
        let mut drains = [false; 2];
        drains[side] = true;
        let mut points = trace(&control, |f| 4.0 + 9.0 * f, RA_DENSITY, reach);
        // 先へ行くほど心房の血液と混ざって薄い(正面から見ても、円い塊にならないように)
        let n = points.len().max(2) as f64 - 1.0;
        for (k, p) in points.iter_mut().enumerate() {
            p.density *= 1.0 - 0.8 * k as f64 / n;
        }
        out.push(Vein {
            name: "RA",
            drains,
            points,
        });
    }
    out
}
