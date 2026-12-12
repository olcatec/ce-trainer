//! 冠動脈の木。論文の計測値(Dodge 1988 の位置・1992 の内径)から、中心線と太さと AHA の区域の番号を作る。
//!
//! - 主な枝: 入口部から、表の小区域の点(p・m・d)を通る。左は左主幹部 → 分岐 → 前下行枝・回旋枝、右は右冠動脈。
//! - 側枝: 表の起始(o)を親の中心線につなぎ、p・m を通って、m の先へ延ばす(論文に遠位の点は無い)。
//! - 優位の型で、ある区域と枝・内径の列が変わる(論文の表 5 の定義)。
//! - 論文の区域から AHA の番号への対応は、論文の区域の定義(表 5)から決めた目安。**臨床の監修の前**。
//!
//! 形は表示用(浮動小数)。採点とハッシュには使わない。

use serde::Deserialize;

use super::pose::{HeartPose, multiply};
use sim_common::rng::Rng;

use super::feature::{self, Feature};
use super::tables::{BRANCH_MEDIUM, Row, branch_rows, dominance_column, main_rows};
use super::{collateral, flow, lesion, twigs};
use crate::case::{Lesion, VesselSizes};
use crate::geom::{
    Curve, Vec3, add, add_scaled, cross, distance, dot, length, lerp, perpendicular, scale, sub,
    unit_or,
};
use crate::motion::HeartFrame;
use crate::segment::{Dominance, Segment, Vessel};

#[derive(Clone, Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct TreeSpec {
    pub dominance: Dominance,
    /// 血管ごとの大きさ(100 が標準)
    pub size_pct: VesselSizes,
    /// 蛇行の強さ(0: なし〜100)
    pub tortuosity_pct: u32,
    /// 論文の平均の形からの、人ごとのばらつきの強さ(0: 平均のまま〜100)
    pub variation_pct: u32,
    pub seed: u64,
    /// 病変(症例の形と同じ)
    #[serde(default)]
    pub lesions: Vec<Lesion>,
    /// 細い枝(論文の表に無い小枝)の多さ(0: なし〜100。省くと 60)
    #[serde(default = "default_twigs")]
    pub twigs_pct: u32,
    /// 心臓の大きさと傾き(省くと標準。入口部は、同じ姿勢を当てた大動脈から渡す)
    #[serde(default)]
    pub heart: HeartPose,
}

fn default_twigs() -> u32 {
    60
}

#[derive(Clone, Copy, Debug)]
pub struct TreePoint {
    pub position: Vec3,
    pub radius_mm: f64,
    /// 入口部から中心線に沿った距離(mm)
    pub from_ostium_mm: f64,
    /// AHA の区域(中隔枝など、番号の無い枝は None)
    pub segment: Option<Segment>,
    /// 病変を入れる前の半径(流れの速さに使う)
    pub normal_radius_mm: f64,
    /// 入口部から造影剤が届くまでの時間(ms。流れの量で進む時間。届かなければ無限大)
    pub arrival_ms: f64,
    /// 届く造影剤の濃さ(0〜1。遅い流れでは薄い)
    pub density: f64,
    /// 反対側の冠動脈の造影で、側副血行路から届くまでの時間(ms。届かなければ無限大)と濃さ
    pub cross_arrival_ms: f64,
    pub cross_density: f64,
    /// 安静時の血流の割合(0〜1。病変の先で落ちる。CTO の先は側副血行路から。左室の壁運動に使う)
    pub flow_fraction: f64,
}

#[derive(Clone, Debug)]
pub struct TreeBranch {
    /// 論文の記号(LM・LAD・LCx・RCA・S1・D1・M1・RD など)
    pub name: &'static str,
    pub vessel: Vessel,
    pub points: Vec<TreePoint>,
    /// 親の枝と、親の中でつながる点の番号(入口部から始まる枝は None)
    pub parent: Option<(usize, usize)>,
}

/// 心臓の影と拍動に使う、木に合わせた心臓の向きと大きさ
#[derive(Clone, Copy, Debug)]
pub struct HeartFit {
    pub frame: HeartFrame,
    /// 房室間溝の高さでの、軸から心臓の表面までの距離(mm)
    pub girth_mm: f64,
}

#[derive(Clone, Debug)]
pub struct CoronaryTree {
    pub branches: Vec<TreeBranch>,
    pub heart: HeartFit,
    /// 病変のまわりの、枝ではない形(石灰化・潰瘍・血栓・解離・側副血行路)
    pub features: Vec<Feature>,
}

/// 主な枝の区域: 論文の記号と AHA の番号(左主幹部は前下行枝の枝に含める)
type MainPart = (&'static str, Segment);

/// 側枝: 論文の記号・AHA の番号・親の枝の名前・ある優位の型
struct SideBranch {
    name: &'static str,
    segment: Option<Segment>,
    parent: &'static str,
    present: fn(Dominance) -> bool,
}

const ALWAYS: fn(Dominance) -> bool = |_| true;

const SIDE_BRANCHES: [SideBranch; 15] = [
    SideBranch {
        name: "S1",
        segment: None,
        parent: "LAD",
        present: ALWAYS,
    },
    SideBranch {
        name: "S2",
        segment: None,
        parent: "LAD",
        present: ALWAYS,
    },
    SideBranch {
        name: "S3",
        segment: None,
        parent: "LAD",
        present: ALWAYS,
    },
    SideBranch {
        name: "D1",
        segment: Some(Segment::S9),
        parent: "LAD",
        present: ALWAYS,
    },
    SideBranch {
        name: "D2",
        segment: Some(Segment::S10),
        parent: "LAD",
        present: ALWAYS,
    },
    SideBranch {
        name: "D3",
        segment: Some(Segment::S10),
        parent: "LAD",
        present: ALWAYS,
    },
    SideBranch {
        name: "M1",
        segment: Some(Segment::S12),
        parent: "LCx",
        present: ALWAYS,
    },
    SideBranch {
        name: "M2",
        segment: Some(Segment::S14),
        parent: "LCx",
        present: ALWAYS,
    },
    SideBranch {
        name: "M3",
        segment: Some(Segment::S14),
        parent: "LCx",
        present: ALWAYS,
    },
    // 下壁の枝(論文の表 5): CP は小さい右優位・バランス・左優位、CI はバランス・左優位、CD は左優位だけ
    SideBranch {
        name: "CP",
        segment: Some(Segment::S14),
        parent: "LCx",
        present: |d| d != Dominance::Right,
    },
    SideBranch {
        name: "CI",
        segment: Some(Segment::S14),
        parent: "LCx",
        present: |d| d != Dominance::Right,
    },
    SideBranch {
        name: "CD",
        segment: Some(Segment::S15),
        parent: "LCx",
        present: |d| d == Dominance::Left,
    },
    // RD(後下行枝)は右・小さい右・バランス、RI・RP は右優位(RI は小さい右も)
    SideBranch {
        name: "RD",
        segment: Some(Segment::S4Pd),
        parent: "RCA",
        present: |d| d != Dominance::Left,
    },
    SideBranch {
        name: "RI",
        segment: Some(Segment::S4Av),
        parent: "RCA",
        present: |d| d == Dominance::Right,
    },
    SideBranch {
        name: "RP",
        segment: Some(Segment::S4Av),
        parent: "RCA",
        present: |d| d == Dominance::Right,
    },
];

/// 側枝の始まりを、親の中心から親の半径のこの割合だけ枝の向きへずらす
const START_INSIDE_WALL: f64 = 0.6;
/// 側枝の先の細さ(m の内径に対する割合)と、いちばん細い半径(mm)
const TIP_TAPER: f64 = 0.55;
const MIN_RADIUS_MM: f64 = 0.25;
/// 蛇行の波長(mm)と、強さ 100 のときの振れ(mm)
const TORTUOSITY_WAVES_MM: [f64; 2] = [17.0, 29.0];
const TORTUOSITY_MM: f64 = 1.6;
/// ばらつき 100 のときの、向き(度)と大きさ(割合)の振れ
const VARIATION_ROTATE_DEG: f64 = 8.0;
const VARIATION_SCALE: f64 = 0.07;

/// 人ごとのばらつき: 入口部からの向きを回し、大きさを変える(左右の木で同じ)
struct Variation {
    rotate: [[f64; 3]; 3],
    scale: f64,
}

impl Variation {
    fn new(spec: &TreeSpec, rng: &mut Rng) -> Self {
        let amount = f64::from(spec.variation_pct.min(100)) / 100.0;
        let mut unit = || f64::from(rng.below(20_001)) / 10_000.0 - 1.0;
        let about_z = (unit() * VARIATION_ROTATE_DEG * amount).to_radians();
        let about_x = (unit() * VARIATION_ROTATE_DEG * 0.7 * amount).to_radians();
        let scale = 1.0 + unit() * VARIATION_SCALE * amount;
        let (cz, sz) = (libm::cos(about_z), libm::sin(about_z));
        let (cx, sx) = (libm::cos(about_x), libm::sin(about_x));
        // 先に X 軸(前後に倒す)、次に Z 軸(体の軸のまわり)
        let random = [
            [cz, -sz * cx, sz * sx],
            [sz, cz * cx, -cz * sx],
            [0.0, sx, cx],
        ];
        // 症例の姿勢は、人ごとのばらつきの後に当てる
        let pose: &HeartPose = &spec.heart;
        Variation {
            rotate: multiply(&pose.rotation(), &random),
            scale: scale * pose.scale(),
        }
    }

    fn apply(&self, v: Vec3) -> Vec3 {
        let m = &self.rotate;
        scale(
            [
                m[0][0] * v[0] + m[0][1] * v[1] + m[0][2] * v[2],
                m[1][0] * v[0] + m[1][1] * v[1] + m[1][2] * v[2],
                m[2][0] * v[0] + m[2][1] * v[1] + m[2][2] * v[2],
            ],
            self.scale,
        )
    }
}

/// 中心線の通る点(位置・内径・区域)
struct Control {
    position: Vec3,
    diameter_mm: f64,
    segment: Option<Segment>,
}

struct Context<'a> {
    spec: &'a TreeSpec,
    main: Vec<Row>,
    side: Vec<Row>,
    variation: Variation,
    ostia: [Vec3; 2],
    phases: Vec<[f64; 2]>,
}

impl Context<'_> {
    fn ostium(&self, vessel: Vessel) -> Vec3 {
        self.ostia[if vessel == Vessel::Rca { 1 } else { 0 }]
    }

    /// 表の点の、患者の座標での位置
    fn place(&self, row: &Row) -> Option<Vec3> {
        row.position
            .map(|p| add(self.ostium(row.origin), self.variation.apply(p)))
    }

    fn size(&self, branch: &str) -> f64 {
        let sizes = &self.spec.size_pct;
        let pct = match branch {
            "RCA" | "RD" | "RI" | "RP" => sizes.rca,
            "LCx" | "M1" | "M2" | "M3" | "CP" | "CI" | "CD" => sizes.lcx,
            _ => sizes.lad,
        };
        f64::from(pct.clamp(40, 200)) / 100.0
    }
}

/// 通る点を、1 mm ごとの中心線にする。内径は点の間でなめらかに、区域は点と点の中ほどで切り替える
fn trace(
    context: &mut Context,
    name: &'static str,
    vessel: Vessel,
    controls: &[Control],
    start_mm: f64,
    wiggle: bool,
) -> TreeBranch {
    let positions: Vec<Vec3> = controls.iter().map(|c| c.position).collect();
    let curve = Curve::through(&positions, 1.0);
    let marks: Vec<f64> = positions.iter().map(|&p| curve.nearest(p).0).collect();
    let size = context.size(name);
    let phase = context.phases.pop().unwrap_or([0.0, 0.0]);
    let amount = f64::from(context.spec.tortuosity_pct.min(100)) / 100.0 * TORTUOSITY_MM;
    let points = curve
        .points
        .iter()
        .zip(&curve.along)
        .map(|(&point, &s)| {
            let k = marks
                .iter()
                .rposition(|&m| m <= s)
                .unwrap_or(0)
                .min(controls.len() - 2);
            let span = (marks[k + 1] - marks[k]).max(1e-6);
            let t = ((s - marks[k]) / span).clamp(0.0, 1.0);
            let eased = t * t * (3.0 - 2.0 * t);
            let diameter = controls[k].diameter_mm
                + (controls[k + 1].diameter_mm - controls[k].diameter_mm) * eased;
            let segment = if t < 0.5 {
                controls[k].segment
            } else {
                controls[k + 1].segment
            };
            let mut position = point;
            if wiggle && amount > 0.0 {
                // 蛇行: 中心線に直交する 2 つの向きへ、波長の違う波で振る(始まりの 10 mm は振らない)
                let tangent = curve.tangent(s);
                let u = perpendicular([0.0, 0.0, 1.0], tangent, [1.0, 0.0, 0.0]);
                let v = cross(tangent, u);
                let ramp = (s / 10.0).clamp(0.0, 1.0);
                let tau = core::f64::consts::TAU;
                let a = libm::sin(tau * s / TORTUOSITY_WAVES_MM[0] + phase[0]);
                let b = libm::sin(tau * s / TORTUOSITY_WAVES_MM[1] + phase[1]);
                position = add_scaled(
                    add_scaled(position, u, a * amount * ramp),
                    v,
                    b * amount * ramp,
                );
            }
            let radius_mm = (diameter * 0.5 * size).max(MIN_RADIUS_MM);
            TreePoint {
                position,
                radius_mm,
                from_ostium_mm: start_mm + s,
                segment,
                normal_radius_mm: radius_mm,
                arrival_ms: 0.0,
                density: 1.0,
                cross_arrival_ms: f64::INFINITY,
                cross_density: 0.0,
                flow_fraction: 1.0,
            }
        })
        .collect();
    TreeBranch {
        name,
        vessel,
        points,
        parent: None,
    }
}

/// 主な枝: 始まりの点から、論文の区域の小区域の点を順に通り、最後の点の先(遠位 1/3 の半分)で終わる
fn main_branch(
    context: &mut Context,
    name: &'static str,
    vessel: Vessel,
    start: (Vec3, f64),
    start_offset_mm: f64,
    parts: &[MainPart],
    wiggle: bool,
) -> TreeBranch {
    let column = dominance_column(context.spec.dominance);
    let mut controls = vec![];
    for &(code, segment) in parts {
        for point in ["p", "m", "d"] {
            let Some(row) = context
                .main
                .iter()
                .find(|r| r.segment == code && r.point == point)
            else {
                continue;
            };
            let (Some(position), diameter) = (context.place(row), row.diameter_mm[column]) else {
                continue;
            };
            let diameter = diameter
                .or_else(|| controls.last().map(|c: &Control| c.diameter_mm))
                .unwrap_or(1.0);
            controls.push(Control {
                position,
                diameter_mm: diameter,
                segment: Some(segment),
            });
        }
    }
    // 枝分かれの始まりは、親の壁の少し内側へずらす(継ぎ目で造影剤が二重にならないように)
    let toward = controls.first().map_or([1.0, 0.0, 0.0], |c| {
        unit_or(sub(c.position, start.0), [1.0, 0.0, 0.0])
    });
    let start = (
        add_scaled(start.0, toward, start_offset_mm),
        start.1 + start_offset_mm,
    );
    let first = Control {
        position: start.0,
        diameter_mm: controls.first().map_or(3.0, |c| c.diameter_mm),
        segment: controls.first().and_then(|c| c.segment),
    };
    controls.insert(0, first);
    let n = controls.len();
    let (last, before) = (controls[n - 1].position, controls[n - 2].position);
    controls.push(Control {
        position: add_scaled(last, sub(last, before), 0.5),
        diameter_mm: controls[n - 1].diameter_mm * 0.92,
        segment: controls[n - 1].segment,
    });
    trace(context, name, vessel, &controls, start.1, wiggle)
}

/// 側枝: 起始を親の中心線につなぎ、p・m を通って、m の先(遠位 1/3 の終わりの目安)まで
fn side_branch(
    context: &mut Context,
    branch: &SideBranch,
    parent_index: usize,
    parent: &TreeBranch,
) -> Option<TreeBranch> {
    let row = |point: &str| {
        context
            .side
            .iter()
            .find(|r| r.segment == branch.name && r.point == point)
            .cloned()
    };
    let (o, p, m) = (row("o")?, row("p")?, row("m")?);
    let (o_at, p_at, m_at) = (context.place(&o)?, context.place(&p)?, context.place(&m)?);
    // 親の中心線の、起始にいちばん近い点につなぐ
    let (attach_index, attach) = parent.points.iter().enumerate().min_by(|(_, a), (_, b)| {
        distance(a.position, o_at).total_cmp(&distance(b.position, o_at))
    })?;
    let diameter = |r: &Row| r.diameter_mm[BRANCH_MEDIUM];
    let d_o = diameter(&o)
        .unwrap_or(1.2)
        .min(attach.radius_mm * 2.0 * 0.9);
    let d_p = diameter(&p).unwrap_or(d_o).min(d_o);
    let d_m = diameter(&m).unwrap_or(d_p).min(d_p);
    let tip = add_scaled(m_at, sub(m_at, p_at), 1.5);
    // 始まりは親の中心ではなく、親の壁の少し内側(継ぎ目で造影剤が二重にならないように)
    let inset = attach.radius_mm * START_INSIDE_WALL;
    let toward = unit_or(sub(p_at, attach.position), [1.0, 0.0, 0.0]);
    let start = add_scaled(attach.position, toward, inset);
    let controls = [
        Control {
            position: start,
            diameter_mm: d_o,
            segment: branch.segment,
        },
        Control {
            position: lerp(start, p_at, 0.5),
            diameter_mm: (d_o + d_p) / 2.0,
            segment: branch.segment,
        },
        Control {
            position: p_at,
            diameter_mm: d_p,
            segment: branch.segment,
        },
        Control {
            position: m_at,
            diameter_mm: d_m,
            segment: branch.segment,
        },
        Control {
            position: tip,
            diameter_mm: d_m * TIP_TAPER,
            segment: branch.segment,
        },
    ];
    let mut traced = trace(
        context,
        branch.name,
        parent.vessel,
        &controls,
        attach.from_ostium_mm + inset,
        true,
    );
    traced.parent = Some((parent_index, attach_index));
    Some(traced)
}

/// 房室間溝の点から心臓の向きと大きさを決める(心臓の影と拍動に使う)
fn fit_heart(context: &Context) -> HeartFit {
    let at = |segment: &str, point: &str| {
        context
            .main
            .iter()
            .find(|r| r.segment == segment && r.point == point)
            .and_then(|r| context.place(r))
    };
    let groove: Vec<Vec3> = [
        ("C1", "m"),
        ("C1", "d"),
        ("C2", "p"),
        ("C2", "m"),
        ("C2", "d"),
        ("C3", "p"),
        ("C3", "m"),
        ("R1", "d"),
        ("R2", "p"),
        ("R2", "m"),
        ("R2", "d"),
        ("R3", "p"),
        ("R3", "m"),
    ]
    .iter()
    .filter_map(|&(s, p)| at(s, p))
    .collect();
    let count = groove.len().max(1) as f64;
    let base = scale(
        groove.iter().fold([0.0; 3], |sum, &p| add(sum, p)),
        1.0 / count,
    );
    let apex = at("L4", "p").unwrap_or(add(base, [40.0, -40.0, -40.0]));
    let axis = unit_or(sub(base, apex), [0.0, 0.0, 1.0]);
    let lateral = at("C2", "m").unwrap_or(add(base, [1.0, 0.0, 0.0]));
    let left = perpendicular(sub(lateral, base), axis, [1.0, 0.0, 0.0]);
    let girth = groove
        .iter()
        .map(|&p| {
            let rel = sub(p, base);
            length(sub(rel, scale(axis, dot(rel, axis))))
        })
        .sum::<f64>()
        / count;
    HeartFit {
        frame: HeartFrame {
            apex,
            base,
            left,
            roof: 1.6,
        },
        girth_mm: girth,
    }
}

impl CoronaryTree {
    /// `ostia` は [左の入口部, 右の入口部](患者の座標・mm)
    pub fn build(spec: &TreeSpec, ostia: [Vec3; 2]) -> CoronaryTree {
        let mut rng = Rng::new(spec.seed);
        let variation = Variation::new(spec, &mut rng);
        let phases = (0..32)
            .map(|_| {
                let mut angle = || f64::from(rng.below(6_284)) / 1_000.0;
                [angle(), angle()]
            })
            .collect();
        let mut context = Context {
            spec,
            main: main_rows(),
            side: branch_rows(),
            variation,
            ostia,
            phases,
        };
        let dominance = spec.dominance;
        let mut branches = vec![];
        let lm = main_branch(
            &mut context,
            "LM",
            Vessel::Lca,
            (ostia[0], 0.0),
            0.0,
            &[("LM", Segment::S5)],
            false,
        );
        let fork_point = *lm.points.last().expect("左主幹部の点");
        let fork = (fork_point.position, fork_point.from_ostium_mm);
        let mut lad = main_branch(
            &mut context,
            "LAD",
            Vessel::Lca,
            fork,
            0.0,
            &[
                ("L1", Segment::S6),
                ("L2", Segment::S7),
                ("L3", Segment::S8),
                ("L4", Segment::S8),
            ],
            true,
        );
        // 左主幹部と前下行枝は 1 本の血管として描く(分岐で継ぎ目を作らない)
        let fork_index = lm.points.len() - 1;
        let mut joined = lm.points;
        joined.extend(lad.points.drain(1..));
        lad.points = joined;
        let mut lcx_parts = vec![
            ("C1", Segment::S11),
            ("C2", Segment::S13),
            ("C3", Segment::S13),
        ];
        if dominance != Dominance::Right {
            lcx_parts.push(("C4", Segment::S13));
        }
        let lcx = main_branch(
            &mut context,
            "LCx",
            Vessel::Lca,
            fork,
            fork_point.radius_mm * START_INSIDE_WALL,
            &lcx_parts,
            true,
        );
        let mut rca_parts = vec![
            ("R1", Segment::S1),
            ("R2", Segment::S2),
            ("R3", Segment::S3),
        ];
        if dominance == Dominance::Right {
            rca_parts.push(("R4", Segment::S4Av));
        }
        let rca = main_branch(
            &mut context,
            "RCA",
            Vessel::Rca,
            (ostia[1], 0.0),
            0.0,
            &rca_parts,
            true,
        );
        let mut lcx = lcx;
        lcx.parent = Some((0, fork_index));
        branches.extend([lad, lcx, rca]);
        for side in SIDE_BRANCHES.iter().filter(|b| (b.present)(dominance)) {
            let found = branches.iter().position(|b| b.name == side.parent);
            let made = found.and_then(|p| {
                let parent = branches[p].clone();
                side_branch(&mut context, side, p, &parent)
            });
            if let Some(branch) = made {
                branches.push(branch);
            }
        }
        let heart = fit_heart(&context);
        twigs::grow(&mut branches, &heart, spec.twigs_pct, spec.seed);
        let (marks, mut features) = lesion::apply(&mut branches, &spec.lesions, spec.seed);
        let scale = flow::compute(&mut branches, &marks);
        features.extend(collateral::apply(
            &mut branches,
            &heart,
            &spec.lesions,
            &marks,
            scale,
            spec.seed,
        ));
        feature::settle(&mut features, &branches);
        CoronaryTree {
            heart,
            branches,
            features,
        }
    }

    /// その区域の点がある枝と、点の番号(区域の中ほど)
    pub fn segment_middle(&self, segment: Segment) -> Option<(usize, usize)> {
        segment_middle(&self.branches, segment)
    }
}

/// その区域の点がある枝と、点の番号(区域の中ほど。主な枝の区域を優先する)
pub fn segment_middle(branches: &[TreeBranch], segment: Segment) -> Option<(usize, usize)> {
    let mut found = vec![];
    for (b, branch) in branches.iter().enumerate() {
        for (i, point) in branch.points.iter().enumerate() {
            if point.segment == Some(segment) {
                found.push((b, i));
            }
        }
    }
    // 主な枝の区域を優先し(最初に見つかった枝)、その中ほど
    let branch = found.first()?.0;
    let in_branch: Vec<usize> = found
        .iter()
        .filter(|(b, _)| *b == branch)
        .map(|(_, i)| *i)
        .collect();
    Some((branch, in_branch[in_branch.len() / 2]))
}
