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

use super::clearance::Space;
use super::feature::{self, Feature};
use super::inferior::{self, Lateral, Posterior};
use super::tables::{BRANCH_MEDIUM, Row, branch_rows, dominance_column, main_rows};
use super::twigs::HeartAxes;
use super::{branching, collateral, flow, lesion, tortuosity, twigs, ventricular};
use crate::case::{Lesion, VesselSizes};
use crate::geom::{
    Curve, Vec3, add, add_scaled, distance, dot, length, lerp, perpendicular, scale, sub, unit_or,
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
    /// 走行のゆらぎの強さ(0: 論文の平均の走行のまま〜100。省くと 0)。症例の走行のパターンを変えるときに使う
    #[serde(default)]
    pub course_pct: u32,
    /// 後下行枝(4PD・左優位では #15)が後室間溝を下りる割合(25: 1/4〜100: 心尖まで。省くと 75)
    #[serde(default)]
    pub pd_reach_pct: Option<u32>,
    /// 前下行枝の終わり方(0〜39: 心尖の手前で終わる・40〜59: 心尖まで・60〜100: 下壁の側へ回り込む。省くと 100 = 論文の点まで)
    #[serde(default)]
    pub lad_reach_pct: Option<u32>,
    /// 左主幹部の長さ(100 が論文の平均。40〜200。省くと 100)
    #[serde(default)]
    pub lm_length_pct: Option<u32>,
    /// 枝の局所的な蛇行の強さ(0〜100。省くと全体の蛇行に連動)。側枝・前下行枝の遠位・右冠動脈の近位に使う
    #[serde(default)]
    pub branch_tortuosity_pct: Option<u32>,
    /// 対角枝の数(0〜3。論文の D1〜D3 を順に残す。省くと 3)
    #[serde(default)]
    pub diagonals: Option<u32>,
    /// 教材で指定したとき、D1 は第 1 中隔枝までの #6 から出す。
    #[serde(default)]
    pub proximal_d1: bool,
    /// 鈍縁枝の数(1〜3。M1〜M3 を順に残す。省くと 3)
    #[serde(default)]
    pub marginals: Option<u32>,
    /// 右冠動脈の後側壁枝の数(0〜3。RI・RP・RPL3 を順に残す。右優位だけ。省くと 2)
    #[serde(default)]
    pub posterolaterals: Option<u32>,
    /// 中間枝(左主幹部の分岐から、対角枝と鈍縁枝の間を下りる枝)の有無(0・1。省くと 0)
    #[serde(default)]
    pub ramus: Option<u32>,
    /// 羊飼いの杖型の右冠動脈: 近位(#1)が頭側へ持ち上がってから下りる高さ(mm。0〜20。省くと 0)。
    /// 高い起始の右冠動脈の約 3 割・全体の約 4 %(Saglam 2015)
    #[serde(default)]
    pub rca_crook_mm: Option<u32>,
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
    /// 末梢枝の配置用。病変前の [x, y, z, 半径](mm) と、起始を避ける区間の印(1)。
    /// 病変がない場合と末梢枝を描かない場合は空。
    pub branch_reference: Vec<[f32; 5]>,
    pub heart: HeartFit,
    /// 病変のまわりの、枝ではない形(石灰化・潰瘍・血栓・解離・側副血行路)
    pub features: Vec<Feature>,
    /// 冠動脈(0: 左・1: 右)ごとの、注入を受け入れられる割合(flow::FlowResult)
    pub acceptance: [f64; 2],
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

const SIDE_BRANCHES: [SideBranch; 16] = [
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
    SideBranch {
        name: "RPL3",
        segment: Some(Segment::S4Av),
        parent: "RCA",
        present: |d| d == Dominance::Right,
    },
];

/// 中間枝: 左主幹部の分岐から出る(番号の無い枝。クイズの選択肢には無い)。位置は D1 と M1 の点の間
const RAMUS: SideBranch = SideBranch {
    name: "RM",
    segment: None,
    parent: "LAD",
    present: ALWAYS,
};

/// 枝の数の指定で、この側枝を残すか(D1〜D3・M1〜M3・RI/RP/RPL3 は順に数える)
fn keep_side(spec: &TreeSpec, name: &str) -> bool {
    let order = |prefix: &str| {
        name.strip_prefix(prefix)
            .and_then(|n| n.parse::<u32>().ok())
    };
    if let Some(n) = order("D") {
        return n <= spec.diagonals.unwrap_or(3);
    }
    if let Some(n) = order("M") {
        return n <= spec.marginals.unwrap_or(3).max(1);
    }
    match name {
        "RI" => spec.posterolaterals.unwrap_or(2) >= 1,
        "RP" => spec.posterolaterals.unwrap_or(2) >= 2,
        "RPL3" => spec.posterolaterals.unwrap_or(2) >= 3,
        _ => true,
    }
}

/// 中間枝の表の点(起始は左主幹部の終わり・o・p・m の内径と p・m の位置は D1 と M1 の同じ点の真ん中)
fn ramus_rows(main: &[Row], side: &[Row]) -> Vec<Row> {
    let find = |rows: &[Row], segment: &str, point: &str| {
        rows.iter()
            .find(|r| r.segment == segment && r.point == point)
            .cloned()
    };
    let Some(fork) = find(main, "LM", "d") else {
        return vec![];
    };
    let mut rows = vec![];
    for point in ["o", "p", "m"] {
        let (Some(d), Some(m)) = (find(side, "D1", point), find(side, "M1", point)) else {
            return vec![];
        };
        let position = if point == "o" {
            fork.position
        } else {
            match (d.position, m.position) {
                (Some(a), Some(b)) => Some(lerp(a, b, 0.5)),
                _ => None,
            }
        };
        let diameter_mm = d
            .diameter_mm
            .iter()
            .zip(&m.diameter_mm)
            .map(|(a, b)| a.zip(*b).map(|(a, b)| (a + b) / 2.0))
            .collect();
        rows.push(Row {
            segment: "RM".into(),
            point: point.into(),
            origin: d.origin,
            position,
            diameter_mm,
        });
    }
    rows
}

/// 側枝の始まりを、親の中心から親の半径のこの割合だけ枝の向きへずらす
const START_INSIDE_WALL: f64 = 0.6;
/// 側枝の先の細さ(m の内径に対する割合)と、いちばん細い半径(mm)
const TIP_TAPER: f64 = 0.55;
const MIN_RADIUS_MM: f64 = 0.25;
/// ばらつき 100 のときの、向き(度)と大きさ(割合)の振れ
const VARIATION_ROTATE_DEG: f64 = 8.0;
const VARIATION_SCALE: f64 = 0.07;
/// 走行のゆらぎ 100 のときの、いちばん大きな変位(mm)。論文の点の位置の人ごとの標準偏差(約 5〜17 mm。Dodge 1988 の表 3〜5)の半ばほど
const COURSE_MM: f64 = 12.0;
/// 走行のゆらぎの波の長さ(mm)。長い波なので、近い点は同じ向きに動き、血管は折れない
const COURSE_WAVELENGTH_MM: (f64, f64) = (70.0, 130.0);
/// 入口部の近くは動かさず、この距離(mm)までに全部の強さにする
const COURSE_RAMP_MM: f64 = 50.0;
/// 走行のゆらぎの波の数
const COURSE_WAVES: usize = 4;

/// 走行のゆらぎ: 入口部からの位置に足す、なめらかな変位(長い波の和)。枝の走り方と、枝の出る所が人ごとに変わる
struct Course {
    /// 波ごとの(波の向き × 波数・変位の向き・位相)
    waves: Vec<(Vec3, Vec3, f64)>,
    amount_mm: f64,
}

impl Course {
    /// 種は木のほかの乱数と別にする(ゆらぎ 0 の木は、これまでと同じ形)
    fn new(spec: &TreeSpec) -> Self {
        let amount_mm = f64::from(spec.course_pct.min(100)) / 100.0 * COURSE_MM;
        let mut rng = Rng::new(spec.seed ^ 0x434f_5552_5345);
        let mut unit = || f64::from(rng.below(20_001)) / 10_000.0 - 1.0;
        let direction = |unit: &mut dyn FnMut() -> f64| {
            let v = [unit(), unit(), unit()];
            unit_or(v, [0.0, 0.0, 1.0])
        };
        let waves = (0..COURSE_WAVES)
            .map(|_| {
                let span = COURSE_WAVELENGTH_MM.1 - COURSE_WAVELENGTH_MM.0;
                let wavelength = COURSE_WAVELENGTH_MM.0 + span * (unit() + 1.0) / 2.0;
                let k = scale(direction(&mut unit), core::f64::consts::TAU / wavelength);
                let toward = direction(&mut unit);
                let phase = (unit() + 1.0) * core::f64::consts::PI;
                (k, toward, phase)
            })
            .collect();
        Course { waves, amount_mm }
    }

    fn displacement(&self, v: Vec3) -> Vec3 {
        if self.amount_mm <= 0.0 {
            return [0.0; 3];
        }
        let ramp = (length(v) / COURSE_RAMP_MM).min(1.0);
        let norm = 1.0 / libm::sqrt(self.waves.len() as f64);
        self.waves
            .iter()
            .fold([0.0; 3], |sum, &(k, toward, phase)| {
                let wave = libm::sin(dot(k, v) + phase);
                add_scaled(sum, toward, self.amount_mm * ramp * norm * wave)
            })
    }
}

/// 人ごとのばらつき: 入口部からの向きを回し、大きさを変える(左右の木で同じ)。走行のゆらぎも足す
struct Variation {
    rotate: [[f64; 3]; 3],
    scale: f64,
    course: Course,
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
            course: Course::new(spec),
        }
    }

    fn apply(&self, v: Vec3) -> Vec3 {
        // 走行のゆらぎは論文の座標で足し、向き・大きさ・症例の姿勢はその後に当てる
        let v = add(v, self.course.displacement(v));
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
#[derive(Clone)]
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
    posterior: Posterior,
    first_septal: Option<usize>,
    /// 左主幹部の長さの倍率と、論文の左主幹部の終わり(左の入口部から。表の座標)
    lm_scale: f64,
    lm_end: Vec3,
}

impl Context<'_> {
    fn ostium(&self, vessel: Vessel) -> Vec3 {
        self.ostia[if vessel == Vessel::Rca { 1 } else { 0 }]
    }

    /// 表の点の、患者の座標での位置
    fn place(&self, row: &Row) -> Option<Vec3> {
        row.position.map(|p| {
            let p = self.crook(row, self.left_main(row, p));
            add(self.ostium(row.origin), self.variation.apply(p))
        })
    }

    /// 羊飼いの杖型: 右冠動脈の近位(R1)の点を頭側へ持ち上げる(p・m・d の順に 0.6・1.0・0.45 倍)
    fn crook(&self, row: &Row, p: Vec3) -> Vec3 {
        let height = f64::from(self.spec.rca_crook_mm.unwrap_or(0).min(20));
        if height <= 0.0 || row.segment != "R1" {
            return p;
        }
        let share = match row.point.as_str() {
            "p" => 0.6,
            "m" => 1.0,
            "d" => 0.45,
            _ => 0.0,
        };
        add(p, [0.0, 0.0, height * share])
    }

    /// 左主幹部の長さ: 左主幹部の点は入口部からの距離を伸び縮みさせ、その先の左の木は、分岐が動いた分だけずらす
    fn left_main(&self, row: &Row, p: Vec3) -> Vec3 {
        if row.origin != Vessel::Lca || self.lm_scale == 1.0 {
            p
        } else if row.segment == "LM" {
            scale(p, self.lm_scale)
        } else {
            add_scaled(p, self.lm_end, self.lm_scale - 1.0)
        }
    }

    fn size(&self, branch: &str) -> f64 {
        let sizes = &self.spec.size_pct;
        let pct = match branch {
            "RCA" | "RD" | "RI" | "RP" | "RPL3" => sizes.rca,
            "LCx" | "M1" | "M2" | "M3" | "CP" | "CI" | "CD" => sizes.lcx,
            _ => sizes.lad,
        };
        f64::from(pct.clamp(40, 200)) / 100.0
    }
}

/// 通る点を、1 mm ごとの中心線にする。内径は点の間でなめらかに、区域は点と点の中ほどで切り替える
fn trace(
    context: &Context,
    name: &'static str,
    vessel: Vessel,
    controls: &[Control],
    start_mm: f64,
    phase: Option<[f64; 2]>,
) -> TreeBranch {
    let positions: Vec<Vec3> = controls.iter().map(|c| c.position).collect();
    // #3 から #4AV への移行部と中隔枝の起始部は、制御点の間隔が急に変わる。
    let curve = if matches!(name, "RCA" | "S1" | "S2" | "S3")
        || (context.spec.course_pct > 0
            && matches!(name, "D1" | "D2" | "D3" | "RM" | "M1" | "M2" | "M3"))
    {
        Curve::centripetal(&positions, 1.0)
    } else {
        Curve::through(&positions, 1.0)
    };
    let marks: Vec<f64> = positions.iter().map(|&p| curve.nearest(p).0).collect();
    let size = context.size(name);
    let mut points: Vec<TreePoint> = curve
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
            let radius_mm = (diameter * 0.5 * size).max(MIN_RADIUS_MM);
            TreePoint {
                position: point,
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
    if name == "RCA" {
        branching::right_landmarks(context.spec, &mut points);
    }
    if let Some(phase) = phase {
        tortuosity::apply(context.spec, name, phase, &curve, &mut points);
    }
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
    groove: Option<&HeartAxes>,
) -> TreeBranch {
    let phase = context.phases.pop();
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
    if name == "RCA" {
        round_margin(&mut controls);
    }
    // 右冠動脈の房室枝(R4): 論文の R4 の中・遠位の点は、十字(R4 の近位)から房室弁輪の側・右へ戻り、U 字に折れて見える
    // (実際の #4AV の弧 ÷ 弦は 1.11、自前は 1.84 だった。ARCADE)。十字から先は論文の点を使わず、房室間溝に沿って、
    // 後ろを回って左室の側壁の向き(角度 0)へ延ばす
    if let Some(axes) = groove.filter(|_| parts.last().is_some_and(|p| p.0 == "R4")) {
        while controls.len() > 3 && controls[controls.len() - 2].segment == Some(Segment::S4Av) {
            controls.pop();
        }
        let crux = controls[controls.len() - 1].clone();
        let (hc, ac, dc) = axes.local(crux.position);
        let posterior = &context.posterior;
        let steps = (posterior.arc_rad / GROOVE_STEP_RAD).ceil().max(2.0) as u32;
        for k in 1..=steps {
            let t = f64::from(k) / f64::from(steps);
            let h = hc - posterior.drop * t * t - posterior.tilt * t * (1.0 - t);
            let angle = ac - ac.signum() * posterior.arc_rad * t;
            controls.push(Control {
                position: axes.world(h, angle, dc * twigs::profile(h) / twigs::profile(hc)),
                diameter_mm: crux.diameter_mm * (1.0 - 0.36 * t),
                segment: Some(Segment::S4Av),
            });
        }
        return trace(context, name, vessel, &controls, start.1, phase);
    }
    // 左優位の回旋枝: 論文の C4 は十字の手前で終わり、#15 が後ろの壁を斜めに横切っていた(弧 ÷ 弦 1.9)。
    // 房室間溝に沿って、後室間溝(#15 の m の角度)まで延ばす(#15 はそこから溝を下りる)
    if let Some(axes) =
        groove.filter(|_| name == "LCx" && context.spec.dominance == Dominance::Left)
        && let Some(target) = context
            .side
            .iter()
            .find(|r| r.segment == "CD" && r.point == "m")
            .and_then(|r| context.place(r))
    {
        let last = controls[controls.len() - 1].clone();
        let (hl, al, dl) = axes.local(last.position);
        let (_, at, _) = axes.local(target);
        let mut gap = at - al;
        if gap > core::f64::consts::PI {
            gap -= core::f64::consts::TAU;
        } else if gap < -core::f64::consts::PI {
            gap += core::f64::consts::TAU;
        }
        let steps = (gap.abs() / GROOVE_STEP_RAD).ceil().max(1.0) as u32;
        for k in 1..=steps {
            controls.push(Control {
                position: axes.world(hl, al + gap * f64::from(k) / f64::from(steps), dl),
                diameter_mm: last.diameter_mm * 0.97_f64.powi(k as i32),
                segment: last.segment,
            });
        }
        return trace(context, name, vessel, &controls, start.1, phase);
    }
    let n = controls.len();
    let (last, before) = (controls[n - 1].position, controls[n - 2].position);
    // 右優位でも回旋枝の遠位の長さには幅を持たせる。右の房室枝が長い木では短めにする。
    if let Some(axes) = groove.filter(|_| {
        name == "LCx"
            && context.spec.dominance == Dominance::Right
            && context.posterior.left_reach_mm > 0.0
    }) {
        let (h, a, r) = axes.local(last);
        let turn = libm::sin(a - axes.local(before).1).signum();
        let span = (context.posterior.left_reach_mm / r.max(10.0)).clamp(0.04, 0.52);
        let steps = (span / GROOVE_STEP_RAD).ceil() as u32;
        for i in 1..=steps {
            let t = f64::from(i) / f64::from(steps);
            controls.push(Control {
                position: axes.world(h, a + turn * span * t, r),
                diameter_mm: controls[n - 1].diameter_mm * (1.0 - 0.23 * t),
                segment: controls[n - 1].segment,
            });
        }
        return trace(context, name, vessel, &controls, start.1, phase);
    }
    controls.push(Control {
        position: add_scaled(last, sub(last, before), 0.5),
        diameter_mm: controls[n - 1].diameter_mm * 0.92,
        segment: controls[n - 1].segment,
    });
    trace(context, name, vessel, &controls, start.1, phase)
}

/// 個体差で鋭縁近くの制御点が逆転すると、幹が自分の内腔を横切り、鋭縁枝が出せない。
/// 前後の向きが 110° 以上折り返す箇所だけを、弧長・区域の計算より前に丸める。
fn round_margin(controls: &mut [Control]) {
    let Some(margin) = controls.iter().position(|c| c.segment == Some(Segment::S3)) else {
        return;
    };
    for i in margin.saturating_sub(1).max(2)..=(margin + 1).min(controls.len().saturating_sub(3)) {
        let (a, b, c) = (
            controls[i - 1].position,
            controls[i].position,
            controls[i + 1].position,
        );
        let (u, v) = (sub(b, a), sub(c, b));
        if dot(u, v) < -0.342 * length(u) * length(v) {
            let start = controls[i - 2].position;
            let end = controls[i + 2].position;
            for (j, p) in controls[i - 1..=i + 1].iter_mut().enumerate() {
                let target = lerp(start, end, (j + 1) as f64 * 0.25);
                p.position = lerp(p.position, target, 0.68);
            }
            break;
        }
    }
}

/// 別々に作った左主幹部と前下行枝の接線をそろえる。分岐点と回旋枝の起点は動かさない。
fn join_left_main(points: &mut [TreePoint], fork: usize) {
    let span = 5.min(fork).min(points.len() - fork - 1);
    if span < 2 {
        return;
    }
    let center = points[fork].position;
    let incoming = sub(center, points[fork - 1].position);
    let outgoing = sub(points[fork + 1].position, center);
    let common = unit_or(add(incoming, outgoing), incoming);
    let left = sub(incoming, scale(common, length(incoming)));
    let right = sub(scale(common, length(outgoing)), outgoing);
    // 接線の差を分岐の前後約 5 mm で吸収する。外側の端では補正量とその傾きが 0。
    for i in 1..span {
        let weight = i as f64 * (1.0 - i as f64 / span as f64).powi(2);
        let before = &mut points[fork - i].position;
        *before = add_scaled(*before, left, weight);
        let after = &mut points[fork + i].position;
        *after = add_scaled(*after, right, weight);
    }
}

/// 房室枝(R4)を十字から房室間溝に沿って延ばす 1 歩の角度(rad。最大約 13°)
const GROOVE_STEP_RAD: f64 = 0.22;
/// 側枝の先を、m からどれだけ伸ばすか(p から m までの距離に対する割合。遠位 1/3 の終わりの目安)
const TIP_REACH: f64 = 1.5;
/// 対角枝の先の延ばし方(実際の造影で写る #9 の長さは中央値 35 mm。1.5 では 59 mm と長すぎた。CARDIAG)
const DIAGONAL_TIP_REACH: f64 = 0.7;
/// 側枝の先は、心尖のこの高さ(h)より先へは行かない(心尖を回り込むのは前下行枝だけ)
const SIDE_TIP_MIN_H: f64 = 0.12;
/// 前下行枝の終わり方(Ilia 2001 の型)。0〜39 は心尖の手前で終わる(A 型)、40〜59 は心尖まで(B 型)、
/// 60〜100 は下壁の側へ回り込む(C 型。100 で論文の点まで)
fn trim_lad(lad: &mut TreeBranch, axes: &HeartAxes, pct: u32) {
    let h: Vec<f64> = lad
        .points
        .iter()
        .map(|p| axes.local(p.position).0)
        .collect();
    let Some(apex) = (0..h.len()).min_by(|&a, &b| h[a].total_cmp(&h[b])) else {
        return;
    };
    let v = f64::from(pct.min(100));
    let keep = if v < 40.0 {
        let stop = 0.04 + 0.14 * (1.0 - v / 40.0);
        h.iter().position(|&x| x < stop).unwrap_or(apex)
    } else if v < 60.0 {
        apex + 2
    } else {
        let wrap = (h.len() - apex) as f64;
        apex + 2 + ((wrap - 2.0).max(0.0) * (v - 60.0) / 40.0).round() as usize
    };
    lad.points.truncate(keep.max(4));
}

/// 自由端のある幹は、細枝や病変を置く前に十分な距離を使って細くする。
/// 後下行枝に続く終端は分岐部なので保つ。房室枝は最後の後側壁枝より手前から細る。
fn taper_main(branch: &mut TreeBranch, index: usize, sides: &[TreeBranch]) {
    let Some(end) = branch.points.last() else {
        return;
    };
    let end_mm = end.from_ostium_mm;
    let mut forks = Vec::new();
    for side in sides {
        let Some((parent, at)) = side.parent else {
            continue;
        };
        if parent != index {
            continue;
        }
        if at == branch.points.len() - 1 {
            return; // #15、均衡型の #4PD など、幹の終点から続く枝
        }
        let source = branch.points[at];
        if source.segment == end.segment {
            forks.push((source.from_ostium_mm, side.points[0].radius_mm));
        }
    }
    let last_segment_mm = branch
        .points
        .iter()
        .rev()
        .take_while(|p| p.segment == end.segment)
        .last()
        .map_or(0.0, |p| end_mm - p.from_ostium_mm);
    let span_mm = (12.0 + 15.0 * end.radius_mm).min(0.72 * last_segment_mm);
    if span_mm < 1.0 {
        return;
    }
    // 既に細い枝や短い区域では追加の径変化を抑える。
    let reduction = (end.radius_mm - 0.32)
        .clamp(0.0, span_mm * 0.025)
        .min(0.55 * end.radius_mm);
    // 末梢の分岐が受け持つ流量を半径の3乗で重み付けし、径の減少の一部を
    // 各分岐の下流に分配する。起始より手前では娘枝を収められる太さを残す。
    let start_mm = end_mm - span_mm;
    let smooth = |v: f64| {
        let t = v.clamp(0.0, 1.0);
        t * t * (3.0 - 2.0 * t)
    };
    forks.retain(|&(s, _)| s >= start_mm);
    let weight: f64 = forks.iter().map(|&(_, r)| r.powi(3)).sum();
    for p in branch.points.iter_mut().rev() {
        let t = 1.0 - (end_mm - p.from_ostium_mm) / span_mm;
        if t <= 0.0 {
            break;
        }
        let mut amount = smooth(t);
        let mut floor = MIN_RADIUS_MM;
        if weight > 0.0 {
            let mut downstream = 0.0;
            for &(s, r) in &forks {
                let after = smooth((p.from_ostium_mm - s) / (end_mm - s).clamp(5.0, 10.0));
                downstream += r.powi(3) * after;
                floor = floor.max(r * (1.0 - after));
            }
            amount = 0.65 * amount + 0.35 * downstream / weight;
        }
        p.radius_mm = (p.radius_mm - reduction * amount).max(floor.min(p.radius_mm));
        p.normal_radius_mm = p.radius_mm;
    }
}

/// 側枝の m より先の点(心臓の表面に沿う)。m から先を、心臓の軸のまわりの座標(高さ h・角度)で伸ばし、
/// 軸からの距離は卵形の断面に合わせて細らせる(まっすぐ伸ばすと表面から浮いて、心臓の影が角張る)。
fn surface_tip(axes: &HeartAxes, p_at: Vec3, m_at: Vec3, reach: f64) -> Vec<Vec3> {
    let (hp, ap, _) = axes.local(p_at);
    let (hm, am, dm) = axes.local(m_at);
    let mut turn = am - ap;
    if turn > core::f64::consts::PI {
        turn -= core::f64::consts::TAU;
    } else if turn < -core::f64::consts::PI {
        turn += core::f64::consts::TAU;
    }
    let h = hm + reach * (hm - hp);
    let h_tip = if h < hm {
        h.max(SIDE_TIP_MIN_H.min(hm))
    } else {
        h
    };
    let a_tip = am + reach * turn;
    let along = |t: f64| {
        let h = hm + (h_tip - hm) * t;
        let distance = dm * twigs::profile(h) / twigs::profile(hm).max(0.2);
        axes.world(h, am + (a_tip - am) * t, distance)
    };
    [0.35, 0.7, 1.0].iter().map(|&t| along(t)).collect()
}

/// 側枝: 起始を親の中心線につなぎ、p・m を通って、m の先(遠位 1/3 の終わりの目安)まで心臓の表面に沿う
fn side_branch(
    context: &Context,
    branch: &SideBranch,
    parent_index: usize,
    parent: &TreeBranch,
    axes: &HeartAxes,
    lateral: Option<Lateral>,
    phase: Option<[f64; 2]>,
) -> Option<TreeBranch> {
    // 第3後側壁枝は RP の径の列を使い、長さに応じて補正する。
    let code = if branch.name == "RPL3" {
        "RP"
    } else {
        branch.name
    };
    let row = |point: &str| {
        context
            .side
            .iter()
            .find(|r| r.segment == code && r.point == point)
            .cloned()
    };
    let (o, p, m) = (row("o")?, row("p")?, row("m")?);
    let (mut o_at, mut p_at, mut m_at) =
        (context.place(&o)?, context.place(&p)?, context.place(&m)?);
    let mut caliber = 1.0;
    if let Some(side) = lateral {
        (o_at, p_at, m_at, caliber) = side.course(parent, axes)?;
    }
    // 房室間溝に沿わせた幹に合わせ、後下行枝も十字から後室間溝を下りる。
    // 元の座標に最も近い点を使うと、#4AV の途中で後側壁枝と重なってしまう。
    let crux = match branch.name {
        "RD" => parent
            .points
            .iter()
            .find(|p| p.segment == Some(Segment::S4Av))
            .or_else(|| parent.points.last()),
        "CD" => parent.points.last(),
        _ => None,
    };
    let descending = crux.map(|point| {
        o_at = point.position;
        let (p, m, tips) =
            inferior::descending(axes, o_at, context.spec.pd_reach_pct.unwrap_or(75));
        p_at = p;
        m_at = m;
        tips
    });
    // 親の中心線の、起始にいちばん近い点につなぐ
    let (old_index, _) = parent.points.iter().enumerate().min_by(|(_, a), (_, b)| {
        distance(a.position, o_at).total_cmp(&distance(b.position, o_at))
    })?;
    let mut attach_index = branching::attach(context.spec, branch.name, parent, old_index);
    if let Some(s1) = context.first_septal {
        if branch.name == "D1" && context.spec.proximal_d1 {
            attach_index =
                attach_index.min(s1.saturating_sub(usize::from(context.spec.course_pct > 0) * 3));
        } else if branch.name == "S2" && context.spec.course_pct > 0 {
            attach_index = attach_index.max((s1 + 6).min(parent.points.len() - 1));
        }
    }
    let attach = &parent.points[attach_index];
    let side = branching::Side::new(context.spec, branch.name);
    if let Some(s) = &side {
        p_at = s.control(axes, o_at, attach.position, p_at, false);
        m_at = s.control(axes, o_at, attach.position, m_at, true);
        (p_at, m_at) = branching::forward(attach.position, p_at, m_at);
    }
    let diameter = |r: &Row| {
        let d = r.diameter_mm[BRANCH_MEDIUM]?;
        Some(caliber * side.as_ref().map_or(d, |s| s.diameter(&r.diameter_mm, d)))
    };
    let parent_limit = if lateral.is_some() || crux.is_some() {
        attach.radius_mm * 1.8 / context.size(branch.name)
    } else {
        attach.radius_mm * 1.8
    };
    let d_o = diameter(&o).unwrap_or(1.2).min(parent_limit);
    let d_p = diameter(&p).unwrap_or(d_o).min(d_o);
    let d_m = diameter(&m).unwrap_or(d_p).min(d_p);
    let inset = attach.radius_mm * START_INSIDE_WALL;
    let tips = if let Some(points) = descending {
        points
    } else if branch.segment.is_none() && branch.name.starts_with('S') {
        // 蛇行した前下行枝が p に寄ると、親の壁の直後で中隔枝が折り返す。
        // 中隔に入る深さだけ補い、横方向のずれを保つ。
        let chord = sub(m_at, attach.position);
        let axis = unit_or(chord, [0.0; 3]);
        let advance = dot(sub(p_at, attach.position), axis);
        let minimum = (0.3 * length(chord)).min(inset + 4.0);
        p_at = add_scaled(p_at, axis, (minimum - advance).max(0.0));
        vec![add_scaled(m_at, sub(m_at, p_at), TIP_REACH)]
    } else {
        let reach = if branch.name.starts_with('D') {
            DIAGONAL_TIP_REACH
        } else {
            TIP_REACH
        };
        surface_tip(axes, p_at, m_at, reach)
    };
    // 始まりは親の中心ではなく、親の壁の少し内側(継ぎ目で造影剤が二重にならないように)
    let toward = unit_or(sub(p_at, attach.position), [1.0, 0.0, 0.0]);
    let start = add_scaled(attach.position, toward, inset);
    let mut controls = vec![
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
    ];
    let count = tips.len() as f64;
    controls.extend(tips.iter().enumerate().map(|(k, &position)| Control {
        position,
        diameter_mm: d_m + (d_m * TIP_TAPER - d_m) * (k as f64 + 1.0) / count,
        segment: branch.segment,
    }));
    let mut traced = trace(
        context,
        branch.name,
        parent.vessel,
        &controls,
        attach.from_ostium_mm + inset,
        phase,
    );
    traced.parent = Some((parent_index, attach_index));
    if let Some(s) = &side {
        s.guide(parent, attach_index, &mut traced);
    } else if branch.name == "RD" && context.spec.dominance == Dominance::Right {
        branching::crux(context.spec, parent, attach_index, &mut traced);
    }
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

/// 表の小区域と、実際に側枝をつないだ点のずれを病変・造影・3D の全てで解消する。
/// 分岐点は近位側に含める。第2対角枝がない場合は L2 の終わりを残す。
fn align_segments(branches: &mut [TreeBranch]) {
    let origin = |branch: &str| branches.iter().find(|b| b.name == branch)?.parent;
    let s1 = origin("S1");
    let d2 = origin("D2");
    let m1 = origin("M1");
    let has_posterolateral = origin("CP").is_some();
    if let Some((lad, start)) = s1 {
        let points = &mut branches[lad].points;
        let end = d2
            .filter(|&(parent, i)| parent == lad && i > start)
            .map(|(_, i)| i)
            .or_else(|| points.iter().rposition(|p| p.segment == Some(Segment::S7)));
        if let Some(end) = end.filter(|&i| i > start && i + 1 < points.len()) {
            for (i, p) in points.iter_mut().enumerate() {
                if p.segment != Some(Segment::S5) {
                    p.segment = Some(if i <= start {
                        Segment::S6
                    } else if i <= end {
                        Segment::S7
                    } else {
                        Segment::S8
                    });
                }
            }
        }
    }
    if let Some((lcx, fork)) = m1 {
        for (i, p) in branches[lcx].points.iter_mut().enumerate() {
            p.segment = Some(if i <= fork {
                Segment::S11
            } else {
                Segment::S13
            });
        }
    }
    // 後側壁枝がある木では第2・第3鈍縁枝を #14 の代表にしない。
    if has_posterolateral {
        for b in branches
            .iter_mut()
            .filter(|b| matches!(b.name, "M2" | "M3"))
        {
            for p in &mut b.points {
                p.segment = Some(Segment::S12);
            }
        }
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
        let main = main_rows();
        let lm_end = main
            .iter()
            .filter(|r| r.segment == "LM")
            .filter_map(|r| r.position)
            .max_by(|a, b| length(*a).total_cmp(&length(*b)))
            .unwrap_or([0.0; 3]);
        let lm_scale = f64::from(spec.lm_length_pct.unwrap_or(100).clamp(40, 200)) / 100.0;
        let mut context = Context {
            spec,
            main,
            side: branch_rows(),
            variation,
            ostia,
            phases,
            posterior: Posterior::new(spec),
            first_septal: None,
            lm_scale,
            lm_end,
        };
        let dominance = spec.dominance;
        let mut branches = vec![];
        // 心臓の向きは表の点だけから決まる(枝を作る前に決め、房室間溝と心臓の表面に沿わせるのに使う)
        let heart = fit_heart(&context);
        let axes = HeartAxes::new(&heart);
        let lm = main_branch(
            &mut context,
            "LM",
            Vessel::Lca,
            (ostia[0], 0.0),
            0.0,
            &[("LM", Segment::S5)],
            None,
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
            None,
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
            Some(&axes),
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
            Some(&axes),
        );
        let mut lcx = lcx;
        branching::left_main(spec, &mut lad.points[fork_index..], &mut lcx.points);
        join_left_main(&mut lad.points, fork_index);
        lcx.parent = Some((0, fork_index));
        branches.extend([lad, lcx, rca]);
        // 前下行枝の終わり方は、側枝をつなぐ前に決める(側枝のつなぐ点が切った先に来ないように)
        if let Some(pct) = spec.lad_reach_pct {
            trim_lad(&mut branches[0], &axes, pct);
        }
        let with_ramus = spec.ramus.unwrap_or(0) >= 1;
        if with_ramus {
            let rows = ramus_rows(&context.main, &context.side);
            context.side.extend(rows);
        }
        let ramus = with_ramus.then_some(&RAMUS);
        let mut ci_phase = None;
        for side in SIDE_BRANCHES
            .iter()
            .filter(|b| (b.present)(dominance) && keep_side(spec, b.name))
            .chain(ramus)
        {
            // 第2後側壁枝は CP と後下行枝を配置してから空き範囲を求める。
            // 分岐ごとの揺らぎの割り当ては、後続の CD・RD・RM も含めて維持する。
            if side.name == "CI" {
                ci_phase = context.phases.pop();
                continue;
            }
            let Some(p) = branches.iter().position(|b| b.name == side.parent) else {
                continue;
            };
            let phase = context.phases.last().copied();
            let lateral = context.posterior.lateral(side.name);
            let Some(branch) = side_branch(&context, side, p, &branches[p], &axes, lateral, phase)
            else {
                continue;
            };
            context.phases.pop();
            if side.name == "S1" {
                context.first_septal = branch.parent.map(|(_, i)| i);
            }
            if let (Some(course), Some(origin)) = (lateral, branch.parent) {
                // 先に置いた枝に近すぎるときだけ、蛇行を抑えて別の走行を試す。
                // 後続の枝の乱数列は進めない。
                let parent = branches[p].clone();
                let retry = course.alternatives().filter_map(|alt| {
                    let b = side_branch(&context, side, p, &parent, &axes, Some(alt), None)?;
                    Some((b.parent?, b.points))
                });
                let paths = std::iter::once((origin, branch.points)).chain(retry);
                Space::new(&branches).place_candidates(&mut branches, side.name, paths);
            } else {
                branches.push(branch);
            }
        }
        ventricular::grow(&mut branches, &axes, spec, ci_phase);
        align_segments(&mut branches);
        let (mains, sides) = branches.split_at_mut(3);
        for (index, main) in mains.iter_mut().enumerate() {
            taper_main(main, index, sides);
        }
        twigs::grow(&mut branches, &heart, spec.twigs_pct, spec.seed);
        // 狭窄の偏心や低流量による径の変化で、表示用の小枝の走行が変わらないようにする。
        let mut branch_reference = Vec::new();
        if spec.twigs_pct > 0 && !spec.lesions.is_empty() {
            for point in branches.iter().flat_map(|b| &b.points) {
                let [x, y, z] = point.position.map(|v| v as f32);
                branch_reference.push([x, y, z, point.radius_mm as f32, 0.0]);
            }
        }
        let (marks, mut features) = lesion::apply(&mut branches, &spec.lesions, spec.seed);
        if !branch_reference.is_empty() {
            lesion::protect_origins(&branches, &marks, &spec.lesions, &mut branch_reference);
        }
        let flow = flow::compute(&mut branches, &marks);
        let scale = flow.scale;
        features.extend(collateral::apply(
            &mut branches,
            &heart,
            &spec.lesions,
            &marks,
            scale,
            spec.seed,
        ));
        // 低流量や側副血行で遠位の描画径が変わった後、最終的な内腔に合わせる。
        if !marks.is_empty() {
            inferior::connect_origins(&mut branches);
        }
        feature::settle(&mut features, &branches);
        CoronaryTree {
            heart,
            branches,
            branch_reference,
            features,
            acceptance: flow.acceptance,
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
