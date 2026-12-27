//! 側枝や小枝がほかの血管に入り込んだり、先端で再び合流したように見えたりするのを防ぐ。
//! 拡張末期の3次元座標だけを使い、造影の向き・病変・拍動には依存させない。

use super::{TreeBranch, TreePoint};
use crate::geom::{Vec3, add_scaled, distance, dot, sub};

/// 血管の外縁の間に残す余白(mm)。細い枝同士にも拍動・描画のぼけの分を残す。
const GAP_MM: f64 = 1.5;
const BLOCK: usize = 8;

/// 近くの線分だけを比較するため、中心線を短い区間ごとに球で囲む。
struct Block {
    branch: usize,
    start: usize,
    center: Vec3,
    radius_mm: f64,
}

#[derive(Default)]
pub(super) struct Space(Vec<Block>);

impl Space {
    pub(super) fn new(branches: &[TreeBranch]) -> Self {
        let mut space = Self::default();
        for (b, branch) in branches.iter().enumerate() {
            space.insert(b, &branch.points);
        }
        space
    }

    fn insert(&mut self, branch: usize, points: &[TreePoint]) {
        let end = points.len().saturating_sub(1);
        for start in (0..end).step_by(BLOCK) {
            let group = &points[start..=(start + BLOCK).min(end)];
            let center = group[group.len() / 2].position;
            let radius_mm = group
                .iter()
                .map(|p| distance(p.position, center) + p.radius_mm)
                .fold(0.0, f64::max);
            self.0.push(Block {
                branch,
                start,
                center,
                radius_mm,
            });
        }
    }

    /// 元の向きを優先し、行き止まりなら別の開き方を試す。どれも通らなければ、
    /// 安全に伸ばせる最長の候補だけを、根元から緩やかに細めて残す。
    pub(super) fn place(
        &mut self,
        branches: &mut Vec<TreeBranch>,
        origin: (usize, usize),
        name: &'static str,
        paths: impl Iterator<Item = Vec<TreePoint>>,
    ) {
        self.place_candidates(branches, name, paths.map(|path| (origin, path)));
    }

    /// 分岐位置も変えて試す場合は、採用した中心線と親の位置を一緒に保存する。
    pub(super) fn place_candidates(
        &mut self,
        branches: &mut Vec<TreeBranch>,
        name: &'static str,
        paths: impl Iterator<Item = ((usize, usize), Vec<TreePoint>)>,
    ) {
        let min_steps = match name {
            "AM" | "CI" => 18,
            "RV" => 13,
            "RI" | "RP" | "RPL3" | "twig" => 8,
            "posterior-septal" => 4,
            _ => 5,
        };
        let mut best: Option<TreeBranch> = None;
        for (origin, mut path) in paths {
            if path.len() <= min_steps {
                continue;
            }
            let count = self.clear_count(branches, origin, &path);
            if count <= min_steps || best.as_ref().is_some_and(|b| count <= b.points.len()) {
                continue;
            }
            let complete = count == path.len();
            if !complete {
                // 右後対角枝は後室間溝に達する候補だけを残す。
                if name == "PRDA" {
                    continue;
                }
                let start = path[0].radius_mm;
                let end = path[path.len() - 1].radius_mm;
                path.truncate(count);
                let slope = ((start - end) / (count - 1) as f64).min(0.025);
                for (i, p) in path.iter_mut().enumerate() {
                    p.radius_mm = p.radius_mm.min(start - slope * i as f64);
                    p.normal_radius_mm = p.radius_mm;
                }
            }
            best = Some(TreeBranch {
                name,
                vessel: branches[origin.0].vessel,
                parent: Some(origin),
                points: path,
            });
            if complete {
                break;
            }
        }
        if let Some(branch) = best {
            self.insert(branches.len(), &branch.points);
            branches.push(branch);
        }
    }

    fn clear_count(
        &self,
        branches: &[TreeBranch],
        (parent, at): (usize, usize),
        path: &[TreePoint],
    ) -> usize {
        let center = path[path.len() / 2].position;
        let reach = path
            .iter()
            .map(|p| distance(p.position, center) + p.radius_mm)
            .fold(0.0, f64::max)
            + GAP_MM;
        let mut count = path.len();
        'blocks: for block in &self.0 {
            let offset = sub(block.center, center);
            if dot(offset, offset) > (block.radius_mm + reach).powi(2) {
                continue;
            }
            let other = &branches[block.branch].points;
            let end = (block.start + BLOCK).min(other.len() - 1);
            for (i, pair) in path[..count].windows(2).enumerate() {
                let p = pair[0];
                let offset = sub(block.center, p.position);
                let extent = p.radius_mm + distance(p.position, pair[1].position) + GAP_MM;
                if dot(offset, offset) > (block.radius_mm + extent).powi(2) {
                    continue;
                }
                for j in block.start..end {
                    // 親との接合部だけを許す。離れた後に戻ってくる枝も検査する。
                    // 接合部を出る線分では終点を検査する。次の線分で枝を切ると、
                    // その始点が親に近すぎても末端として残ってしまう。
                    let start = if block.branch == parent && i < 5 && j.abs_diff(at) <= 6 {
                        if i < 4 {
                            continue;
                        }
                        pair[1]
                    } else {
                        p
                    };
                    let (a, b) = (&other[j], &other[j + 1]);
                    let limit = start.radius_mm + a.radius_mm.max(b.radius_mm) + GAP_MM;
                    if separation_sq(start.position, pair[1].position, a.position, b.position)
                        < limit * limit
                    {
                        count = i + 1;
                        continue 'blocks;
                    }
                }
            }
        }
        count
    }
}

/// 2本の線分上の最近点の距離の2乗(mm²)。標本点の間を横切る場合も拾う。
fn separation_sq(a: Vec3, b: Vec3, c: Vec3, d: Vec3) -> f64 {
    let (u, v, w) = (sub(b, a), sub(d, c), sub(a, c));
    let (uu, vv, uv) = (dot(u, u), dot(v, v), dot(u, v));
    let (uw, vw) = (dot(u, w), dot(v, w));
    let det = uu * vv - uv * uv;
    let t = if det > 1e-12 {
        ((uv * vw - vv * uw) / det).clamp(0.0, 1.0)
    } else {
        0.0
    };
    let s = ((uv * t + vw) / vv.max(1e-12)).clamp(0.0, 1.0);
    let t = ((uv * s - uw) / uu.max(1e-12)).clamp(0.0, 1.0);
    let gap = add_scaled(add_scaled(w, u, t), v, -s);
    dot(gap, gap)
}

#[cfg(test)]
mod tests {
    use super::separation_sq;

    #[test]
    fn distinguishes_crossings_from_depth_and_stops_at_the_endpoints() {
        let a = [-1.0, 0.0, 0.0];
        let b = [1.0, 0.0, 0.0];
        let across = |x, z| separation_sq(a, b, [x, -1.0, z], [x, 1.0, z]);
        assert_eq!(across(0.0, 0.0), 0.0);
        assert_eq!(across(0.0, 3.0), 9.0);
        assert_eq!(across(3.0, 0.0), 4.0);
        assert_eq!(separation_sq(a, b, [0.0, 2.0, 0.0], [2.0, 2.0, 0.0]), 4.0);
        assert_eq!(separation_sq(a, b, a, a), 0.0);
    }
}
