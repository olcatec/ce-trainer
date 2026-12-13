//! 造影剤が届くまでの時間(入口部から、点ごと)と、届く濃さ。
//!
//! - 流量は Murray の法則(Q ∝ r³)から、速さは v = Q / (π r²) ∝ r(もとの太さ)とする。細い枝ほど遅い
//! - 全体の速さは、病変の無い前下行枝の終わりに 0.7 秒で届くように合わせる(補正 TIMI フレームカウント 約 21 コマ ÷ 30 fps)
//! - 病変の先は、血流の割合(lesion::flow_fraction)だけ遅くなる。90 % で遅れ、99 % では遅く薄く(TIMI 2)、100 % では順行性に届かない
//! - 遅い流れの先は薄く、細く写る: 造影剤の入らない側副血行路の血液で薄まり、血管は十分に満たされず細い
//!   (再開通の後に遠位の径が 12〜32 % 太くなる。Galassi 2012)。薄まりの量を測った文献は無く、値は目安
//! - 時間は「流れの量で進む時間」(拡張期に速く、収縮期に遅い)。描く側が心周期の流れの重みで実際の時刻に直す
//!
//! 値は目安(監修の前)。

use super::lesion::LesionMark;
use super::tree::TreeBranch;
use crate::geom::distance;

/// 病変の無い前下行枝の終わりに届くまでの時間(ms)
pub const LAD_TRANSIT_MS: f64 = 700.0;
/// 届かない点の時間
pub const NEVER_MS: f64 = f64::INFINITY;

/// 血流の割合と、届く造影剤の濃さ(遅い流れでは、造影剤の入らない血液で薄まる)。90 % の先で約 0.88、99 % の先で約 0.5
const DENSITY_BY_FLOW: [(f64, f64); 4] = [(0.0, 0.4), (0.2, 0.5), (0.55, 0.88), (0.95, 1.0)];
/// 血流の割合と、病変の先の血管の太さの倍率(十分に満たされず細く写る)。閉塞の先は collateral.rs が細くする
const CALIBER_BY_FLOW: [(f64, f64); 3] = [(0.2, 0.88), (0.55, 0.97), (0.95, 1.0)];

/// 折れ線の表を引く(表の外は端の値)
fn lookup(table: &[(f64, f64)], x: f64) -> f64 {
    let (first, last) = (table[0], table[table.len() - 1]);
    if x <= first.0 {
        return first.1;
    }
    if x >= last.0 {
        return last.1;
    }
    for pair in table.windows(2) {
        let ((x0, y0), (x1, y1)) = (pair[0], pair[1]);
        if x <= x1 {
            return y0 + (y1 - y0) * (x - x0) / (x1 - x0);
        }
    }
    last.1
}

fn density(flow: f64) -> f64 {
    lookup(&DENSITY_BY_FLOW, flow)
}

/// 病変の先の太さの倍率。順行性に流れない点(閉塞の先)は変えない
fn caliber(flow: f64) -> f64 {
    if flow <= 0.0 {
        1.0
    } else {
        lookup(&CALIBER_BY_FLOW, flow)
    }
}

/// 点ごとの `arrival_ms` と `density` を書く。枝は親より後に並んでいること(木を作る順のまま)。
/// 返す値は、「距離 ÷ 正常な半径」を流れで進む時間(ms)にする掛け目(側副血行路の充盈に使う)
pub fn compute(branches: &mut [TreeBranch], marks: &[LesionMark]) -> f64 {
    // [枝][点] の、合わせる前の時間(病変あり・病変なし)と、造影剤の進む速さの割合・安静時の血流の割合
    let mut actual: Vec<Vec<f64>> = vec![];
    let mut normal: Vec<Vec<f64>> = vec![];
    let mut factor: Vec<Vec<f64>> = vec![];
    let mut rest: Vec<Vec<f64>> = vec![];
    for (b, branch) in branches.iter().enumerate() {
        let (mut t, mut t0, mut f, mut q) = match branch.parent {
            Some((p, i)) => (actual[p][i], normal[p][i], factor[p][i], rest[p][i]),
            None => (0.0, 0.0, 1.0, 1.0),
        };
        let (mut ta, mut tn, mut fs, mut qs) = (vec![], vec![], vec![], vec![]);
        for (i, point) in branch.points.iter().enumerate() {
            if i > 0 {
                let step = distance(branch.points[i - 1].position, point.position);
                let speed = point.normal_radius_mm.max(0.2);
                t0 += step / speed;
                t = if f > 0.0 {
                    t + step / (speed * f)
                } else {
                    NEVER_MS
                };
            }
            for mark in marks.iter().filter(|m| m.branch == b && m.center == i) {
                f *= mark.transit;
                q *= mark.flow;
            }
            ta.push(t);
            tn.push(t0);
            fs.push(f);
            qs.push(q);
        }
        actual.push(ta);
        normal.push(tn);
        factor.push(fs);
        rest.push(qs);
    }
    let lad_end = normal
        .first()
        .and_then(|n| n.last())
        .copied()
        .filter(|&t| t > 0.0)
        .unwrap_or(1.0);
    let scale = LAD_TRANSIT_MS / lad_end;
    for (b, branch) in branches.iter_mut().enumerate() {
        for (i, point) in branch.points.iter_mut().enumerate() {
            point.arrival_ms = actual[b][i] * scale;
            point.density = density(factor[b][i]);
            point.flow_fraction = rest[b][i];
            point.radius_mm *= caliber(factor[b][i]);
        }
    }
    scale
}
