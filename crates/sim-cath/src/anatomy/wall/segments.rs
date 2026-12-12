//! 心臓の座標(高さ h・角度 ψ)から AHA 17 区域(Cerqueira 2002)の番号を決める。
//!
//! - 前室間溝(前下行枝の #6・#7 の角度)と後室間溝(後下行枝 #4PD の角度)を、右室との境(RV insertion)にする。
//!   その間の左室の自由壁の側(left の向きを通る側)と、中隔の側(右室の側)に分ける
//! - 高さ: h < 0.12 は心尖(17)、0.4 までは心尖部、0.7 までは中部、上は基部(目安。監修待ち)
//! - 基部・中部: 自由壁を 4 つ(前壁・前側壁・下側壁・下壁)、中隔を 2 つ(前中隔・下中隔)。
//!   心尖部: 自由壁を 3 つ(前壁・側壁・下壁)、中隔を 1 つ

use core::f64::consts::{PI, TAU};

/// 前室間溝・後室間溝の角度(ラジアン)
#[derive(Clone, Copy, Debug)]
pub struct Grooves {
    pub anterior: f64,
    pub inferior: f64,
}

impl Grooves {
    /// 溝が見つからないか取り違えていそうなときの目安(ψ = 0 が左室の自由壁。どちらが前かは心臓の向きによるので、区域の名前は目安)
    pub const FALLBACK: Grooves = Grooves {
        anterior: 2.0 * PI / 3.0,
        inferior: -2.0 * PI / 3.0,
    };

    /// 自由壁の側か(前の溝から left(ψ = 0)を通って下の溝まで)と、その側に沿った割合(0〜1)。
    /// 自由壁は前の溝 0 〜 下の溝 1、中隔は下の溝 0 〜 前の溝 1
    fn place(&self, psi: f64) -> (bool, f64) {
        // 前の溝から 0 へ向かう向き(+1 か −1)
        let toward_left = if wrap(0.0 - self.anterior) >= 0.0 {
            1.0
        } else {
            -1.0
        };
        let free_span = self.free_span();
        let along = (wrap(psi - self.anterior) * toward_left).rem_euclid(TAU);
        if along <= free_span {
            (true, along / free_span.max(1e-6))
        } else {
            let septal_span = (TAU - free_span).max(1e-6);
            (false, (along - free_span) / septal_span)
        }
    }

    /// 自由壁の側の角度の幅(ラジアン)。溝の取り違えを見分けるのに使う
    pub fn free_span(&self) -> f64 {
        let toward_left = if wrap(0.0 - self.anterior) >= 0.0 {
            1.0
        } else {
            -1.0
        };
        (wrap(self.inferior - self.anterior) * toward_left).rem_euclid(TAU)
    }

    /// AHA 17 区域の番号(1〜17)
    pub fn segment(&self, h: f64, psi: f64) -> u32 {
        if h < 0.12 {
            return 17;
        }
        let (free, u) = self.place(psi);
        let part = |count: f64| ((u * count) as u32).min(count as u32 - 1);
        if h < 0.4 {
            // 心尖部: 13 前壁・14 中隔・15 下壁・16 側壁
            return if free {
                [13, 16, 15][part(3.0) as usize]
            } else {
                14
            };
        }
        let ring = if h < 0.7 { 6 } else { 0 };
        let local = if free {
            // 前壁・前側壁・下側壁・下壁
            [1, 6, 5, 4][part(4.0) as usize]
        } else {
            // 中隔の側は下の溝(0)から前の溝(1)へ: 下中隔・前中隔
            [3, 2][part(2.0) as usize]
        };
        local + ring
    }
}

/// −π〜π に収める
pub fn wrap(angle: f64) -> f64 {
    let a = (angle + PI).rem_euclid(TAU) - PI;
    if a <= -PI { a + TAU } else { a }
}
