//! 左室の壁運動の倍率の地図を、冠動脈の木と症例の梗塞から作る(2026-12-12。根拠は docs/research/cath-lv-wall-motion.md)。
//!
//! - 灌流域: 冠動脈の点ごとに、その血管が養う心筋の倍率(血流からと梗塞の深さからの小さい方)を決め、
//!   心臓の表面の格子の点ごとに、近くを走る点(太さで重み付け)の倍率を平均する。
//!   表面を走る血管がその下の心筋を養うとみなす(右優位・左優位・心尖を回る前下行枝が、そのまま灌流域に出る)
//! - 血流から: Gallagher 1984 の近似式 y = −0.75x² + 2.15x − 0.39(x は心内膜側の血流の割合。x = 1 で 1・約 0.2 で 0・0 で −0.39)
//! - 梗塞の深さから: 25 % 未満はほぼ正常・50 % を超えると動きが落ち・75 % を超えると無収縮から奇異性
//!   (Mahrholdt 2003・Kim 2000・Choi 2001 をつないだ推定)。血流からの値と小さい方を使う
//! - 区域ごとの上書き(AHA 17 区域)・急性期は梗塞でない領域を 1.2 倍(遠隔の過収縮。Grines 1989 の推定)
//! - 境目は 20〜30° でなめらかにつなぐ(Gallagher 1987)。右室の側は、左室の値の効きを弱める(右室の自由壁は 0.3)

pub mod segments;

use libm::exp;

use super::tree::{CoronaryTree, TreeBranch};
use crate::case::{Infarct, InfarctPhase, Lesion, LesionKind, Wall};
use crate::motion::wall::{COLS, ROWS, WallMap};
use crate::motion::{HeartAxes, HeartLocal};
use crate::segment::Segment;
use segments::{Grooves, wrap};

use core::f64::consts::TAU;

/// 灌流域の広がり(心臓の表面に沿った距離 mm)
const REACH_MM: f64 = 10.0;
/// 灌流域に数える冠動脈の点の細さの下限(mm)
const MIN_RADIUS_MM: f64 = 0.3;
/// 遠隔の過収縮の倍率(急性期。推定・監修待ち)
const REMOTE_HYPERKINESIS: f64 = 1.2;
/// 境目のならし(格子の段。h は 1 段 0.025、ψ は 1 段 5°)
const SMOOTH_ROWS: f64 = 2.4;
const SMOOTH_COLS: f64 = 3.0;

/// 作った地図と、AHA 17 区域ごとの倍率の平均(左室の値。右室の側の弱めは入れない)
pub struct WallResult {
    pub map: WallMap,
    pub segments: [f64; 17],
}

/// 血流の割合 → 倍率(Gallagher 1984)
pub fn from_flow(x: f64) -> f64 {
    let x = x.clamp(0.0, 1.0);
    (-0.75 * x * x + 2.15 * x - 0.39).clamp(-0.4, 1.0)
}

/// 梗塞の深さ(%)→ 倍率(推定)
pub fn from_transmurality(pct: f64) -> f64 {
    const KNOTS: [(f64, f64); 5] = [
        (0.0, 1.0),
        (25.0, 0.85),
        (50.0, 0.4),
        (75.0, 0.0),
        (100.0, -0.3),
    ];
    let t = pct.clamp(0.0, 100.0);
    for pair in KNOTS.windows(2) {
        let ((t0, m0), (t1, m1)) = (pair[0], pair[1]);
        if t <= t1 {
            return m0 + (m1 - m0) * (t - t0) / (t1 - t0);
        }
    }
    KNOTS[4].1
}

struct Sample {
    local: HeartLocal,
    weight: f64,
    /// その血管が養う心筋の倍率(血流からと梗塞の深さからの小さい方)
    factor: f64,
}

pub fn build(tree: &CoronaryTree, wall: &Wall, lesions: &[Lesion]) -> WallResult {
    let axes = HeartAxes::new(&tree.heart.frame);
    let infarct = infarct_depths(&tree.branches, &wall.infarcts);
    let mut samples = vec![];
    for (b, branch) in tree.branches.iter().enumerate() {
        for (i, point) in branch.points.iter().enumerate() {
            let local = axes.locate(point.position);
            if point.radius_mm < MIN_RADIUS_MM || !(-0.05..=1.05).contains(&local.h) {
                continue;
            }
            samples.push(Sample {
                local,
                weight: point.radius_mm,
                factor: from_flow(point.flow_fraction).min(from_transmurality(infarct[b][i])),
            });
        }
    }
    let grooves = grooves(tree, &axes);
    let length = axes.length();
    let acute = wall.infarcts.iter().any(|f| f.phase == InfarctPhase::Acute)
        || lesions.iter().any(|l| l.kind == LesionKind::AcuteOcclusion);

    let mut grid = vec![1.0; ROWS * COLS];
    for row in 0..ROWS {
        let h = row as f64 / (ROWS - 1) as f64;
        for col in 0..COLS {
            let psi = col as f64 / COLS as f64 * TAU;
            let mut m = perfusion(&samples, h, psi, length);
            if acute && m >= 0.95 {
                m *= REMOTE_HYPERKINESIS;
            }
            grid[row * COLS + col] = m;
        }
    }
    let mut grid = smooth(&grid);
    // 区域ごとの上書きは、ならした後に当てる(書いたとおりの段階にする)
    for row in 0..ROWS {
        let h = row as f64 / (ROWS - 1) as f64;
        for col in 0..COLS {
            let segment = grooves.segment(h, col as f64 / COLS as f64 * TAU);
            if let Some(item) = wall.overrides.iter().find(|o| o.lv_segment == segment) {
                grid[row * COLS + col] = item.motion.factor();
            }
        }
    }
    let raw = WallMap::from_factors(grid.clone()).expect("格子の大きさ");
    let segments = segment_means(&raw, &grooves);
    // 右室の側は、左室の値の効きを弱める(拍動の式のねじれと同じ重み)
    let mut effective = grid;
    for row in 0..ROWS {
        for col in 0..COLS {
            let side = libm::cos(col as f64 / COLS as f64 * TAU);
            let weight = 0.3 + 0.7 * smoothstep(-0.6, 0.6, side);
            let m = &mut effective[row * COLS + col];
            *m = 1.0 + (*m - 1.0) * weight;
        }
    }
    WallResult {
        map: WallMap::from_factors(effective).expect("格子の大きさ"),
        segments,
    }
}

/// 格子の点(h, ψ)のまわりの、冠動脈の点が養う心筋の倍率の重み付きの平均。近くに無ければ正常
fn perfusion(samples: &[Sample], h: f64, psi: f64, length: f64) -> f64 {
    let (mut sum, mut factor) = (0.0, 0.0);
    for s in samples {
        let along = (s.local.h - h) * length;
        let around = wrap(s.local.psi - psi) * s.local.r.max(8.0);
        let d2 = along * along + around * around;
        if d2 > 9.0 * REACH_MM * REACH_MM {
            continue;
        }
        let w = s.weight * exp(-d2 / (2.0 * REACH_MM * REACH_MM));
        sum += w;
        factor += w * s.factor;
    }
    if sum < 1e-3 { 1.0 } else { factor / sum }
}

/// 点ごとの梗塞の深さ(%)。責任病変の区域の、その位置より先(枝の先も含む)
fn infarct_depths(branches: &[TreeBranch], infarcts: &[Infarct]) -> Vec<Vec<f64>> {
    let mut depth: Vec<Vec<f64>> = branches.iter().map(|b| vec![0.0; b.points.len()]).collect();
    for infarct in infarcts {
        let Some((b, start)) = locate(branches, infarct.segment, infarct.position_pct) else {
            continue;
        };
        let pct = f64::from(infarct.transmural_pct.min(100));
        let mut inside: Vec<Vec<bool>> = vec![];
        for (n, branch) in branches.iter().enumerate() {
            let fed = branch.parent.is_some_and(|(p, j)| inside[p][j]);
            inside.push(
                (0..branch.points.len())
                    .map(|i| fed || (n == b && i >= start))
                    .collect(),
            );
        }
        for (n, list) in inside.iter().enumerate() {
            for (i, &on) in list.iter().enumerate() {
                if on {
                    depth[n][i] = depth[n][i].max(pct);
                }
            }
        }
    }
    depth
}

/// 区域の中の位置の点(病変と同じ決め方: 区域の点がある最初の枝)
fn locate(branches: &[TreeBranch], segment: Segment, position_pct: u32) -> Option<(usize, usize)> {
    branches.iter().enumerate().find_map(|(b, branch)| {
        let indices: Vec<usize> = (0..branch.points.len())
            .filter(|&i| branch.points[i].segment == Some(segment))
            .collect();
        let span = (indices.len().checked_sub(1)?) as f64;
        let at = (span * f64::from(position_pct.min(100)) / 100.0).round() as usize;
        Some((b, indices[at]))
    })
}

/// 前室間溝(#6・#7)と後室間溝(#4PD)の角度。見つからないか取り違えていそうなら目安
fn grooves(tree: &CoronaryTree, axes: &HeartAxes) -> Grooves {
    let mean = |wanted: &[Segment]| {
        let (mut sx, mut sy) = (0.0, 0.0);
        for point in tree.branches.iter().flat_map(|b| b.points.iter()) {
            if point.segment.is_some_and(|s| wanted.contains(&s)) {
                let local = axes.locate(point.position);
                sx += libm::cos(local.psi);
                sy += libm::sin(local.psi);
            }
        }
        (sx * sx + sy * sy > 1e-9).then(|| libm::atan2(sy, sx))
    };
    match (mean(&[Segment::S6, Segment::S7]), mean(&[Segment::S4Pd])) {
        (Some(anterior), Some(inferior)) => {
            let found = Grooves { anterior, inferior };
            let span = found.free_span();
            if (1.0..=5.3).contains(&span) {
                found
            } else {
                Grooves::FALLBACK
            }
        }
        _ => Grooves::FALLBACK,
    }
}

/// 境目をなめらかにする(h は端で止め、ψ は一周つなぐガウスのならし)
fn smooth(grid: &[f64]) -> Vec<f64> {
    let kernel = |sigma: f64| -> Vec<f64> {
        let reach = (sigma * 3.0).ceil() as i64;
        (-reach..=reach)
            .map(|k| exp(-((k * k) as f64) / (2.0 * sigma * sigma)))
            .collect()
    };
    let (kr, kc) = (kernel(SMOOTH_ROWS), kernel(SMOOTH_COLS));
    let (rr, rc) = ((kr.len() / 2) as i64, (kc.len() / 2) as i64);
    let mut across = vec![0.0; grid.len()];
    for row in 0..ROWS {
        for col in 0..COLS {
            let (mut sum, mut total) = (0.0, 0.0);
            for (k, w) in kc.iter().enumerate() {
                let c = (col as i64 + k as i64 - rc).rem_euclid(COLS as i64) as usize;
                sum += w * grid[row * COLS + c];
                total += w;
            }
            across[row * COLS + col] = sum / total;
        }
    }
    let mut out = vec![0.0; grid.len()];
    for row in 0..ROWS {
        for col in 0..COLS {
            let (mut sum, mut total) = (0.0, 0.0);
            for (k, w) in kr.iter().enumerate() {
                let r = row as i64 + k as i64 - rr;
                if (0..ROWS as i64).contains(&r) {
                    sum += w * across[r as usize * COLS + col];
                    total += w;
                }
            }
            out[row * COLS + col] = sum / total;
        }
    }
    out
}

fn segment_means(map: &WallMap, grooves: &Grooves) -> [f64; 17] {
    let mut sum = [0.0; 17];
    let mut count = [0.0; 17];
    // 格子より細かく数える(心尖の区域は格子の点が少ない)
    for row in 0..(ROWS - 1) * 4 {
        let h = (row as f64 + 0.5) / ((ROWS - 1) * 4) as f64;
        for col in 0..COLS * 2 {
            let psi = (col as f64 + 0.5) / (COLS * 2) as f64 * TAU;
            let n = grooves.segment(h, psi) as usize - 1;
            sum[n] += map.factor(h, psi);
            count[n] += 1.0;
        }
    }
    let mut out = [1.0; 17];
    for n in 0..17 {
        if count[n] > 0.0 {
            out[n] = sum[n] / count[n];
        }
    }
    out
}

fn smoothstep(edge0: f64, edge1: f64, x: f64) -> f64 {
    let t = ((x - edge0) / (edge1 - edge0)).clamp(0.0, 1.0);
    t * t * (3.0 - 2.0 * t)
}
