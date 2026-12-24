//! 拍動の変位の式。心臓の影(メッシュ)と冠動脈の点の両方に同じ式を当てる(冠動脈は心臓の表面に乗っている)。
//!
//! 心臓の座標: 心尖から房室弁輪の中心への軸に沿った高さ h(0: 心尖・1: 房室弁輪・1 より上は心房)、
//! 軸からの距離 r、左右(+1: 左室の自由壁・−1: 右室の自由壁)。
//!
//! 部屋ごとの違い(値は目安。docs/models/cath.md「拍動」。監修の前):
//! - 房室弁輪の下降: 心尖はほぼ動かず、弁輪が心尖の側へ。右室の自由壁の側で大きく(TAPSE)、左室の側で小さい(MAPSE)
//! - 径方向: 右室の自由壁は中隔へ寄る(ふいごの動き)、左室の外側の縮みは小さい
//! - ねじれ: 左室で強い。心尖と心基部が逆向きに回り、心尖はわずかに前へ動く
//! - 呼吸: 心臓全体を、房室弁輪の中心のまわりに回して動かす(横隔膜の下がりに比例)。
//!   安静の呼吸 1 回(横隔膜 15 mm)で、頭尾 3.6 mm・前へ 1.3 mm、左右の軸のまわりに 1.5°・前後の軸のまわりに 1.2°(心尖が尾側・右へ)。
//!   心尖は 約 6 mm 下がる(Shechter 2004 の冠動脈 4.9 mm・Ruff 2026 の上行大動脈 3.6 mm・左室 5.7 mm)
//! - 心房: 長さは弁輪の動きで変わる(天井は動かず、床 = 弁輪が下がると伸び、心房の収縮で弁輪が戻ると縮む)。
//!   径方向は、R 波で最小・収縮末期で最大・心房の収縮の前でその間(`Phases::atrial_size`)。
//!   心房の収縮での壁の動きは 1 枚あたり約 2 mm(左房の横径 41 mm・前後径 32 mm の 約 14 %: Maceira 2010・NORRE 2018)

use libm::{atan2, cos, sin, sqrt};

use super::cycle::Phases;
use super::rhythm::{Cycle, Rhythm};
use super::wall::{COLS, WallMap};
use crate::carm::Vec3;

/// 房室弁輪の下降の大きさ(mm): 右室の自由壁・中隔・左室の自由壁
const DESCENT_RV_MM: f64 = 24.0;
const DESCENT_SEPTUM_MM: f64 = 12.0;
const DESCENT_LV_MM: f64 = 14.0;
/// 長軸の傾きによる心尖の前方への移動量(mm)。正常心の動きを参考にした近似
const APEX_SWING_MM: f64 = 2.1;
/// 径方向の縮み(割合): 右室の自由壁・左室の外側
const RADIAL_RV: f64 = 0.16;
const RADIAL_LV: f64 = 0.105;
/// 左室のねじれ(ラジアン): 心尖と心基部(逆向き)
// 軸は心尖から基部へ向く。心尖から見た反時計回りは右手系で負。
const TWIST_APEX: f64 = -0.175;
const TWIST_BASE: f64 = 0.085;
/// 心房の径方向の広がり(最小からの割合)。最大のとき。心房の影は左右の心房を合わせた形で軸のまわりにあり、
/// 軸からの距離 約 37〜45 mm で、壁 1 枚あたり 4〜4.5 mm 動く。心房の収縮(pre-A → 最小)では その 0.45 倍の 約 2 mm。
/// 文献: 左房の横径 41 mm・前後径 32 mm(最大。Maceira 2010)、容積の立方根で最大は最小の 1.33 倍
/// → 壁 1 枚あたり 最大まで 約 5 mm・心房の収縮で 2〜2.5 mm。その少し下にした
const ATRIAL_RESERVOIR: f64 = 0.10;
/// 呼吸: 横隔膜 1 mm の下がりあたりの、心臓の動き(頭尾・前へ mm、左右の軸・前後の軸のまわりのラジアン)
const BREATH_CAUDAL_PER_MM: f64 = 3.6 / 15.0;
const BREATH_ANTERIOR_PER_MM: f64 = 1.3 / 15.0;
const BREATH_TILT_LR_PER_MM: f64 = 1.5 / 15.0 * core::f64::consts::PI / 180.0;
const BREATH_TILT_AP_PER_MM: f64 = 1.2 / 15.0 * core::f64::consts::PI / 180.0;
/// 房室弁輪から上で、心室の式から心房の式へなめらかに移る幅(h)。弁輪の上の房室間溝の血管は心室の式で動く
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

/// 心臓の座標の向き(心尖から弁輪への軸・左室の自由壁の向き・その 2 つに直交する向き)
#[derive(Clone, Copy, Debug)]
pub struct HeartAxes {
    apex: Vec3,
    axis: Vec3,
    left: Vec3,
    /// 軸と left に直交する向き
    third: Vec3,
    length: f64,
}

/// 心臓の座標での点の位置
#[derive(Clone, Copy, Debug)]
pub struct HeartLocal {
    /// 軸に沿った心尖からの距離(mm)
    pub along: f64,
    /// 高さ(0: 心尖・1: 房室弁輪)
    pub h: f64,
    /// left の向きの成分と、third の向きの成分(mm)
    pub x: f64,
    pub y: f64,
    /// 軸からの距離(mm)
    pub r: f64,
    /// 軸のまわりの角度(ラジアン。0: left・π/2: third)
    pub psi: f64,
}

impl HeartAxes {
    pub fn new(frame: &HeartFrame) -> HeartAxes {
        let along = sub(frame.base, frame.apex);
        let length = sqrt(dot(along, along)).max(1e-6);
        let axis = [along[0] / length, along[1] / length, along[2] / length];
        // left を軸に直交させる
        let raw = add_scaled(frame.left, axis, -dot(frame.left, axis));
        let norm = sqrt(dot(raw, raw)).max(1e-9);
        let left = [raw[0] / norm, raw[1] / norm, raw[2] / norm];
        HeartAxes {
            apex: frame.apex,
            axis,
            left,
            third: cross(axis, left),
            length,
        }
    }

    /// 心尖から弁輪までの長さ(mm)
    pub fn length(&self) -> f64 {
        self.length
    }

    pub fn locate(&self, point: Vec3) -> HeartLocal {
        let rel = sub(point, self.apex);
        let along = dot(rel, self.axis);
        let x = dot(rel, self.left);
        let y = dot(rel, self.third);
        HeartLocal {
            along,
            h: along / self.length,
            x,
            y,
            r: sqrt(x * x + y * y),
            psi: atan2(y, x),
        }
    }
}

/// 拍動と呼吸の変位を計算する
#[derive(Clone, Debug)]
pub struct HeartMotion {
    frame: HeartFrame,
    cycle: Cycle,
    axes: HeartAxes,
    /// 左室の壁運動(無ければどこも正常)
    wall: Option<WallMap>,
    /// 心尖の平均収縮倍率。軸上では方位を一意に決められないため、全周の平均を使う
    apex_factor: f64,
}

impl HeartMotion {
    /// 拍動だけ(呼吸と RR のゆらぎなし)
    pub fn new(frame: HeartFrame, heart_rate_bpm: u32) -> Self {
        HeartMotion::with_cycle(frame, Cycle::new(heart_rate_bpm))
    }

    pub fn with_rhythm(frame: HeartFrame, rhythm: &Rhythm) -> Self {
        HeartMotion::with_cycle(frame, Cycle::with_rhythm(rhythm))
    }

    fn with_cycle(frame: HeartFrame, cycle: Cycle) -> Self {
        HeartMotion {
            frame,
            cycle,
            axes: HeartAxes::new(&frame),
            wall: None,
            apex_factor: 1.0,
        }
    }

    /// 左室の壁運動の倍率の地図を当てる
    pub fn set_wall(&mut self, wall: WallMap) {
        self.apex_factor = (wall.factors()[..COLS].iter().sum::<f64>() / COLS as f64).max(0.0);
        self.wall = Some(wall);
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
        let HeartLocal {
            along,
            h,
            x,
            y,
            r,
            psi,
        } = self.axes.locate(point);
        // 軸の近くでは方位による差を弱める。軸上で左右や前後が急に入れ替わらないようにする。
        let direction_radius = r.max(12.0);
        let side = x / direction_radius;
        let inferior = y / direction_radius;
        // 左右の境界で速度を滑らかにつなぐ。
        let lv = smoothstep(-0.85, 0.18, side);
        let basal = smoothstep(0.60, 1.05, h);

        // 房室弁輪の下降の大きさは、周りの位置で変わる
        let descent = if side >= 0.0 {
            DESCENT_SEPTUM_MM + (DESCENT_LV_MM - DESCENT_SEPTUM_MM) * side
        } else {
            DESCENT_SEPTUM_MM + (DESCENT_RV_MM - DESCENT_SEPTUM_MM) * -side
        };
        // 前壁より下壁が大きく下がる。大動脈基部に近い内側では弁輪外周より移動が小さい。
        let inner = 1.0 - smoothstep(29.0, 42.0, r);
        // 右房室間溝の前側の動きは右冠動脈の入口や鋭縁側より大きい。
        let anterior_rv = (1.0 - lv) * (-inferior).max(0.0);
        let descent = descent + basal * (lv * (1.6 * inferior - 3.1 * inner) + 9.5 * anterior_rv);
        // 心室: 長軸方向には心尖は動かず、弁輪へ向けて下がる。心房: 床(弁輪)が下がり、天井は動かない
        let roof = self.frame.roof.max(1.0 + 1e-6);
        let follow = if h <= 1.0 {
            h.max(0.0)
        } else {
            ((roof - h) / (roof - 1.0)).clamp(0.0, 1.0)
        };
        // 左室の壁運動: その場の倍率と、心尖からの倍率の積み上げ(倍率がどこも 1 なら follow のまま)
        let (wall, shortening) = match &self.wall {
            Some(map) => {
                let total = if h <= 1.0 {
                    map.cumulative(h, psi)
                } else {
                    map.cumulative(1.0, psi) * follow
                };
                (map.factor(h, psi), total)
            }
            None => (1.0, follow),
        };
        // 右室の心尖寄りから弁輪へ、短縮が最大になる時刻をずらす。
        let height = h.clamp(0.0, 1.0);
        let rv = phases.rv_free_wall
            + smoothstep(0.18, 0.92, height) * (phases.rv_annulus - phases.rv_free_wall);
        let longitudinal = rv + lv * (phases.lv_longitudinal - rv);
        let new_along = along - descent * longitudinal * shortening;

        // 径方向: 心室の式と心房の式を、弁輪の上下でなめらかにつなぐ
        let profile = 0.6 + 0.4 * sin(core::f64::consts::PI * height);
        // 心尖側の絞りを少し先行させる。拡張末期と収縮末期の形はそろえる。
        let radial = phases.rv_free_wall + lv * (phases.lv_radial - phases.rv_free_wall);
        let radial_phase = radial + (0.38 - 0.6 * height) * radial * (1.0 - radial);
        let squeeze = radial_phase * profile * wall;
        let ventricular = 1.0 - RADIAL_LV * squeeze;
        let atrial = 1.0 + ATRIAL_RESERVOIR * phases.atrial_size;
        let atrial_weight = smoothstep(1.0, 1.0 + 2.0 * BLEND, h);
        let scale = ventricular + (atrial - ventricular) * atrial_weight;
        // 右室自由壁は中隔へ向かってたたまれる。前後径にはこの追加分を掛けない。
        let bellows = (RADIAL_RV - RADIAL_LV) * (-side).max(0.0) * squeeze * (1.0 - atrial_weight);

        // ねじれ: 左室の側で強く、右室の自由壁では小さい。心房へ向けて消える
        let lv_weight = 0.24 + 0.76 * lv;
        // 心尖の点自身は回転の半径がほぼ 0。心尖寄りの断面まで回転を保ち、中部から反転させる。
        let basal_share = smoothstep(0.20, 0.91, h);
        let apical = TWIST_APEX * phases.apical_rotation;
        let basal = TWIST_BASE * phases.basal_rotation;
        let twist = (apical + (basal - apical) * basal_share) * (1.0 - smoothstep(1.0, roof, h));
        // 奇異性の壁は逆にねじらず、その場の回転を抑える。
        let angle = lv_weight * twist * wall.max(0.0);
        let (c, s) = (cos(angle), sin(angle));
        let nx = (x * c - y * s) * (scale - bellows);
        let ny = (x * s + y * c) * scale;

        let axes = &self.axes;
        let on_axis = add_scaled(axes.apex, axes.axis, new_along);
        // 弁輪を基準に長軸がわずかに傾く。軸上の点も動くので、左右の壁の局所収縮とは分ける。
        // 左室自由壁を +X、心尖から弁輪を +Z としたとき、前方は −Y。
        let swing = APEX_SWING_MM
            * self.apex_factor
            * (1.0 - smoothstep(0.0, 1.0, h))
            * (0.65 * phases.lv_longitudinal + 0.35 * phases.apical_rotation);
        let beating = add_scaled(add_scaled(on_axis, axes.left, nx), axes.third, ny - swing);
        self.breathe(beating, phases.breath_mm)
    }

    /// 呼吸: 房室弁輪の中心のまわりに回して(心尖が尾側・右へ)、尾側と前へ動かす
    fn breathe(&self, p: Vec3, breath_mm: f64) -> Vec3 {
        if breath_mm == 0.0 {
            return p;
        }
        let pivot = self.frame.base;
        let r = sub(p, pivot);
        // 左右の軸(x)のまわり: 前(−y)の点が尾側(−z)へ
        let (c, s) = (
            cos(BREATH_TILT_LR_PER_MM * breath_mm),
            sin(BREATH_TILT_LR_PER_MM * breath_mm),
        );
        let r = [r[0], r[1] * c - r[2] * s, r[1] * s + r[2] * c];
        // 前後の軸(y)のまわり: 左(+x)の点が右(−x)・尾側へ
        let (c, s) = (
            cos(BREATH_TILT_AP_PER_MM * breath_mm),
            sin(BREATH_TILT_AP_PER_MM * breath_mm),
        );
        let r = [r[0] * c + r[2] * s, r[1], -r[0] * s + r[2] * c];
        [
            pivot[0] + r[0],
            pivot[1] + r[1] - BREATH_ANTERIOR_PER_MM * breath_mm,
            pivot[2] + r[2] - BREATH_CAUDAL_PER_MM * breath_mm,
        ]
    }
}
