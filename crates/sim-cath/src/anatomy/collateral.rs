//! CTO の先へ造影剤を運ぶ道: ブリッジ側副と側副血行路(中隔・心外膜)、それによる遅い逆行性の充盈。
//!
//! - ブリッジ側副: 閉塞の外側を、閉塞の手前から先へ渡る細くうねった管(径 0.2〜0.5 mm・2〜6 本)。同じ側から順行性に先を染める
//! - 側副血行路: 供血する区域から、受ける区域へ。中隔はほぼまっすぐ、心外膜は心臓の表面に沿ってコルク栓抜きのようにうねる
//! - Werner の CC: 0 は連続した道が見えない・1 は糸状(径 0.4 mm 以下)・2 は側枝のよう(径 0.4 mm 以上)。太いほど早く濃い
//! - Rentrop: 1 は受ける側の側枝だけ・2 は本幹の一部・3 は本幹まで全部が染まる
//! - 受ける側(閉塞の先)は、供血側より 0.7〜1.2 秒遅れて淡く染まり、細い(正常の 0.65〜0.8 倍)
//!
//! 受ける側の点は、供血側が閉塞した側と同じなら arrival_ms と density、反対側なら cross_arrival_ms と cross_density に書く
//! (反対側の造影で、閉塞の先が逆行性に写る)。値は文献の目安(docs/research/cath-lesions.md。監修の前)。

use core::f64::consts::{PI, TAU};

use sim_common::rng::Rng;

use super::feature::{Feature, FeatureKind, FeaturePoint};
use super::lesion::LesionMark;
use super::tree::{HeartFit, TreeBranch, segment_middle};
use crate::case::Lesion;
use crate::case::{Collateral, CollateralKind, Cto, LesionKind};
use crate::geom::{
    Vec3, add, add_scaled, cross, distance, dot, length, lerp, perpendicular, scale, smoothstep,
    sub, unit_or,
};
use crate::segment::Vessel;

/// CTO の先の血管の太さ(正常に対する割合。0.65〜0.8 の中ほど)
pub const DISTAL_CALIBER: f64 = 0.75;
/// ブリッジ側副を通る遅れ(ms。流れで進む時間)
const BRIDGING_DELAY_MS: f64 = 550.0;
/// 閉塞の先の流れの遅さ(正常な流れに対して何倍の時間がかかるか)。側副からの流れは少ない
const DISTAL_SLOWNESS: f64 = 2.0;

/// Werner の CC ごとの、通る遅れ(ms)・管の半径(mm)・届く濃さ
fn werner(cc: u32) -> (f64, f64, f64) {
    match cc {
        2 => (700.0, 0.35, 0.5),
        1 => (950.0, 0.17, 0.32),
        _ => (1200.0, 0.1, 0.15),
    }
}

/// CTO の先の安静時の血流の割合(左室の壁運動に使う)。側副が良いほど保たれる(Werner 2003・2005・Choi 2013)。
/// 値は推定(監修待ち): CC2 0.85・CC1 0.65・CC0 か側副なし 0.4(CTO では見えない細い側副が必ずある)。
/// ブリッジ側副があれば 0.5 以上
fn resting_flow(cto: &Cto) -> f64 {
    let best = cto
        .collaterals
        .iter()
        .filter(|c| c.rentrop > 0)
        .map(|c| match c.werner_cc {
            2 => 0.85,
            1 => 0.65,
            _ => 0.4,
        })
        .fold(0.4, f64::max);
    if cto.bridging > 0 {
        best.max(0.5)
    } else {
        best
    }
}

/// Rentrop ごとの、受ける側を入口から染める距離(mm)
fn rentrop_reach(rentrop: u32) -> f64 {
    match rentrop {
        1 => 6.0,
        2 => 30.0,
        _ => f64::INFINITY,
    }
}

/// 受ける側の入口: 木の点・そこに届く時間・濃さ・どちらの造影か・どこまで染めるか
struct Entry {
    node: (usize, usize),
    arrival_ms: f64,
    level: f64,
    vessel: Vessel,
    reach_mm: f64,
}

pub fn apply(
    branches: &mut [TreeBranch],
    heart: &HeartFit,
    lesions: &[Lesion],
    marks: &[LesionMark],
    scale_ms: f64,
    seed: u64,
) -> Vec<Feature> {
    let mut rng = Rng::new(seed ^ 0x434f_4c4c);
    let mut features = vec![];
    for mark in marks {
        let lesion = &lesions[mark.lesion];
        let Some(cto) = lesion
            .cto
            .as_ref()
            .filter(|_| lesion.kind == LesionKind::Cto)
        else {
            continue;
        };
        let region = Region::below(branches, mark);
        let flow = resting_flow(cto);
        for (b, i) in region.nodes() {
            let point = &mut branches[b].points[i];
            point.radius_mm *= DISTAL_CALIBER;
            point.flow_fraction = point.flow_fraction.max(flow);
        }
        let mut entries = vec![];
        if cto.bridging > 0
            && let Some((entry, made)) =
                bridging(&branches[mark.branch], mark, cto.bridging, &mut rng)
        {
            entries.push(entry);
            features.extend(made);
        }
        for collateral in cto.collaterals.iter().filter(|c| c.rentrop > 0) {
            if let Some((entry, made)) = channel(branches, heart, &region, collateral, &mut rng) {
                entries.push(entry);
                features.extend(made);
            }
        }
        for entry in &entries {
            region.fill(branches, entry, scale_ms);
        }
    }
    features
}

/// 閉塞の先(閉塞した枝の病変より先の点と、そこから出る枝の全部)
struct Region {
    inside: Vec<Vec<bool>>,
    /// (親の枝, 親の点, 子の枝)
    links: Vec<(usize, usize, usize)>,
}

impl Region {
    fn below(branches: &[TreeBranch], mark: &LesionMark) -> Region {
        let mut inside: Vec<Vec<bool>> = vec![];
        let mut links = vec![];
        for (b, branch) in branches.iter().enumerate() {
            let fed = branch.parent.is_some_and(|(p, j)| inside[p][j]);
            if let Some((p, j)) = branch.parent {
                links.push((p, j, b));
            }
            inside.push(
                (0..branch.points.len())
                    .map(|i| fed || (b == mark.branch && i > mark.center))
                    .collect(),
            );
        }
        Region { inside, links }
    }

    fn nodes(&self) -> Vec<(usize, usize)> {
        let mut out = vec![];
        for (b, list) in self.inside.iter().enumerate() {
            out.extend(
                list.iter()
                    .enumerate()
                    .filter(|(_, v)| **v)
                    .map(|(i, _)| (b, i)),
            );
        }
        out
    }

    fn contains(&self, (b, i): (usize, usize)) -> bool {
        self.inside
            .get(b)
            .and_then(|l| l.get(i))
            .copied()
            .unwrap_or(false)
    }

    fn neighbors(&self, branches: &[TreeBranch], (b, i): (usize, usize)) -> Vec<(usize, usize)> {
        let mut out = vec![];
        if i > 0 {
            out.push((b, i - 1));
        }
        if i + 1 < branches[b].points.len() {
            out.push((b, i + 1));
        }
        if i == 0 {
            out.extend(branches[b].parent);
        }
        out.extend(
            self.links
                .iter()
                .filter(|l| l.0 == b && l.1 == i)
                .map(|l| (l.2, 0)),
        );
        out.retain(|&n| self.contains(n));
        out
    }

    /// 入口から、受ける側の中を流れに沿って染める(木なので、道は 1 つ)
    fn fill(&self, branches: &mut [TreeBranch], entry: &Entry, scale_ms: f64) {
        if !self.contains(entry.node) {
            return;
        }
        let mut seen = vec![entry.node];
        let mut stack = vec![(entry.node, 0.0_f64, 0.0_f64)];
        while let Some((node, time, along)) = stack.pop() {
            let fade = if entry.reach_mm.is_finite() {
                1.0 - smoothstep(entry.reach_mm - 5.0, entry.reach_mm, along)
            } else {
                1.0
            };
            let (arrival, density) = (entry.arrival_ms + time, entry.level * fade);
            let same = entry.vessel == branches[node.0].vessel;
            let point = &mut branches[node.0].points[node.1];
            if same {
                if point.arrival_ms.is_infinite() {
                    point.density = 0.0;
                }
                point.arrival_ms = point.arrival_ms.min(arrival);
                point.density = point.density.max(density);
            } else {
                point.cross_arrival_ms = point.cross_arrival_ms.min(arrival);
                point.cross_density = point.cross_density.max(density);
            }
            for next in self.neighbors(branches, node) {
                if seen.contains(&next) {
                    continue;
                }
                seen.push(next);
                let to = &branches[next.0].points[next.1];
                let step = distance(branches[node.0].points[node.1].position, to.position);
                let more = along + step;
                if more <= entry.reach_mm {
                    stack.push((
                        next,
                        time + step / to.normal_radius_mm.max(0.2) * scale_ms * DISTAL_SLOWNESS,
                        more,
                    ));
                }
            }
        }
    }
}

/// ブリッジ側副: 閉塞の手前の点から、先の太さが戻る点まで、閉塞のまわりをうねって渡る細い管
fn bridging(
    branch: &TreeBranch,
    mark: &LesionMark,
    count: u32,
    rng: &mut Rng,
) -> Option<(Entry, Vec<Feature>)> {
    let points = &branch.points;
    let stump = (0..mark.center)
        .rev()
        .find(|&i| points[i].radius_mm > 0.5 * points[i].normal_radius_mm)?;
    let exit = (mark.center + 1..points.len())
        .find(|&i| points[i].radius_mm >= 0.35 * points[i].normal_radius_mm)?;
    let start = points[stump].arrival_ms;
    if !start.is_finite() {
        return None;
    }
    let level = 0.2 + 0.04 * f64::from(count.min(6));
    let total = points[exit].from_ostium_mm - points[stump].from_ostium_mm;
    let mut features = vec![];
    for k in 0..count {
        let base = TAU * f64::from(k) / f64::from(count) + f64::from(rng.below(1000)) / 1000.0;
        let phase = f64::from(rng.below(6_284)) / 1_000.0;
        let radius = 0.1 + 0.05 * f64::from(k % 3);
        let mut made = vec![];
        for i in stump..exit {
            for half in [0.0, 0.5] {
                let (a, b) = (&points[i], &points[i + 1]);
                let at = lerp(a.position, b.position, half);
                let s = a.from_ostium_mm + half * (b.from_ostium_mm - a.from_ostium_mm)
                    - points[stump].from_ostium_mm;
                let tangent = unit_or(sub(b.position, a.position), [0.0, 0.0, 1.0]);
                let u = perpendicular([0.0, 0.0, 1.0], tangent, [1.0, 0.0, 0.0]);
                let v = cross(tangent, u);
                let angle = base + 1.1 * libm::sin(TAU * s / 2.6 + phase);
                let r = a.normal_radius_mm * (1.05 + 0.35 * libm::sin(TAU * s / 3.7 + 2.0 * phase));
                let side = add_scaled(scale(u, libm::cos(angle)), v, libm::sin(angle));
                let q = (s / total.max(1e-6)).clamp(0.0, 1.0);
                made.push(FeaturePoint::timed(
                    add_scaled(at, side, r),
                    radius,
                    start + BRIDGING_DELAY_MS * q,
                    level,
                ));
            }
        }
        features.extend(Feature::new(FeatureKind::Lumen, branch.vessel, 0.0, made));
    }
    let entry = Entry {
        node: (mark.branch, exit),
        arrival_ms: start + BRIDGING_DELAY_MS,
        level,
        vessel: branch.vessel,
        reach_mm: f64::INFINITY,
    };
    Some((entry, features))
}

/// 側副血行路: 供血する区域の中ほどから、受ける区域(閉塞の先)の中ほどへ
fn channel(
    branches: &[TreeBranch],
    heart: &HeartFit,
    region: &Region,
    collateral: &Collateral,
    rng: &mut Rng,
) -> Option<(Entry, Vec<Feature>)> {
    let (db, di) = segment_middle(branches, collateral.donor)?;
    let donor = &branches[db].points[di];
    if !donor.arrival_ms.is_finite() || region.contains((db, di)) {
        return None;
    }
    let targets: Vec<(usize, usize)> = region
        .nodes()
        .into_iter()
        .filter(|&(b, i)| branches[b].points[i].segment == Some(collateral.recipient))
        .collect();
    let first = targets.first()?.0;
    let targets: Vec<_> = targets.into_iter().filter(|t| t.0 == first).collect();
    let target = targets[targets.len() / 2];
    let to = branches[target.0].points[target.1].position;
    let (delay, radius, level) = werner(collateral.werner_cc);
    let path = match collateral.kind {
        CollateralKind::Septal => septal(donor.position, to, rng),
        CollateralKind::Epicardial => {
            epicardial(donor.position, to, heart, collateral.werner_cc, rng)
        }
    };
    let total: f64 = path
        .windows(2)
        .map(|w| distance(w[0], w[1]))
        .sum::<f64>()
        .max(1e-6);
    let mut along = 0.0;
    let mut made = vec![];
    for (k, &p) in path.iter().enumerate() {
        if k > 0 {
            along += distance(path[k - 1], p);
        }
        made.push(FeaturePoint::timed(
            p,
            radius,
            donor.arrival_ms + delay * along / total,
            level,
        ));
    }
    let vessel = branches[db].vessel;
    let entry = Entry {
        node: target,
        arrival_ms: donor.arrival_ms + delay,
        level,
        vessel,
        reach_mm: rentrop_reach(collateral.rentrop),
    };
    Some((
        entry,
        Feature::new(FeatureKind::Lumen, vessel, 0.0, made)
            .into_iter()
            .collect(),
    ))
}

/// 端で 0、中ほどで 1 になる重み(端の点を動かさない)
fn envelope(t: f64) -> f64 {
    libm::sin(PI * t)
}

/// 中隔の側副: ほぼまっすぐで、ゆるくうねる
fn septal(from: Vec3, to: Vec3, rng: &mut Rng) -> Vec<Vec3> {
    let span = distance(from, to);
    let dir = unit_or(sub(to, from), [0.0, 0.0, 1.0]);
    let n1 = perpendicular([0.0, 0.0, 1.0], dir, [1.0, 0.0, 0.0]);
    let n2 = cross(dir, n1);
    let (p1, p2) = (
        f64::from(rng.below(6_284)) / 1_000.0,
        f64::from(rng.below(6_284)) / 1_000.0,
    );
    let steps = ((span / 0.5).ceil() as usize).max(2);
    (0..=steps)
        .map(|k| {
            let t = k as f64 / steps as f64;
            let s = span * t;
            let e = envelope(t);
            let p = add_scaled(
                lerp(from, to, t),
                n1,
                e * (0.06 * span + 0.9 * libm::sin(TAU * s / 9.0 + p1)),
            );
            add_scaled(p, n2, e * 0.5 * libm::sin(TAU * s / 5.5 + p2))
        })
        .collect()
}

/// 心外膜の側副: 心臓の表面に沿い、コルク栓抜きのようにうねる(CC 1 ほど強く)
fn epicardial(from: Vec3, to: Vec3, heart: &HeartFit, cc: u32, rng: &mut Rng) -> Vec<Vec3> {
    let apex = heart.frame.apex;
    let axis = unit_or(sub(heart.frame.base, apex), [0.0, 0.0, 1.0]);
    let radial = |p: Vec3| {
        let h = dot(sub(p, apex), axis);
        let r = sub(p, add_scaled(apex, axis, h));
        (h, length(r))
    };
    let ((_, r0), (_, r1)) = (radial(from), radial(to));
    let span = distance(from, to);
    let steps = ((span / 0.3).ceil() as usize).max(2);
    let base: Vec<Vec3> = (0..=steps)
        .map(|k| {
            let t = k as f64 / steps as f64;
            let q = lerp(from, to, t);
            let (h, _) = radial(q);
            let center = add_scaled(apex, axis, h);
            let out = unit_or(
                sub(q, center),
                perpendicular([1.0, 0.0, 0.0], axis, [0.0, 1.0, 0.0]),
            );
            add_scaled(center, out, r0 + (r1 - r0) * t + 2.0 * envelope(t))
        })
        .collect();
    let amplitude = if cc >= 2 { 0.8 } else { 1.3 };
    let phase = f64::from(rng.below(6_284)) / 1_000.0;
    let mut along = 0.0;
    (0..base.len())
        .map(|k| {
            if k > 0 {
                along += distance(base[k - 1], base[k]);
            }
            let t = k as f64 / steps as f64;
            let tangent = unit_or(
                sub(base[(k + 1).min(steps)], base[k.saturating_sub(1)]),
                axis,
            );
            let (h, _) = radial(base[k]);
            let out = sub(base[k], add_scaled(apex, axis, h));
            let n1 = perpendicular(out, tangent, perpendicular(axis, tangent, [1.0, 0.0, 0.0]));
            let n2 = cross(tangent, n1);
            let turn = TAU * along / 2.6 + phase;
            let wiggle = add(scale(n1, libm::cos(turn)), scale(n2, libm::sin(turn)));
            add_scaled(base[k], wiggle, amplitude * envelope(t).sqrt())
        })
        .collect()
}
