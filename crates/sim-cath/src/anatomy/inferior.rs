//! 後室間溝を下りる後下行枝と、房室溝から左室後壁に広がる枝の形。
//! 相対的な長さや開き方は表示用。症例の種から決め、病変の有無では変えない。

use super::tree::{TreeBranch, TreeSpec};
use super::twigs::{HeartAxes, profile};
use crate::geom::{Vec3, add_scaled, distance, lerp, sub};
use crate::segment::Segment;
use sim_common::rng::Rng;

/// 後下行枝の p・m とその先。心基部と十字部の高さは違うため、十字部から心尖側までの
/// 溝をたどった距離を基準にする。短い型も、初めからその長さに合わせて内径を補間する。
pub(super) fn descending(
    axes: &HeartAxes,
    origin: Vec3,
    reach_pct: u32,
) -> (Vec3, Vec3, Vec<Vec3>) {
    let (h0, angle, d0) = axes.local(origin);
    let at = |t: f64| {
        let h = h0 + (0.02 - h0) * t;
        axes.world(h, angle, d0 * profile(h) / profile(h0))
    };
    // 心尖の近くは断面の変化が速いので、そちらを細かく刻む。
    let path: [_; 33] = std::array::from_fn(|i| {
        let t = 1.0 - i as f64 / 32.0;
        at(1.0 - t * t)
    });
    let mut arc_mm = [0.0; 33];
    for i in 1..path.len() {
        arc_mm[i] = arc_mm[i - 1] + distance(path[i - 1], path[i]);
    }
    let target_mm = arc_mm[32] * f64::from(reach_pct.clamp(20, 100)) / 100.0;
    let along = |share: f64| {
        let s = target_mm * share;
        let i = arc_mm.partition_point(|&x| x < s).clamp(1, 32);
        let t = (s - arc_mm[i - 1]) / (arc_mm[i] - arc_mm[i - 1]).max(1e-6);
        lerp(path[i - 1], path[i], t)
    };
    (
        along(0.27),
        along(0.55),
        vec![along(0.72), along(0.87), along(1.0)],
    )
}

#[derive(Clone, Copy)]
pub(super) struct Lateral {
    origin: f64,
    descent: f64,
    turn: f64,
    pub caliber: f64,
}

pub(super) struct Posterior {
    pub arc_rad: f64,
    pub drop: f64,
    branches: [Lateral; 3],
}

impl Posterior {
    pub fn new(spec: &TreeSpec) -> Self {
        let mut rng = Rng::new(spec.seed ^ 0x504c_4156);
        let count = spec.posterolaterals.unwrap_or(2).min(3) as usize;
        let leading = rng.below(count.max(1) as u32) as usize;
        let mut draw = |lo: f64, hi: f64| lo + (hi - lo) * f64::from(rng.below(10_001)) / 10_000.0;
        // 右の下壁枝が多いほど長く、回旋枝や後下行枝が発達した木では短めにする。
        let balance = f64::from(spec.size_pct.rca) - f64::from(spec.size_pct.lcx);
        let pd = f64::from(spec.pd_reach_pct.unwrap_or(75));
        let arc_rad =
            (draw(0.28, 0.67) + count as f64 * 0.115 + balance.clamp(-40.0, 40.0) * 0.003
                - (pd - 60.0) * 0.002)
                .clamp(0.26, 1.12);
        let drop = draw(-0.025, 0.085);
        let branches = std::array::from_fn(|i| {
            // 起始の順を保ち、近位から遠位へ次第に左室側壁に開く。
            let origin = match (count, i) {
                (1, _) => draw(0.24, 0.76),
                (2, 0) => draw(0.20, 0.43),
                (2, _) => draw(0.59, 0.81),
                (_, 0) => draw(0.16, 0.28),
                (_, 1) => draw(0.40, 0.54),
                _ => draw(0.68, 0.81),
            };
            let descent = if i == leading {
                draw(0.40, 0.61)
            } else {
                draw(0.15, 0.49)
            };
            // 近位の枝が後室間溝を横切らない範囲で、遠位ほど側壁へ開く。
            let turn = ((origin - 0.31) * 1.18 + draw(-0.14, 0.16)).max(-0.10);
            let caliber = (0.55 + 0.93 * descent).min(1.06);
            Lateral {
                origin,
                descent,
                turn,
                caliber,
            }
        });
        Self {
            arc_rad,
            drop,
            branches,
        }
    }

    pub fn lateral(&self, name: &str) -> Option<Lateral> {
        match name {
            "RI" => Some(self.branches[0]),
            "RP" => Some(self.branches[1]),
            "RPL3" => Some(self.branches[2]),
            _ => None,
        }
    }
}

impl Lateral {
    pub fn course(self, parent: &TreeBranch, axes: &HeartAxes) -> Option<(Vec3, Vec3, Vec3)> {
        let start = parent
            .points
            .iter()
            .position(|p| p.segment == Some(Segment::S4Av))?;
        let tail = &parent.points[start..];
        let i = ((tail.len() - 1) as f64 * self.origin).round() as usize;
        let origin = tail[i].position;
        let (h, angle, d) = axes.local(origin);
        let toward = -axes.local(tail[0].position).1.signum();
        let at = |k: f64| {
            // surface_tip が m からさらに p〜m の1.5倍を延長する。
            let t = k / 3.5;
            let hk = h - self.descent.min((h - 0.12).max(0.08)) * t;
            axes.world(
                hk,
                angle + toward * self.turn * t,
                d * profile(hk) / profile(h),
            )
        };
        Some((origin, at(1.0), at(2.0)))
    }
}

/// 狭窄で親の内腔が狭くなり、枝の起始が外に浮いたときだけ内腔に戻す。
/// 分岐の番号と親の狭窄径は保ち、閉塞端はつながない。
pub(super) fn connect_origins(branches: &mut [TreeBranch]) {
    for b in 0..branches.len() {
        let Some((parent, at)) = branches[b].parent else {
            continue;
        };
        let source = branches[parent].points[at];
        let inferior = matches!(
            source.segment,
            Some(Segment::S4Av | Segment::S4Pd | Segment::S15)
        );
        if (!inferior && !matches!(branches[b].name, "RV" | "AM" | "PRDA" | "CP" | "CI"))
            || source.radius_mm <= 0.0
            || source.radius_mm >= source.normal_radius_mm
        {
            continue;
        }
        let points = &mut branches[b].points;
        let start = points[0].position;
        let gap = distance(start, source.position);
        if gap <= source.radius_mm {
            continue;
        }
        let target = lerp(source.position, start, 0.6 * source.radius_mm / gap);
        let delta = sub(target, start);
        for (i, p) in points.iter_mut().take(3).enumerate() {
            let weight = [1.0, 0.55, 0.15][i];
            p.position = add_scaled(p.position, delta, weight);
            p.radius_mm -= weight * (p.radius_mm - source.radius_mm * 0.9).max(0.0);
        }
    }
}
