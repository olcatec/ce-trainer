//! ベクトルと曲線の道具(mm・f64)。形の計算だけに使い、採点やハッシュには使わない。

use libm::sqrt;

pub type Vec3 = [f64; 3];

pub fn add(a: Vec3, b: Vec3) -> Vec3 {
    [a[0] + b[0], a[1] + b[1], a[2] + b[2]]
}

pub fn sub(a: Vec3, b: Vec3) -> Vec3 {
    [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
}

pub fn scale(a: Vec3, k: f64) -> Vec3 {
    [a[0] * k, a[1] * k, a[2] * k]
}

/// a + b × k
pub fn add_scaled(a: Vec3, b: Vec3, k: f64) -> Vec3 {
    [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k]
}

pub fn dot(a: Vec3, b: Vec3) -> f64 {
    a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
}

pub fn cross(a: Vec3, b: Vec3) -> Vec3 {
    [
        a[1] * b[2] - a[2] * b[1],
        a[2] * b[0] - a[0] * b[2],
        a[0] * b[1] - a[1] * b[0],
    ]
}

pub fn length(a: Vec3) -> f64 {
    sqrt(dot(a, a))
}

pub fn distance(a: Vec3, b: Vec3) -> f64 {
    length(sub(a, b))
}

/// 単位ベクトル。長さがほぼ 0 なら `fallback`
pub fn unit_or(a: Vec3, fallback: Vec3) -> Vec3 {
    let len = length(a);
    if len < 1e-9 {
        fallback
    } else {
        scale(a, 1.0 / len)
    }
}

/// `v` から、単位ベクトル `axis` の向きの成分を除いて、単位ベクトルにする(axis に直交する向き)
pub fn perpendicular(v: Vec3, axis: Vec3, fallback: Vec3) -> Vec3 {
    unit_or(add_scaled(v, axis, -dot(v, axis)), fallback)
}

pub fn lerp(a: Vec3, b: Vec3, t: f64) -> Vec3 {
    add_scaled(a, sub(b, a), t)
}

pub fn smoothstep(edge0: f64, edge1: f64, x: f64) -> f64 {
    let t = ((x - edge0) / (edge1 - edge0)).clamp(0.0, 1.0);
    t * t * (3.0 - 2.0 * t)
}

/// 通る点をなめらかにつなぎ(Catmull-Rom)、`step_mm` ごとの点に取り直した曲線
#[derive(Clone, Debug)]
pub struct Curve {
    pub points: Vec<Vec3>,
    /// 最初の点からの道のり(mm)
    pub along: Vec<f64>,
}

impl Curve {
    pub fn through(control: &[Vec3], step_mm: f64) -> Self {
        Self::spline(control, step_mm, false)
    }

    /// 点間隔の差が大きい中心線用。隣り合う点の距離の平方根を節点の間隔にする。
    pub(crate) fn centripetal(control: &[Vec3], step_mm: f64) -> Self {
        Self::spline(control, step_mm, true)
    }

    fn spline(control: &[Vec3], step_mm: f64, centripetal: bool) -> Self {
        let mut fine: Vec<Vec3> = Vec::new();
        let n = control.len();
        if n < 2 {
            return Curve {
                points: control.to_vec(),
                along: vec![0.0; n],
            };
        }
        for i in 0..n - 1 {
            let p0 = control[i.saturating_sub(1)];
            let p1 = control[i];
            let p2 = control[i + 1];
            let p3 = control[(i + 2).min(n - 1)];
            let (p0, p3) = if centripetal {
                // 既存の補間式の接線 (p2 - p0) / 2 と (p3 - p1) / 2 を置き換える。
                let handle = |a, b, c| {
                    let prev = libm::sqrt(distance(a, b));
                    let span = libm::sqrt(distance(b, c));
                    if prev < 1e-9 || span < 1e-9 {
                        return b;
                    }
                    let tangent = lerp(
                        scale(sub(b, a), span / prev),
                        sub(c, b),
                        prev / (prev + span),
                    );
                    add_scaled(c, tangent, -2.0)
                };
                (handle(p0, p1, p2), handle(p3, p2, p1))
            } else {
                (p0, p3)
            };
            // 区間の長さに合わせて細かく刻む(後で等間隔に取り直す)
            let pieces = (distance(p1, p2) / 0.25).ceil().max(4.0) as usize;
            for k in 0..pieces {
                fine.push(catmull_rom(p0, p1, p2, p3, k as f64 / pieces as f64));
            }
        }
        fine.push(control[n - 1]);
        resample(&fine, step_mm)
    }

    pub fn total(&self) -> f64 {
        self.along.last().copied().unwrap_or(0.0)
    }

    /// 道のり `s`(mm)の位置
    pub fn at(&self, s: f64) -> Vec3 {
        let s = s.clamp(0.0, self.total());
        let i = match self.along.iter().position(|&a| a >= s) {
            Some(0) | None => return self.points[if s <= 0.0 { 0 } else { self.points.len() - 1 }],
            Some(i) => i,
        };
        let span = self.along[i] - self.along[i - 1];
        let t = if span > 1e-12 {
            (s - self.along[i - 1]) / span
        } else {
            0.0
        };
        lerp(self.points[i - 1], self.points[i], t)
    }

    /// 道のり `s` の進む向き(単位ベクトル)
    pub fn tangent(&self, s: f64) -> Vec3 {
        let d = 1.0;
        unit_or(sub(self.at(s + d), self.at(s - d)), [0.0, 0.0, 1.0])
    }

    /// 道のり `s` の曲がりの外側の向き(曲率の中心と逆)。まっすぐな所では None
    pub fn outward(&self, s: f64) -> Option<Vec3> {
        let d = 6.0;
        let bend = sub(add(self.at(s + d), self.at(s - d)), scale(self.at(s), 2.0));
        if length(bend) < 0.05 {
            return None;
        }
        Some(perpendicular(
            scale(bend, -1.0),
            self.tangent(s),
            [1.0, 0.0, 0.0],
        ))
    }

    /// `point` にいちばん近い点の道のりと距離
    pub fn nearest(&self, point: Vec3) -> (f64, f64) {
        let mut best = (0.0, f64::MAX);
        for (p, &s) in self.points.iter().zip(&self.along) {
            let d = distance(*p, point);
            if d < best.1 {
                best = (s, d);
            }
        }
        best
    }
}

fn catmull_rom(p0: Vec3, p1: Vec3, p2: Vec3, p3: Vec3, t: f64) -> Vec3 {
    let t2 = t * t;
    let t3 = t2 * t;
    let mut out = [0.0; 3];
    for k in 0..3 {
        out[k] = 0.5
            * (2.0 * p1[k]
                + (p2[k] - p0[k]) * t
                + (2.0 * p0[k] - 5.0 * p1[k] + 4.0 * p2[k] - p3[k]) * t2
                + (3.0 * p1[k] - p0[k] - 3.0 * p2[k] + p3[k]) * t3);
    }
    out
}

/// 折れ線を、道のりで `step_mm` ごとの点に取り直す(最後の点は必ず入れる)
pub fn resample(points: &[Vec3], step_mm: f64) -> Curve {
    let mut along = vec![0.0; points.len()];
    for i in 1..points.len() {
        along[i] = along[i - 1] + distance(points[i - 1], points[i]);
    }
    let raw = Curve {
        points: points.to_vec(),
        along,
    };
    let total = raw.total();
    let count = (total / step_mm).round().max(1.0) as usize;
    let mut out = Vec::with_capacity(count + 1);
    let mut out_along = Vec::with_capacity(count + 1);
    for i in 0..=count {
        let s = total * i as f64 / count as f64;
        out.push(raw.at(s));
        out_along.push(s);
    }
    Curve {
        points: out,
        along: out_along,
    }
}

/// 折れ線の角を、決まった半径の円弧で丸めた道筋(カテーテルの「まっすぐな部分+曲がり」)。
///
/// `vertices` は (通る角, 曲がりの半径 mm)。最初と最後の点は必ず通る。隣の角との間が足りなければ、
/// その角の半径を小さくする(隣り合う角は、間の線分を半分ずつ使う)。`step_mm` ごとの点に取り直して返す。
pub fn fillet_path(vertices: &[(Vec3, f64)], step_mm: f64) -> Curve {
    let n = vertices.len();
    let mut fine: Vec<Vec3> = Vec::new();
    if n == 0 {
        return Curve {
            points: Vec::new(),
            along: Vec::new(),
        };
    }
    fine.push(vertices[0].0);
    for i in 1..n.saturating_sub(1) {
        let (corner, radius) = vertices[i];
        let before = sub(corner, vertices[i - 1].0);
        let after = sub(vertices[i + 1].0, corner);
        let (len_in, len_out) = (length(before), length(after));
        if len_in < 1e-6 || len_out < 1e-6 {
            continue;
        }
        let d_in = scale(before, 1.0 / len_in);
        let d_out = scale(after, 1.0 / len_out);
        let cos_turn = dot(d_in, d_out).clamp(-1.0, 1.0);
        let turn = libm::acos(cos_turn);
        // 曲がりの内側の向き(d_in に直交)
        let inward = add_scaled(d_out, d_in, -cos_turn);
        if turn < 1e-3 || length(inward) < 1e-9 {
            fine.push(corner);
            continue;
        }
        let inward = unit_or(inward, d_out);
        let room_in = if i == 1 { len_in } else { len_in / 2.0 };
        let room_out = if i == n - 2 { len_out } else { len_out / 2.0 };
        let half_tan = libm::tan(turn / 2.0);
        let tangent_len = (radius * half_tan).min(room_in).min(room_out);
        let r = tangent_len / half_tan;
        let start = add_scaled(corner, d_in, -tangent_len);
        let center = add_scaled(start, inward, r);
        let pieces = ((r * turn) / 0.25).ceil().max(2.0) as usize;
        for k in 0..=pieces {
            let a = turn * k as f64 / pieces as f64;
            let on_arc = add_scaled(center, inward, -r * libm::cos(a));
            fine.push(add_scaled(on_arc, d_in, r * libm::sin(a)));
        }
    }
    if n > 1 {
        fine.push(vertices[n - 1].0);
    }
    resample(&fine, step_mm)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_curve_passes_through_its_control_points_at_even_steps() {
        let control = [
            [0.0, 0.0, 0.0],
            [10.0, 0.0, 0.0],
            [10.0, 10.0, 0.0],
            [20.0, 10.0, 5.0],
        ];
        let curve = Curve::through(&control, 1.0);
        // 1 mm ごとに取り直すので、通る点からいちばん近い点までは最大で半歩
        for point in control {
            assert!(curve.nearest(point).1 < 0.55);
        }
        let steps: Vec<f64> = curve.along.windows(2).map(|w| w[1] - w[0]).collect();
        assert!(
            steps
                .iter()
                .all(|&s| (s - steps[0]).abs() < 1e-6 && s > 0.8 && s < 1.2)
        );
        assert!((curve.total() - *curve.along.last().unwrap()).abs() < 1e-12);
    }

    #[test]
    fn centripetal_curve_keeps_advancing_across_unequal_spans() {
        // #3 の長い区間のすぐ先に #4AV の短い区間が続く場合。
        let points = [
            [0.0, 0.0, 0.0],
            [39.0, 0.0, 0.0],
            [41.0, 0.5, 0.0],
            [44.0, 2.0, 0.0],
        ];
        let curve = Curve::centripetal(&points, 0.25);
        assert!(curve.points.windows(2).all(|w| w[0][0] < w[1][0]));
        for point in points {
            assert!(curve.nearest(point).1 < 0.15);
        }
        let repeated = Curve::centripetal(&[points[0], points[1], points[1], points[2]], 1.0);
        assert!(repeated.points.iter().flatten().all(|x| x.is_finite()));
    }

    #[test]
    fn outward_points_away_from_the_centre_of_a_bend() {
        // 原点を中心にした半径 30 の四分円
        let control: Vec<Vec3> = (0..=9)
            .map(|i| {
                let a = f64::from(i) * 10.0_f64.to_radians();
                [30.0 * a.cos(), 30.0 * a.sin(), 0.0]
            })
            .collect();
        let curve = Curve::through(&control, 1.0);
        let s = curve.total() / 2.0;
        let out = curve.outward(s).expect("曲がっている");
        let radial = unit_or(curve.at(s), [1.0, 0.0, 0.0]);
        assert!(dot(out, radial) > 0.95);
        let straight = Curve::through(&[[0.0, 0.0, 0.0], [50.0, 0.0, 0.0], [100.0, 0.0, 0.0]], 1.0);
        assert!(straight.outward(50.0).is_none());
    }

    #[test]
    fn a_fillet_keeps_the_ends_and_the_bend_radius() {
        // 直角の角を半径 8 で丸める
        let path = fillet_path(
            &[
                ([0.0, 0.0, 0.0], 0.0),
                ([30.0, 0.0, 0.0], 8.0),
                ([30.0, 30.0, 0.0], 0.0),
            ],
            1.0,
        );
        assert!(distance(path.points[0], [0.0, 0.0, 0.0]) < 1e-9);
        assert!(distance(*path.points.last().unwrap(), [30.0, 30.0, 0.0]) < 1e-9);
        // 道のり = 22 + 22 + 円弧(8 × π/2)
        assert!((path.total() - (44.0 + 4.0 * core::f64::consts::PI)).abs() < 0.05);
        // 角は通らず、内側へ 8 × (√2 − 1) だけ離れる
        let gap = path.nearest([30.0, 0.0, 0.0]).1;
        assert!((gap - 8.0 * (2.0_f64.sqrt() - 1.0)).abs() < 0.3, "{gap}");
        // 線分が短ければ、半径を小さくして収める
        let tight = fillet_path(
            &[
                ([0.0, 0.0, 0.0], 0.0),
                ([4.0, 0.0, 0.0], 50.0),
                ([4.0, 40.0, 0.0], 0.0),
            ],
            1.0,
        );
        assert!(
            tight
                .points
                .iter()
                .all(|p| p[0] <= 4.0 + 1e-9 && p[1] >= -1e-9)
        );
    }

    #[test]
    fn perpendicular_removes_the_axis_component() {
        let p = perpendicular([1.0, 2.0, 3.0], [0.0, 0.0, 1.0], [1.0, 0.0, 0.0]);
        assert!(p[2].abs() < 1e-12 && (length(p) - 1.0).abs() < 1e-12);
    }
}
