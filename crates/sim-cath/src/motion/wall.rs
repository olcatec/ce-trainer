//! 左室の壁運動の倍率の地図。心臓の座標の高さ h(0: 心尖〜1: 房室弁輪)× 軸のまわりの角度 ψ
//! (0: 左室の自由壁の向き `left`、+90°: 軸 × left の向き)の格子に、収縮の倍率(正常 1・無収縮 0・奇異性はマイナス)を持つ。
//!
//! 拍動の式(field.rs)は、径方向の縮みとねじれにその場の倍率を、長軸の縮みに心尖からの倍率の積み上げ
//! (∫₀ʰ 倍率 dh)を掛ける。倍率がどこも 1 なら、積み上げは h そのもので、もとの式と同じになる。
//! 地図は症例ごとに 1 回作る(anatomy/wall.rs)。状態を持たない。

use core::f64::consts::TAU;

/// 高さの段の数(h = 0, 0.025, …, 1)
pub const ROWS: usize = 41;
/// 角度の段の数(5° ごと)
pub const COLS: usize = 72;

#[derive(Clone, Debug, PartialEq)]
pub struct WallMap {
    /// [段 h][段 ψ] の倍率
    factor: Vec<f64>,
    /// [段 h][段 ψ] の、心尖からの倍率の積み上げ
    cumulative: Vec<f64>,
}

impl WallMap {
    /// 倍率の格子(ROWS × COLS。h の段ごとに ψ が並ぶ)から作る。数が合わなければ None
    pub fn from_factors(factor: Vec<f64>) -> Option<WallMap> {
        if factor.len() != ROWS * COLS || factor.iter().any(|v| !v.is_finite()) {
            return None;
        }
        let step = 1.0 / (ROWS - 1) as f64;
        let mut cumulative = vec![0.0; ROWS * COLS];
        for row in 1..ROWS {
            for col in 0..COLS {
                let below = (row - 1) * COLS + col;
                let here = row * COLS + col;
                cumulative[here] = cumulative[below] + 0.5 * (factor[below] + factor[here]) * step;
            }
        }
        Some(WallMap { factor, cumulative })
    }

    /// どこも正常(倍率 1)
    pub fn uniform() -> WallMap {
        WallMap::from_factors(vec![1.0; ROWS * COLS]).expect("格子の大きさ")
    }

    pub fn factors(&self) -> &[f64] {
        &self.factor
    }

    /// 高さ h・角度 psi(ラジアン)の倍率
    pub fn factor(&self, h: f64, psi: f64) -> f64 {
        sample(&self.factor, h, psi)
    }

    /// 心尖から高さ h までの倍率の積み上げ(h は 0〜1 に収める)
    pub fn cumulative(&self, h: f64, psi: f64) -> f64 {
        sample(&self.cumulative, h, psi)
    }
}

/// 格子を h で線形・ψ で線形(一周でつながる)に補間する
fn sample(grid: &[f64], h: f64, psi: f64) -> f64 {
    let fh = h.clamp(0.0, 1.0) * (ROWS - 1) as f64;
    let row = (fh as usize).min(ROWS - 2);
    let th = fh - row as f64;
    let fc = psi.rem_euclid(TAU) / TAU * COLS as f64;
    let col = (fc as usize).min(COLS - 1);
    let tc = fc - col as f64;
    let next = (col + 1) % COLS;
    let at = |r: usize, c: usize| grid[r * COLS + c];
    let low = at(row, col) * (1.0 - tc) + at(row, next) * tc;
    let high = at(row + 1, col) * (1.0 - tc) + at(row + 1, next) * tc;
    low * (1.0 - th) + high * th
}
