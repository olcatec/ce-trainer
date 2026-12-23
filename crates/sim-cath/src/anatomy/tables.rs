//! 論文の計測値の表(`crates/sim-cath/data/`)を読む。
//!
//! - 位置: Dodge 1988(1992 年の表 6・7 に再掲)。入口部を原点にした (r, θ, Φ)。θ は前から左へ正、Φ は頭側が正
//!   (論文の式 3: x = r·cosΦ·sinθ(左)、y = r·sinΦ(頭側)、z = r·cosΦ·cosθ(前))。
//! - 内径: Dodge 1992 の表 6(主な区域。優位の型ごと)と表 7(枝。長さで短い・中・長い)。
//!
//! 写しと突き合わせの記録は docs/research/cath-anatomy-data.md。

use crate::geom::Vec3;
use crate::segment::{Dominance, Vessel};

const MAIN: &str = include_str!("../../data/dodge1992_main_segments.csv");
const BRANCHES: &str = include_str!("../../data/dodge1992_branches.csv");

/// 印刷の誤りが疑われる位置(前後の点と合わない)。使わずに、前後の点で補う
const SUSPECT_LOCATIONS: [(&str, &str); 2] = [
    // 表 6 の R3 遠位の θ は 15°(前後は −91°・140°。マイナスか桁が抜けたと思われる)
    ("R3", "d"),
    // 表 6 の C4 遠位の θ は 118°(前は 156°・166°)
    ("C4", "d"),
];

/// 表の 1 行(1 つの小区域の点)
#[derive(Clone, Debug)]
pub struct Row {
    /// 論文の区域の記号(LM・L1・C3・R2・S1・D2・M1・CP・RD など)
    pub segment: String,
    /// o(起始)・p(近位 1/3 の中点)・m(中 1/3 の中点)・d(遠位 1/3 の中点)
    pub point: String,
    pub origin: Vessel,
    /// 入口部からの位置(自前の座標・mm)。印刷の誤りが疑われる点は None
    pub position: Option<Vec3>,
    /// 内径(mm)。列の順は、主な区域が [右優位・小さい右優位・バランス・左優位]、枝が [短い・中・長い]
    pub diameter_mm: Vec<Option<f64>>,
}

/// 論文の (r mm, θ 度, Φ 度) を、自前の座標(+X 左・+Y 背中側・+Z 頭側)へ
pub fn polar_to_patient(r_mm: f64, theta_deg: f64, phi_deg: f64) -> Vec3 {
    let (theta, phi) = (theta_deg.to_radians(), phi_deg.to_radians());
    let horizontal = r_mm * libm::cos(phi);
    [
        horizontal * libm::sin(theta),
        -horizontal * libm::cos(theta),
        r_mm * libm::sin(phi),
    ]
}

fn parse(text: &str, diameter_columns: &[&str]) -> Vec<Row> {
    let mut lines = text.lines().filter(|line| !line.starts_with('#'));
    let header: Vec<&str> = lines.next().unwrap_or_default().split(',').collect();
    let column = |name: &str| header.iter().position(|h| *h == name);
    let (segment, point, origin) = (column("segment"), column("point"), column("origin"));
    let (r, theta, phi) = (column("r_mm"), column("theta_deg"), column("phi_deg"));
    let diameters: Vec<Option<usize>> = diameter_columns.iter().map(|c| column(c)).collect();
    lines
        .filter(|line| !line.trim().is_empty())
        .map(|line| {
            let cells: Vec<&str> = line.split(',').collect();
            let text =
                |index: Option<usize>| index.and_then(|i| cells.get(i)).copied().unwrap_or("");
            let number = |index: Option<usize>| text(index).parse::<f64>().ok();
            let segment = text(segment).to_string();
            let point = text(point).to_string();
            let suspect = SUSPECT_LOCATIONS
                .iter()
                .any(|(s, p)| *s == segment && *p == point);
            let position = match (number(r), number(theta), number(phi)) {
                (Some(r), Some(t), Some(p)) if !suspect => Some(polar_to_patient(r, t, p)),
                _ => None,
            };
            Row {
                origin: if text(origin) == "rca" {
                    Vessel::Rca
                } else {
                    Vessel::Lca
                },
                segment,
                point,
                position,
                // 内径の表は 0.1 mm の整数
                diameter_mm: diameters
                    .iter()
                    .map(|&c| number(c).map(|d| d / 10.0))
                    .collect(),
            }
        })
        .collect()
}

/// 主な 13 区域 × 3 小区域(表 6)
pub fn main_rows() -> Vec<Row> {
    parse(
        MAIN,
        &[
            "rca_dominant_d_01mm",
            "small_rca_dominant_d_01mm",
            "balanced_d_01mm",
            "lca_dominant_d_01mm",
        ],
    )
}

/// 枝 19 区域(表 7)
pub fn branch_rows() -> Vec<Row> {
    parse(BRANCHES, &["short_d_01mm", "medium_d_01mm", "long_d_01mm"])
}

/// 表 6 の内径の列(優位の型)。小さい右優位は、いまの症例の型には無い
pub fn dominance_column(dominance: Dominance) -> usize {
    match dominance {
        Dominance::Right => 0,
        Dominance::Balanced => 2,
        Dominance::Left => 3,
    }
}

/// 表 7 の内径の基準列（中くらいの長さ）。対角枝・鈍縁枝・中間枝は短・長の列とも補間する。
pub const BRANCH_MEDIUM: usize = 1;
