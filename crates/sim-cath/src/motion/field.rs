//! 拍動の変位の式。心臓の影(メッシュ)と冠動脈の点の両方に同じ式を当てる(冠動脈は心臓の表面に乗っている)。
//!
//! 心臓の座標: 心尖から房室弁輪の中心への軸に沿った高さ h(0: 心尖・1: 房室弁輪・1 より上は心房)、
//! 軸からの距離 r、左右(+1: 左室の自由壁・−1: 右室の自由壁)。
//!
//! 部屋ごとの違い(値は目安。docs/models/cath.md「拍動」。監修の前):
//! - 房室弁輪の下降: 心尖はほぼ動かず、弁輪が心尖の側へ。右室の自由壁の側で大きく(TAPSE)、左室の側で小さい(MAPSE)
//! - 径方向: 右室の自由壁は中隔へ寄る(ふいごの動き)、左室の外側の縮みは小さい
//! - ねじれ: 左室だけ。心尖と心基部が逆向きに回る
//! - 心房: 心室の収縮の間は弁輪に引かれて伸び(充満)、心室の収縮の直前に短く縮む

use libm::{cos, sin, sqrt};

use super::cycle::{Cycle, Phases};
use crate::carm::Vec3;

/// 房室弁輪の下降の大きさ(mm): 右室の自由壁・中隔・左室の自由壁
const DESCENT_RV_MM: f64 = 22.0;
const DESCENT_SEPTUM_MM: f64 = 12.0;
const DESCENT_LV_MM: f64 = 14.0;
/// 径方向の縮み(割合): 右室の自由壁・左室の外側
const RADIAL_RV: f64 = 0.13;
const RADIAL_LV: f64 = 0.07;
/// 左室のねじれ(ラジアン): 心尖と心基部(逆向き)
const TWIST_APEX: f64 = 0.17;
const TWIST_BASE: f64 = 0.07;
/// 心房: 心室の収縮の間の広がりと、心房の収縮での縮み(割合)
const ATRIAL_FILLING: f64 = 0.04;
const ATRIAL_CONTRACTION: f64 = 0.11;
/// 房室弁輪の上下で、心室の式と心房の式をなめらかにつなぐ幅(h)
const BLEND: f64 = 0.1;

/// 心臓の向きと大きさ
#[derive(Clone, Copy, Debug)]
pub struct HeartFrame {
    pub apex: Vec3,
    /// 房室弁輪の中心
    pub base: Vec3,
    /// 中隔から左室の自由壁へ向かう向き(軸に直交させて使う)
    pub left: Vec3,
    /// 心房の天井の高さ(h。この高さの点は動かない)
    pub roof: f64,
}

fn sub(a: Vec3, b: Vec3) -> Vec3 {
    [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
}

fn add_scaled(a: Vec3, b: Vec3, k: f64) -> Vec3 {
    [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k]
}

fn dot(a: Vec3, b: Vec3) -> f64 {
    a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
}

fn cross(a: Vec3, b: Vec3) -> Vec3 {
    [
        a[1] * b[2] - a[2] * b[1],
        a[2] * b[0] - a[0] * b[2],
        a[0] * b[1] - a[1] * b[0],
    ]
}

fn smoothstep(edge0: f64, edge1: f64, x: f64) -> f64 {
    let t = ((x - edge0) / (edge1 - edge0)).clamp(0.0, 1.0);
    t * t * (3.0 - 2.0 * t)
}

/// 拍動の変位を計算する
#[derive(Clone, Copy, Debug)]
pub struct HeartMotion {
    frame: HeartFrame,
    cycle: Cycle,
    axis: Vec3,
    left: Vec3,
    /// 軸と left に直交する向き
    third: Vec3,
    length: f64,
}

impl HeartMotion {
    pub fn new(frame: HeartFrame, heart_rate_bpm: u32) -> Self {
        let along = sub(frame.base, frame.apex);
        let length = sqrt(dot(along, along)).max(1e-6);
        let axis = [along[0] / length, along[1] / length, along[2] / length];
        // left を軸に直交させる
        let raw = add_scaled(frame.left, axis, -dot(frame.left, axis));
        let norm = sqrt(dot(raw, raw)).max(1e-9);
        let left = [raw[0] / norm, raw[1] / norm, raw[2] / norm];
        HeartMotion {
            frame,
            cycle: Cycle::new(heart_rate_bpm),
            axis,
            left,
            third: cross(axis, left),
            length,
        }
    }

    pub fn cycle(&self) -> &Cycle {
        &self.cycle
    }

    pub fn phases(&self, t_ms: f64) -> Phases {
        self.cycle.phases(t_ms)
    }

    /// 拡張末期の位置 `point` が、時刻 `t_ms` にある位置
    pub fn displace(&self, point: Vec3, t_ms: f64) -> Vec3 {
        self.displace_with(point, self.cycle.phases(t_ms))
    }

    /// 時相を先に計算して使い回す(1 コマで多くの点を動かすとき)
    pub fn displace_with(&self, point: Vec3, phases: Phases) -> Vec3 {
        let rel = sub(point, self.frame.apex);
        let along = dot(rel, self.axis);
        let h = along / self.length;
        let x = dot(rel, self.left);
        let y = dot(rel, self.third);
        let r = sqrt(x * x + y * y);
        // 左右(+1: 左室の自由壁・−1: 右室の自由壁)。軸の上では 0
        let side = if r > 1e-9 { x / r } else { 0.0 };
        let v = phases.ventricle;

        // 房室弁輪の下降の大きさは、周りの位置で変わる
        let descent = if side >= 0.0 {
            DESCENT_SEPTUM_MM + (DESCENT_LV_MM - DESCENT_SEPTUM_MM) * side
        } else {
            DESCENT_SEPTUM_MM + (DESCENT_RV_MM - DESCENT_SEPTUM_MM) * -side
        };
        // 心室: 心尖は動かず、弁輪へ向けて比例して下がる。心房: 床(弁輪)が下がり、天井は動かない
        let roof = self.frame.roof.max(1.0 + 1e-6);
        let follow = if h <= 1.0 {
            h.max(0.0)
        } else {
            ((roof - h) / (roof - 1.0)).clamp(0.0, 1.0)
        };
        let new_along = along - descent * v * follow;

        // 径方向: 心室の式と心房の式を、弁輪の上下でなめらかにつなぐ
        let profile = 0.6 + 0.4 * sin(core::f64::consts::PI * h.clamp(0.0, 1.0));
        let radial_strength = if side >= 0.0 {
            RADIAL_LV
        } else {
            RADIAL_LV + (RADIAL_RV - RADIAL_LV) * -side
        };
        let ventricular = 1.0 - radial_strength * v * profile;
        let atrial = 1.0 + ATRIAL_FILLING * v - ATRIAL_CONTRACTION * phases.atrium;
        let atrial_weight = smoothstep(1.0 - BLEND, 1.0 + BLEND, h);
        let scale = ventricular + (atrial - ventricular) * atrial_weight;

        // ねじれ: 左室の側で強く、右室の自由壁ではほぼ無い。心房へ向けて消える
        let lv_weight = 0.3 + 0.7 * smoothstep(-0.6, 0.6, side);
        let twist_profile = if h <= 1.0 {
            TWIST_APEX * (1.0 - h.max(0.0)) - TWIST_BASE * h.max(0.0)
        } else {
            -TWIST_BASE * follow
        };
        let angle = v * lv_weight * twist_profile;
        let (c, s) = (cos(angle), sin(angle));
        let nx = (x * c - y * s) * scale;
        let ny = (x * s + y * c) * scale;

        let on_axis = add_scaled(self.frame.apex, self.axis, new_along);
        add_scaled(add_scaled(on_axis, self.left, nx), self.third, ny)
    }
}
