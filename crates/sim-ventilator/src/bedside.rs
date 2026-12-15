//! 機器の外の操作(docs/models/ventilator.md「機器の外の操作」): 気管吸引・聴診・胸の動き・点検・直す・報告・
//! 100 % 酸素(`o2_boost`)・始業点検の Y ピースをふさぐ・回路を外す。
//!
//! - 時間のかかる操作(吸引・診察・点検・直す)は、同時に 1 つだけ。結果は終わった刻みに出す(`BedsideResult`)。
//!   画面は `view.bedside` の `done_tick` まで早送りする。
//! - 結果は、行った診察・点検で分かることだけ。出来事の種類(隠れた原因の名前)は、結果にも画面にも出さない。
//! - かかる時間・判定の閾値はすべて【独自】。

use serde::{Deserialize, Serialize};

use crate::hash::Fnv;
use crate::scenario::{Side, Site};

/// 気管吸引にかかる時間(ms)。準備 10 秒 → 回路を外す 15 秒(痰を取る)→ つないで片付け 15 秒
pub const SUCTION_MS: u64 = 40_000;
/// 気管吸引で回路を外す時刻・つなぐ時刻(操作の始まりから。ms)
pub const SUCTION_OPEN_AT_MS: u64 = 10_000;
pub const SUCTION_CLOSE_AT_MS: u64 = 25_000;
/// 聴診・胸の動きを見るのにかかる時間(ms)
pub const AUSCULTATION_MS: u64 = 20_000;
pub const CHEST_MOTION_MS: u64 = 10_000;
/// 100 % 酸素の長さ(ms)
pub const O2_BOOST_MS: u64 = 120_000;
/// 呼吸音・胸の動きの判定: 区画の吸気の量の取り分 ÷ 区画の取り分 `w` が、これ未満なら「聞こえない・動かない」(千分率)
pub const ABSENT_BELOW_PERMIL: i64 = 100;
/// 同じく、これ未満なら「弱い・小さい」(千分率)
pub const DIMINISHED_BELOW_PERMIL: i64 = 600;
/// 平均の吸気の流量(mL/min)がこれ未満なら、左右とも聞こえない・動かない
pub const NO_AIRFLOW_BELOW_MLPM: i64 = 1000;
/// 喘鳴: 呼気の気道抵抗(区画の並列)がこれ以上(cmH2O/(L/s))
pub const WHEEZE_REX_CPLS: f64 = 15.0;
/// 気管の偏り: 胸腔内圧の上がり(気胸の側 − 反対側)がこれ以上(cmH2O)なら、反対側へ偏る
pub const TRACHEA_SHIFT_CMH2O: f64 = 2.0;
/// 気胸の側の呼吸音・胸の動き: その側の胸腔の空気 `Vpx_i ÷ (w_i × FRC)` がこれ以上(千分率)なら「弱い・小さい」
pub const PNEUMOTHORAX_DIMINISHED_PERMIL: i64 = 150;
/// 同じく、これ以上なら呼吸音は「聞こえない」(胸の動きは、膨らんだまま「小さい」にとどめる)
pub const PNEUMOTHORAX_ABSENT_PERMIL: i64 = 500;

/// 胸腔の空気による呼吸音の段階(0 ふつう・1 弱い・2 無い)。`air_permil` は `Vpx_i ÷ (w_i × FRC)`(千分率)
pub fn pneumothorax_sound_grade(air_permil: i64) -> u8 {
    if air_permil >= PNEUMOTHORAX_ABSENT_PERMIL {
        2
    } else if air_permil >= PNEUMOTHORAX_DIMINISHED_PERMIL {
        1
    } else {
        0
    }
}

/// 胸腔の空気による胸の動きの段階。気胸の側は膨らんだまま動きが小さいので、「小さい」までにする
pub fn pneumothorax_motion_grade(air_permil: i64) -> u8 {
    pneumothorax_sound_grade(air_permil).min(1)
}

/// 点検・直すのにかかる時間(ms)
pub fn site_ms(site: Site) -> u64 {
    match site {
        Site::InspLimb | Site::ExpLimb | Site::WaterTrap | Site::YPiece | Site::Mask => 10_000,
        Site::Humidifier | Site::ExpFilter | Site::TubeDepth | Site::GasSupply => 15_000,
        Site::CuffPilot => 20_000,
    }
}

/// 診察の種類
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Exam {
    /// 聴診(20 秒)
    Auscultation,
    /// 胸の動きを見る(10 秒)
    ChestMotion,
}

/// 報告する内容(見分けた原因)。正しいかは、終えた後の解説でだけ分かる
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Finding {
    TensionPneumothorax,
    MainstemIntubation,
    Secretions,
    Bronchospasm,
    CuffLeak,
    CircuitLeak,
    Disconnection,
    CircuitWater,
    HmeClog,
    FilterClog,
    /// マスクのずれ(NPPV)
    MaskLeak,
}

impl Finding {
    /// 出来事の種類の名前(`Change::name`)と同じ
    pub fn name(self) -> &'static str {
        match self {
            Finding::TensionPneumothorax => "tension_pneumothorax",
            Finding::MainstemIntubation => "mainstem_intubation",
            Finding::Secretions => "secretions",
            Finding::Bronchospasm => "bronchospasm",
            Finding::CuffLeak => "cuff_leak",
            Finding::CircuitLeak => "circuit_leak",
            Finding::Disconnection => "disconnection",
            Finding::CircuitWater => "circuit_water",
            Finding::HmeClog => "hme_clog",
            Finding::FilterClog => "filter_clog",
            Finding::MaskLeak => "mask_leak",
        }
    }

    fn code(self) -> u64 {
        match self {
            Finding::TensionPneumothorax => 1,
            Finding::MainstemIntubation => 2,
            Finding::Secretions => 3,
            Finding::Bronchospasm => 4,
            Finding::CuffLeak => 5,
            Finding::CircuitLeak => 6,
            Finding::Disconnection => 7,
            Finding::CircuitWater => 8,
            Finding::HmeClog => 9,
            Finding::FilterClog => 10,
            Finding::MaskLeak => 11,
        }
    }
}

/// 行った操作(指標の記録と、進んでいる操作の表示)
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(tag = "type", rename_all = "snake_case")]
pub enum Action {
    Suction,
    Examine { exam: Exam },
    Inspect { site: Site },
    Fix { site: Site },
    Report,
    O2Boost { on: bool },
    OccludeY { occluded: bool },
    SetCircuit { connected: bool },
}

impl Action {
    fn code(self) -> u64 {
        match self {
            Action::Suction => 1,
            Action::Examine { exam } => 10 + exam as u64,
            Action::Inspect { site } => 100 + site.code(),
            Action::Fix { site } => 200 + site.code(),
            Action::Report => 300,
            Action::O2Boost { on } => 310 + u64::from(on),
            Action::OccludeY { occluded } => 320 + u64::from(occluded),
            Action::SetCircuit { connected } => 330 + u64::from(connected),
        }
    }

    /// かかる時間(ms)。すぐ終わる操作は 0
    pub fn duration_ms(self) -> u64 {
        match self {
            Action::Suction => SUCTION_MS,
            Action::Examine {
                exam: Exam::Auscultation,
            } => AUSCULTATION_MS,
            Action::Examine {
                exam: Exam::ChestMotion,
            } => CHEST_MOTION_MS,
            Action::Inspect { site } | Action::Fix { site } => site_ms(site),
            _ => 0,
        }
    }
}

/// 呼吸音
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum BreathSound {
    Normal,
    Diminished,
    Absent,
}

/// 副雑音
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum AddedSound {
    None,
    Wheeze,
    CoarseCrackles,
}

/// 胸の動き
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum Motion {
    Normal,
    Reduced,
    Absent,
}

/// 気管の位置
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum Trachea {
    Midline,
    DeviatedLeft,
    DeviatedRight,
}

/// 点検した箇所の状態
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum Status {
    /// 異常なし
    Normal,
    /// 接続がゆるい
    Loose,
    /// 水がたまっている
    Water,
    /// (ウォータートラップの)水がいっぱい
    WaterFull,
    /// 目詰まり(人工鼻・呼気の側のフィルター)
    Clogged,
    /// 加温加湿器の回路に人工鼻が付いている(併用。人工鼻が水を吸って重い)
    HmeOnHeated,
    /// 加温加湿器が呼気の枝に付いている(吸気・呼気の誤接続)
    Misconnected,
    /// 非常用でない(白い)コンセントにつながっている(停電で、バッテリーで動いている)
    NonEmergencyOutlet,
    /// 外れている
    Open,
    /// (マスクが)ずれている
    Displaced,
    /// 値を読む箇所(カフ圧・チューブの深さ)。値は `value`
    Value,
}

/// 吸引で引けた痰
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum SuctionYield {
    None,
    Moderate,
}

/// 時間のかかる操作の結果
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(tag = "type", rename_all = "snake_case")]
pub enum BedsideResult {
    Suction {
        tick: u64,
        secretion: SuctionYield,
    },
    Auscultation {
        tick: u64,
        right: BreathSound,
        left: BreathSound,
        added: AddedSound,
    },
    ChestMotion {
        tick: u64,
        right: Motion,
        left: Motion,
        trachea: Trachea,
    },
    Inspect {
        tick: u64,
        site: Site,
        status: Status,
        /// 読んだ値: カフ圧(0.01 cmH2O)・口角での深さ(mm)
        value: Option<i32>,
        /// 比べる値: チューブの深さの、症例の始めの値(mm)
        reference: Option<i32>,
    },
    Fix {
        tick: u64,
        site: Site,
        /// 直して変わったものがあった
        changed: bool,
    },
}

/// 進んでいる操作
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Running {
    pub action: Action,
    /// 始めた刻み・終わる刻み(通しの刻み)
    pub start_clock: u64,
    pub done_clock: u64,
    /// 区画ごとの、肺へ入った流量の合計(mL/min × ms。診察の判定に使う)
    pub inflow_mlpm_ms: [i64; 2],
}

/// 画面に出す、進んでいる操作
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
pub struct BedsideProgress {
    pub action: Action,
    pub started_tick: u64,
    pub done_tick: u64,
}

/// 行った操作の記録(外に見せる刻み)
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
pub struct ActionRecord {
    pub tick: u64,
    /// 結果が出た刻み。すぐ終わる操作は `tick` と同じ。終える前に終わらなかった操作は無い
    pub done_tick: Option<u64>,
    pub action: Action,
}

/// 報告の記録
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
pub struct ReportRecord {
    pub tick: u64,
    pub finding: Finding,
    pub side: Option<Side>,
}

/// 機器の外の操作の指標(行った操作の生の値。点は付けない)
#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
pub struct BedsideMetrics {
    /// 行った操作の一覧(時刻の順)
    pub actions: Vec<ActionRecord>,
    pub suctions: u32,
    /// 吸引で回路を外していた時間の合計(ms)
    pub suction_open_ms: u64,
    pub auscultations: u32,
    pub chest_motion_exams: u32,
    pub inspections: u32,
    pub fixes: u32,
    pub reports: u32,
    pub o2_boosts: u32,
    /// 吸引で外している間に鳴り始めたアラームの回数と、その鳴っていた時間(ms)。アラームの指標の回数には入れない
    pub suction_alarm_count: u32,
    pub suction_alarm_ms: u64,
}

/// 機器の外の操作の状態
#[derive(Clone, Debug, Default)]
pub struct Bedside {
    pub running: Option<Running>,
    /// 出た結果(時刻の順)。画面に出す
    pub results: Vec<BedsideResult>,
    pub actions: Vec<ActionRecord>,
    pub reports: Vec<ReportRecord>,
    /// 100 % 酸素の終わる刻み(通しの刻み)
    pub o2_boost_until: Option<u64>,
    /// 始業点検: Y ピースをふさいでいる・回路を外している
    pub y_occluded: bool,
    pub circuit_open: bool,
    pub suction_open_ms: u64,
}

impl Bedside {
    /// 吸引で、いま回路を外している
    pub fn suction_open(&self, clock: u64) -> bool {
        self.running.is_some_and(|running| {
            running.action == Action::Suction
                && (running.start_clock + SUCTION_OPEN_AT_MS
                    ..running.start_clock + SUCTION_CLOSE_AT_MS)
                    .contains(&clock)
        })
    }

    /// 吸引中の印を付ける窓: 回路を外した時から、吸引の操作の終わりまで
    pub fn in_suction_window(&self, clock: u64) -> bool {
        self.running.is_some_and(|running| {
            running.action == Action::Suction
                && clock >= running.start_clock + SUCTION_OPEN_AT_MS
                && clock <= running.done_clock
        })
    }

    /// 100 % 酸素の残り(ms)
    pub fn o2_boost_left_ms(&self, clock: u64) -> Option<u64> {
        self.o2_boost_until
            .filter(|&until| until > clock)
            .map(|until| until - clock)
    }

    /// 記録に操作を足す
    pub fn record(&mut self, tick: u64, action: Action) {
        let done_tick = (action.duration_ms() == 0).then_some(tick);
        self.actions.push(ActionRecord {
            tick,
            done_tick,
            action,
        });
    }

    /// 進んでいる操作が終わった。記録に結果の刻みを入れる
    pub fn complete(&mut self, tick: u64, result: BedsideResult) {
        if let Some(record) = self
            .actions
            .iter_mut()
            .rev()
            .find(|record| record.done_tick.is_none())
        {
            record.done_tick = Some(tick);
        }
        self.running = None;
        self.results.push(result);
    }

    pub fn metrics(&self, suction_alarm_count: u32, suction_alarm_ms: u64) -> BedsideMetrics {
        let count = |pred: &dyn Fn(Action) -> bool| {
            u32::try_from(self.actions.iter().filter(|r| pred(r.action)).count())
                .unwrap_or(u32::MAX)
        };
        BedsideMetrics {
            actions: self.actions.clone(),
            suctions: count(&|a| a == Action::Suction),
            suction_open_ms: self.suction_open_ms,
            auscultations: count(&|a| {
                a == Action::Examine {
                    exam: Exam::Auscultation,
                }
            }),
            chest_motion_exams: count(&|a| {
                a == Action::Examine {
                    exam: Exam::ChestMotion,
                }
            }),
            inspections: count(&|a| matches!(a, Action::Inspect { .. })),
            fixes: count(&|a| matches!(a, Action::Fix { .. })),
            reports: count(&|a| a == Action::Report),
            o2_boosts: count(&|a| a == Action::O2Boost { on: true }),
            suction_alarm_count,
            suction_alarm_ms,
        }
    }

    pub fn hash_into(&self, h: &mut Fnv) {
        h.write_bool(self.running.is_some());
        if let Some(running) = self.running {
            h.write_u64(running.action.code());
            h.write_u64(running.start_clock);
            h.write_u64(running.done_clock);
            for value in running.inflow_mlpm_ms {
                h.write_u64(value as u64);
            }
        }
        h.write_u64(self.results.len() as u64);
        h.write_u64(self.actions.len() as u64);
        for record in &self.actions {
            h.write_u64(record.tick);
            h.write_opt(record.done_tick);
            h.write_u64(record.action.code());
        }
        h.write_u64(self.reports.len() as u64);
        for report in &self.reports {
            h.write_u64(report.tick);
            h.write_u64(report.finding.code());
            h.write_opt(report.side.map(|side| side.index() as u64 + 1));
        }
        h.write_opt(self.o2_boost_until);
        h.write_bool(self.y_occluded);
        h.write_bool(self.circuit_open);
        h.write_u64(self.suction_open_ms);
    }
}

/// 区画の吸気の量の取り分から、呼吸音(聴診)と胸の動きの段階を決める。
/// `weights` は区画の取り分 `w`、`inflow` は区画ごとの吸気の流量の合計、`window_ms` は診察の長さ。
/// 1 区画の肺は、左右とも同じ値。戻り値は(右, 左)の段階(0 ふつう・1 弱い・2 無い)
pub fn side_grades(weights: &[f64], inflow: &[i64; 2], window_ms: u64) -> (u8, u8) {
    let total: i64 = inflow[..weights.len()].iter().sum();
    let window = i64::try_from(window_ms.max(1)).unwrap_or(i64::MAX);
    if total / window < NO_AIRFLOW_BELOW_MLPM {
        return (2, 2);
    }
    let grade = |index: usize| -> u8 {
        let w = weights.get(index).copied().unwrap_or(1.0);
        let share_permil = inflow[index] as f64 / total as f64 / w * 1000.0;
        let share = crate::units::round_i64(share_permil);
        if share < ABSENT_BELOW_PERMIL {
            2
        } else if share < DIMINISHED_BELOW_PERMIL {
            1
        } else {
            0
        }
    };
    if weights.len() == 1 {
        let g = grade(0);
        return (g, g);
    }
    (grade(0), grade(1))
}

pub fn breath_sound(grade: u8) -> BreathSound {
    match grade {
        0 => BreathSound::Normal,
        1 => BreathSound::Diminished,
        _ => BreathSound::Absent,
    }
}

pub fn motion(grade: u8) -> Motion {
    match grade {
        0 => Motion::Normal,
        1 => Motion::Reduced,
        _ => Motion::Absent,
    }
}

/// 気管の位置: 気胸の側の胸腔内圧の上がり(`Ecw_i · Vpx_i`)の差で、反対側へ偏る
pub fn trachea(own_rise_cmh2o: [f64; 2]) -> Trachea {
    let [right, left] = own_rise_cmh2o;
    if right - left >= TRACHEA_SHIFT_CMH2O {
        Trachea::DeviatedLeft
    } else if left - right >= TRACHEA_SHIFT_CMH2O {
        Trachea::DeviatedRight
    } else {
        Trachea::Midline
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// 取り分の段階: 左右が取り分どおりなら「ふつう」、少なければ「弱い」「無い」。流れが無ければ両方「無い」
    #[test]
    fn grades_from_inflow_share() {
        let w = [0.55, 0.45];
        assert_eq!(side_grades(&w, &[5500, 4500], 1), (0, 0));
        // 左が取り分の 50 %(弱い)・5 %(無い)
        assert_eq!(side_grades(&w, &[7750, 2250], 1), (0, 1));
        assert_eq!(side_grades(&w, &[9775, 225], 1), (0, 2));
        // 平均の流量が 1 L/min 未満
        assert_eq!(side_grades(&w, &[500, 400], 1), (2, 2));
        // 1 区画は左右同じ
        assert_eq!(side_grades(&[1.0], &[6000, 0], 1), (0, 0));
    }

    /// 胸腔の空気の割合の段階: 15 % で弱い・50 % で聞こえない。胸の動きは「小さい」まで
    #[test]
    fn pneumothorax_grades() {
        assert_eq!(pneumothorax_sound_grade(149), 0);
        assert_eq!(pneumothorax_sound_grade(150), 1);
        assert_eq!(pneumothorax_sound_grade(500), 2);
        assert_eq!(pneumothorax_motion_grade(149), 0);
        assert_eq!(pneumothorax_motion_grade(150), 1);
        assert_eq!(pneumothorax_motion_grade(2000), 1);
    }

    #[test]
    fn trachea_shifts_away() {
        assert_eq!(trachea([3.0, 0.9]), Trachea::DeviatedLeft);
        assert_eq!(trachea([0.0, 2.5]), Trachea::DeviatedRight);
        assert_eq!(trachea([1.0, 0.0]), Trachea::Midline);
    }

    /// 吸引の時間割: 10 秒から 25 秒まで回路を外す。吸引中の印は、外した時から操作の終わりまで
    #[test]
    fn suction_schedule() {
        let mut bedside = Bedside {
            running: Some(Running {
                action: Action::Suction,
                start_clock: 1000,
                done_clock: 1000 + SUCTION_MS,
                inflow_mlpm_ms: [0; 2],
            }),
            ..Bedside::default()
        };
        assert!(!bedside.suction_open(10_999));
        assert!(bedside.suction_open(11_000));
        assert!(bedside.suction_open(25_999));
        assert!(!bedside.suction_open(26_000));
        assert!(!bedside.in_suction_window(10_999));
        assert!(bedside.in_suction_window(41_000));
        bedside.running = None;
        assert!(!bedside.in_suction_window(20_000));
    }
}
