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
    early: f64,
    origin: f64,
    latest: f64,
    descent: f64,
    turn: f64,
}

pub(super) struct Posterior {
    pub arc_rad: f64,
    pub drop: f64,
    pub tilt: f64,
    pub left_reach_mm: f64,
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
            let (early, latest) = match (count, i) {
                (1, _) => (0.34, 0.76),
                (2, 0) => (0.29, 0.48),
                (2, _) => (0.62, 0.81),
                (_, 0) => (0.22, 0.35),
                (_, 1) => (0.48, 0.59),
                _ => (0.72, 0.84),
            };
            let origin = draw(early, latest);
            let descent = if i == leading {
                draw(0.40, 0.61)
            } else {
                draw(0.15, 0.49)
            };
            // 近位でも後室間溝の方へ戻らず、遠位ほど左室側壁へ開く。
            let turn = (0.08 + (origin - 0.22) * 0.84 + draw(-0.11, 0.13)).max(0.08);
            Lateral {
                early,
                origin,
                latest,
                descent,
                turn,
            }
        });
        // 十字からの開きと、房室溝の左右をどこまで回るか。分枝の抽選順は保つ。
        let weight = super::branching::weight(spec);
        let arc_rad = (arc_rad + weight * draw(-0.30, 0.17)).clamp(0.23, 1.20);
        let tilt = weight * arc_rad * draw(-0.24, 0.54);
        let left_reach_mm = weight * (draw(0.0, 24.0) + 10.0 * (0.6 - arc_rad)).max(0.0);
        Self {
            arc_rad,
            drop,
            tilt,
            left_reach_mm,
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
    /// 同じ起始で開きを変え、それでも短くなるときだけ、隣の枝の
    /// 範囲に入らないように起始も動かす。
    pub fn alternatives(self) -> impl Iterator<Item = Self> {
        let other = [self.latest, (self.early + self.latest) * 0.5, self.early];
        std::iter::once(self)
            .chain(other.map(|origin| Self {
                origin,
                latest: origin,
                ..self
            }))
            .flat_map(|course| {
                [0.0, -0.14, 0.14, -0.28, 0.28, -0.50].map(|delta| Self {
                    turn: (course.turn + delta).clamp(0.06, 0.75),
                    ..course
                })
            })
    }

    pub fn course(self, parent: &TreeBranch, axes: &HeartAxes) -> Option<(Vec3, Vec3, Vec3, f64)> {
        let start = parent
            .points
            .iter()
            .position(|p| p.segment == Some(Segment::S4Av))?;
        let tail = &parent.points[start..];
        // 長い枝ほど十字部から離して出す。房室枝が短ければ次の枝の起始を
        // 追い越さず、下りる距離と径を抑えて第2の後下行枝に見えるのを避ける。
        let length_mm = tail.last()?.from_ostium_mm - tail[0].from_ostium_mm;
        let offset_mm =
            (7.0 + 15.0 * self.descent).clamp(length_mm * self.origin, length_mm * self.latest);
        let i = tail.partition_point(|p| p.from_ostium_mm - tail[0].from_ostium_mm < offset_mm);
        let source = tail.get(i)?;
        let origin = source.position;
        let descent = self.descent.min(0.036 * distance(origin, tail[0].position));
        let caliber = (0.55 + 0.93 * descent).min(1.06);
        let (h, angle, d) = axes.local(origin);
        let crux = axes.local(tail[0].position).1;
        let toward = -crux.signum();
        let separation = toward * libm::atan2(libm::sin(angle - crux), libm::cos(angle - crux));
        // 短い枝が親の房室溝に沿ったまま、次の枝の起始を塞ぐのを防ぐ。
        let turn = self.turn.min(1.15 * descent).max(0.32 - separation);
        let at = |k: f64| {
            // surface_tip が m からさらに p〜m の1.5倍を延長する。
            let t = k / 3.5;
            let hk = h - descent.min((h - 0.12).max(0.08)) * t;
            axes.world(hk, angle + toward * turn * t, d * profile(hk) / profile(h))
        };
        Some((origin, at(1.0), at(2.0), caliber))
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
