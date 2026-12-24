//! 症例(JSON)の形と検査。単位は名前の末尾に書く(`_ml`・`_ccm`・`_ulpc`・`_cres`・`_dmm`・`_pct`・`_cm`)。
//!
//! いま読むのは、患者(テスト肺を含む)・肺・胸壁・気道(呼気の流量の頭打ち)・気管チューブ(カフ漏れ)・回路(リーク)・
//! 吸気努力(`effort`)・呼吸の駆動(`drive`)・途中の出来事(`events`。形は `incident::config`)・
//! 機械の最初の設定とアラームの上下限・ガス交換・循環・検査の記録・解説と所見の正解(`findings`)・
//! 基礎の課題の問い(`questions`)まで。採点の基準(`rubric`)と出題範囲のタグ(`exam_topics`)は読み飛ばす
//! (`deny_unknown_fields` なので、知らない項目はエラーになる)。

use serde::de::IgnoredAny;
use serde::{Deserialize, Serialize};

use crate::error::SimError;
use crate::incident::config::EventConfig;
use crate::machine::settings::{AlarmLimits, Settings, SettingsChange};

#[derive(Clone, Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Scenario {
    pub id: String,
    pub version: u32,
    pub sim: String,
    pub kind: Kind,
    /// 終了した後に画面が見せる解説。コアが使うのは所見の正解(`findings`)だけ
    pub debrief: crate::findings::Debrief,
    /// 出題範囲の項目のタグ(1 個以上・重なりなし。コアは使わない。一覧にあるかは build-scenarios が検査する)
    pub exam_topics: Vec<String>,
    /// 採点の基準(版つき。画面の採点が使う。コアは中身を読み飛ばす。形はスキーマで決める)。症例では必ず書く
    #[serde(default)]
    pub rubric: Option<IgnoredAny>,
    /// 基礎の課題の問い(`kind: drill` だけ。docs/models/ventilator.md「基礎の課題と問い」)
    #[serde(default)]
    pub questions: Vec<crate::questions::QuestionConfig>,
    pub patient: Patient,
    /// 肺・胸壁・気道・気管チューブ。患者(`patient.kind` が `human`)では必ず書く。テスト肺では書かない
    #[serde(default)]
    pub lung: Option<LungConfig>,
    #[serde(default)]
    pub chest_wall: Option<ChestWallConfig>,
    #[serde(default)]
    pub airway: Option<AirwayConfig>,
    #[serde(default)]
    pub tube: Option<TubeConfig>,
    /// NPPV のマスク(上気道・呼気ポート・マスクの縁のリーク・死腔)。患者では `tube` か `mask` のどちらか 1 つを書く。
    /// `mask` を書いた症例は NPPV だけで動き、`tube` の症例は NPPV にできない
    #[serde(default)]
    pub mask: Option<MaskConfig>,
    #[serde(default)]
    pub circuit: CircuitConfig,
    /// 患者の吸気努力。書かなければ、努力は無い(`Pmus` は 0)
    #[serde(default)]
    pub effort: Option<EffortConfig>,
    /// 呼吸の駆動。書かなければ、全部が既定(覚醒・設定点 40 mmHg)。`effort` が無いのに書くとエラー
    #[serde(default)]
    pub drive: Option<DriveConfig>,
    /// 呼吸ごとのゆらぎ(2026-12-15 オーナー決定: 実際の症例のように、呼吸ごとに 1 回換気量などが多少変わる)。
    /// 書かなければ、努力の `variability_pct` の一様なゆらぎだけ(基礎の課題・力学のテストの決まった動き)
    #[serde(default)]
    pub variability: Option<VariabilityConfig>,
    /// 途中の出来事(docs/models/ventilator.md「途中の出来事」)。書かなければ、何も起きない
    #[serde(default)]
    pub events: Vec<EventConfig>,
    /// ガス交換(CO2・酸素・pH)。書かなければ全部が既定。テスト肺には書かない
    #[serde(default)]
    pub gas: Option<GasConfig>,
    /// 循環(開始の状態)。書かなければ全部が既定。テスト肺には書かない
    #[serde(default)]
    pub circulation: Option<CirculationConfig>,
    /// 検査の記録の、症例に書く前の結果(docs/models/ventilator.md「検査の記録」)。患者では必ず書く。テスト肺には書かない
    #[serde(default)]
    pub history: Option<crate::records::HistoryConfig>,
    pub machine: MachineConfig,
}

/// 右か左か(2 区画の肺の 1 つ目が右、2 つ目が左)
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Side {
    Right,
    Left,
}

impl Side {
    /// 区画の番号(右 0・左 1)
    pub fn index(self) -> usize {
        match self {
            Side::Right => 0,
            Side::Left => 1,
        }
    }
}

/// 点検する箇所(docs/models/ventilator.md「点検する箇所」の ID)
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Site {
    /// 吸気の枝
    InspLimb,
    /// 呼気の枝
    ExpLimb,
    /// ウォータートラップ
    WaterTrap,
    /// 加温加湿器か人工鼻
    Humidifier,
    /// 呼気の側のフィルター
    ExpFilter,
    /// Y ピースとチューブの接続
    YPiece,
    /// カフのパイロットバルーン
    CuffPilot,
    /// チューブの固定の位置
    TubeDepth,
    /// マスク(NPPV)
    Mask,
    /// ガスの供給と電源
    GasSupply,
}

impl Site {
    pub const ALL: [Site; 10] = [
        Site::InspLimb,
        Site::ExpLimb,
        Site::WaterTrap,
        Site::Humidifier,
        Site::ExpFilter,
        Site::YPiece,
        Site::CuffPilot,
        Site::TubeDepth,
        Site::Mask,
        Site::GasSupply,
    ];

    /// ハッシュに入れる番号
    pub fn code(self) -> u64 {
        match self {
            Site::InspLimb => 1,
            Site::ExpLimb => 2,
            Site::WaterTrap => 3,
            Site::Humidifier => 4,
            Site::ExpFilter => 5,
            Site::YPiece => 6,
            Site::CuffPilot => 7,
            Site::TubeDepth => 8,
            Site::Mask => 9,
            Site::GasSupply => 10,
        }
    }

    /// 患者の側の箇所(テスト肺には無い)
    pub fn on_patient(self) -> bool {
        matches!(self, Site::CuffPilot | Site::TubeDepth | Site::Mask)
    }
}

/// 症例か、基礎の課題か
#[derive(Clone, Copy, Debug, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Kind {
    Case,
    Drill,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Sex {
    Male,
    Female,
}

/// つなぐ相手: 患者か、テスト肺(始業点検の課題)か
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum PatientKind {
    #[default]
    Human,
    /// テスト肺: 線形のコンプライアンスと抵抗だけ。吸気努力・ガス交換・循環・検査の記録は無い
    TestLung,
}

#[derive(Clone, Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Patient {
    /// 書かなければ患者(`human`)
    #[serde(default)]
    pub kind: PatientKind,
    /// 性別と身長(cm)。患者では必ず書く。テスト肺では書かない
    #[serde(default)]
    pub sex: Option<Sex>,
    #[serde(default)]
    pub height_cm: Option<u32>,
    /// テスト肺のコンプライアンス(µL/cmH2O)。テスト肺では必ず書く
    #[serde(default)]
    pub compliance_ulpc: Option<u32>,
    /// テスト肺の抵抗(0.01 cmH2O/(L/s))。テスト肺では必ず書く
    #[serde(default)]
    pub resistance_cres: Option<u32>,
    /// 画面に出す年齢(歳)・実体重(kg)・簡単な経過(2026-12-15 オーナー指示: 患者の情報を開始前の画面とプレイ中の札に出す)。
    /// **シミュレーションには使わない**(体の大きさは身長からの予測体重と、肺などの係数で決まる)。経過には問題の答えを書かない
    #[serde(default)]
    pub age_years: Option<u32>,
    #[serde(default)]
    pub weight_kg: Option<u32>,
    #[serde(default)]
    pub course: Option<String>,
}

impl Patient {
    /// 予測体重(g)。男 `50.0 + 0.91 × (身長 − 152.4)`、女 `45.5 + 0.91 × (身長 − 152.4)` kg。
    /// テスト肺は 0(1 回換気量の既定が決まらないので、症例に `vt_ml` を書く)
    pub fn pbw_g(&self) -> u32 {
        let (Some(sex), Some(height_cm)) = (self.sex, self.height_cm) else {
            return 0;
        };
        let base_g: i64 = match sex {
            Sex::Male => 50_000,
            Sex::Female => 45_500,
        };
        // 0.91 kg/cm = 910 g/cm、152.4 cm × 910 g/cm = 138,684 g
        let pbw_g = base_g + 910 * i64::from(height_cm) - 138_684;
        u32::try_from(pbw_g.max(0)).unwrap_or(u32::MAX)
    }
}

/// テスト肺の係数
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct TestLung {
    /// コンプライアンス(µL/cmH2O)
    pub compliance_ulpc: u32,
    /// 抵抗(0.01 cmH2O/(L/s))
    pub resistance_cres: u32,
}

/// 肺の圧–量曲線(1 区画にまとめたときの係数)と区画
#[derive(Clone, Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct LungConfig {
    /// 上下の漸近線の差 `b`(mL)
    pub b_ml: u32,
    /// コンプライアンスが最大になる経肺圧 `c`(0.01 cmH2O)
    pub c_ccm: i32,
    /// 曲線の幅 `d`(0.01 cmH2O)
    pub d_ccm: u32,
    /// 力を抜いたときの経肺圧 `PL0`(0.01 cmH2O)
    pub pl0_ccm: i32,
    /// 機能的残気量 `FRC`(mL)。書かなければ予測体重 × 30 mL
    #[serde(default)]
    pub frc_ml: Option<u32>,
    /// 区画(1 つか、右・左の 2 つ)。取り分の合計は 100 %
    pub compartments: Vec<CompartmentConfig>,
    /// レントゲンの陰影の型。書かなければ「なし」
    #[serde(default)]
    pub opacity: Option<crate::chest_view::Opacity>,
}

#[derive(Clone, Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct CompartmentConfig {
    /// 区画の取り分 `w`(%)
    pub w_pct: u32,
    /// この区画の気道抵抗の倍率(%。吸気・呼気とも。書かなければ 100 = 全体の値を取り分で分けたまま)
    #[serde(default)]
    pub resistance_pct: Option<u32>,
    /// この区画だけの圧–量曲線の係数(左右で違う病変)。1 区画にまとめたときの値で書き、取り分で分ける。
    /// 書かなければ `lung` の値
    #[serde(default)]
    pub b_ml: Option<u32>,
    #[serde(default)]
    pub c_ccm: Option<i32>,
    #[serde(default)]
    pub d_ccm: Option<u32>,
    /// この区画の、力を抜いたときの経肺圧 `PL0`(0.01 cmH2O)。その側の `Ppl0 = −PL0` も、この値から決まる
    #[serde(default)]
    pub pl0_ccm: Option<i32>,
    /// この区画だけのシャントと開きの係数(書かなければ `gas` の値)
    #[serde(default)]
    pub shunt_fixed_pct: Option<u32>,
    #[serde(default)]
    pub shunt_recruitable_pct: Option<u32>,
    #[serde(default)]
    pub popen_ccm: Option<i32>,
    #[serde(default)]
    pub pclosed_ccm: Option<i32>,
}

/// ガス交換の係数(docs/models/ventilator.md「ガス交換」)。どれも書かなければ既定
#[derive(Clone, Debug, Default, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct GasConfig {
    /// CO2 の産生量(mL/min STPD)。既定 200。酸素の消費量は呼吸商 0.8 で決まる(× 1.25)
    #[serde(default)]
    pub vco2_mlpm: Option<u32>,
    /// 解剖学的死腔(mL)。書かなければ 予測体重 × 2 mL × 0.7(挿管で上気道を通らない分を減らす)
    #[serde(default)]
    pub vd_anat_ml: Option<u32>,
    /// カプノグラムの混ざりの容量(mL)。既定 40
    #[serde(default)]
    pub vmix_ml: Option<u32>,
    /// 肺胞死腔の割合の基準 `ad0`(‰)。既定 50
    #[serde(default)]
    pub ad0_permil: Option<u32>,
    /// ヘモグロビン(0.1 g/dL)。既定 130
    #[serde(default)]
    pub hb_dgdl: Option<u32>,
    /// PaCO2 40 のときの HCO3(0.1 mmol/L)。代謝の成分・慢性の代償。既定 240
    #[serde(default)]
    pub hco3_40_dmmol: Option<u32>,
    /// 区画のシャントの固定の分(%)。既定 2
    #[serde(default)]
    pub shunt_fixed_pct: Option<u32>,
    /// 区画のシャントの「開けば減る分」(%)。既定 0
    #[serde(default)]
    pub shunt_recruitable_pct: Option<u32>,
    /// 全部開く経肺圧 `Popen`(0.01 cmH2O)。書かなければ `PL0`(力を抜いた状態で全部開いている)
    #[serde(default)]
    pub popen_ccm: Option<i32>,
    /// 全部つぶれる経肺圧 `Pclosed`(0.01 cmH2O)。書かなければ `s(Pclosed) = 0`
    #[serde(default)]
    pub pclosed_ccm: Option<i32>,
    /// 肺胞の酸素分圧の低い所を通る血流の割合(%。COPD などの「酸素を少し上げると良くなる低酸素」)。既定 0
    #[serde(default)]
    pub low_vq_pct: Option<u32>,
    /// その所の酸素分圧 `FiO2 × 713 − m × PaCO2 / 0.8` の `m`(0.1 の単位。既定 30)
    #[serde(default)]
    pub low_vq_m_x10: Option<u32>,
}

/// 循環の開始の状態(docs/models/ventilator.md「循環(簡易)」)
#[derive(Clone, Debug, Default, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct CirculationConfig {
    /// 基準の心拍出量(mL/min)。既定 5000
    #[serde(default)]
    pub cardiac_output_mlpm: Option<u32>,
    /// 開始時の平均血圧(mmHg)。既定 80
    #[serde(default)]
    pub map_mmhg: Option<u32>,
    /// 開始時の心拍数(/分)。既定 80
    #[serde(default)]
    pub hr_bpm: Option<u32>,
    /// 循環血液量の状態 `vol`(%。100 = ふつう、200 = 少ない、50 = 多い)
    #[serde(default)]
    pub volume_pct: Option<u32>,
    /// 開始時の脈圧(収縮期 − 拡張期。mmHg)。既定 50。動脈圧の表示だけに使う
    #[serde(default)]
    pub pulse_pressure_mmhg: Option<u32>,
}

#[derive(Clone, Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct ChestWallConfig {
    /// 胸壁のコンプライアンス(µL/cmH2O)。`Ecw` はこの逆数(200 mL/cmH2O = 5 cmH2O/L)
    pub compliance_ulpc: u32,
    /// 胸郭の容量の限界 `Vcap`(mL。力を抜いたときからの、肺と胸腔の空気の量の和。左右の合計で書き、取り分で分ける)。
    /// 書かなければ機能的残気量と同じ(片側の胸郭は、力を抜いたときの量の 2 倍まで)。胸腔に空気があるときだけ効く
    #[serde(default)]
    pub cap_ml: Option<u32>,
    /// 限界を超えた後の硬くなり方の幅 `Vs`(mL。左右の合計)。書かなければ 130 mL
    #[serde(default)]
    pub cap_stiff_ml: Option<u32>,
    /// 縦隔の押し `k_med`(‰)。気胸の側の空気の量のうち、縦隔を反対側へ押して、反対側の胸郭を狭くする割合
    /// (反対側の胸腔内圧には `k_med · Ecw_i · Vpx_i` を足す)。書かなければ 750
    #[serde(default)]
    pub mediastinal_push_permil: Option<u32>,
}

/// 限界を超えた後の硬くなり方の幅の既定(mL)
pub const DEFAULT_CAP_STIFF_ML: u32 = 130;
/// 縦隔の押しの既定(‰)。量規定 500 mL・PEEP 5・正常肺で、ピーク圧が 2 分で約 34・4 分で約 48 になるように選んだ
/// (漏れの係数 11,000 µL/s/cmH2O のとき)
pub const DEFAULT_MEDIASTINAL_PUSH_PERMIL: u32 = 750;

/// 気道の抵抗(気管チューブの分を含まない値)
#[derive(Clone, Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct AirwayConfig {
    /// 吸気の抵抗 `Rin`(0.01 cmH2O/(L/s))
    pub rin_cres: u32,
    /// 呼気の抵抗 `Rex`(0.01 cmH2O/(L/s))
    pub rex_cres: u32,
    /// 呼気の流量の頭打ち。書かなければ、頭打ちなし(流量制限の無い症例)
    #[serde(default)]
    pub flow_limit: Option<FlowLimitConfig>,
}

/// 呼気の流量の頭打ち `Qlim = q0 + g · max(V, 0) + qs · e^(−t_e / 0.08 秒)`(1 区画にまとめたときの係数)
#[derive(Clone, Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct FlowLimitConfig {
    /// 量が 0 のときの頭打ち `q0`(mL/s。0.04 L/s = 40)
    pub q0_mlps: u32,
    /// 量に比例する分 `g`(量 1 L あたりの mL/s。0.1 /s = 100)
    pub g_mlps_per_l: u32,
    /// 呼気の始めの尖り `qs`(mL/s)。書かなければ 400(区画には取り分で分ける = `w_i × 0.4 L/s`)
    #[serde(default = "nominal::qs_mlps")]
    pub qs_mlps: u32,
}

/// リーク `q = k · |P|^n`(`|P| < 1` は直線)。`k` は 1 cmH2O での流量
#[derive(Clone, Copy, Debug, PartialEq, Eq, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct LeakConfig {
    /// 係数 `k`(0.01 L/min。30 L/min = 3000)
    pub k_clpm: u32,
    /// 指数 `n` の 100 倍(0.5 = 50)
    #[serde(default = "nominal::leak_n_centi")]
    pub n_centi: u32,
}

/// NPPV のマスク(docs/models/ventilator.md「気管チューブ・回路・リーク」)
#[derive(Clone, Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct MaskConfig {
    /// 実際の呼気ポート(意図的リーク)の曲線。書かなければ、機械の設定のマスクの種類の曲線と同じ
    /// (書いて食い違わせると、機械のリークの見積もりがずれる)
    #[serde(default)]
    pub port: Option<LeakConfig>,
    /// 始めからある、マスクの縁の意図しないリーク(Y ピースの圧で漏れる)。マスクを直しても止まらない(ふつうの漏れ)。
    /// 書かなければ漏れない
    #[serde(default)]
    pub leak: Option<LeakConfig>,
    /// 上気道の抵抗(線形。0.01 cmH2O/(L/s))。既定 200
    #[serde(default = "nominal::upper_airway_cres")]
    pub upper_airway_cres: u32,
    /// マスクの死腔(mL)。全部を死腔に数える。既定 50
    #[serde(default = "nominal::mask_dead_space_ml")]
    pub dead_space_ml: u32,
}

#[derive(Clone, Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct TubeConfig {
    /// 気管チューブの内径 `D`(0.1 mm)
    pub id_dmm: u32,
    /// 内腔が狭くなったときの、同じ断面積の円の径 `Deff`(0.1 mm)。書かなければ内径と同じ
    #[serde(default)]
    pub deff_dmm: Option<u32>,
    pub humidifier: Humidifier,
    /// カフ漏れ(気管の圧で漏れる)。書かなければ漏れない。書いたカフ漏れは、カフに空気を足す(`fix cuff_pilot`)と止まる
    #[serde(default)]
    pub cuff_leak: Option<LeakConfig>,
    /// カフ圧(0.01 cmH2O)。点検(`cuff_pilot`)で読める値。カフに空気を足すと、この値に戻る
    #[serde(default = "nominal::cuff_ccm")]
    pub cuff_ccm: u32,
    /// チューブの固定の位置: 口角での深さ(mm。22 cm = 220)
    #[serde(default = "nominal::depth_mm")]
    pub depth_mm: u32,
    /// チューブの先端から気管分岐部までの距離(mm)。胸部の状態の写しに出す
    #[serde(default = "nominal::tip_to_carina_mm")]
    pub tip_to_carina_mm: u32,
}

impl TubeConfig {
    pub fn deff_dmm(&self) -> u32 {
        self.deff_dmm.unwrap_or(self.id_dmm)
    }
}

/// 加湿の方法
#[derive(Clone, Copy, Debug, PartialEq, Eq, Deserialize)]
#[serde(tag = "type", rename_all = "snake_case", deny_unknown_fields)]
pub enum Humidifier {
    /// 人工鼻。抵抗 `Rhme`(0.01 cmH2O/(L/s))がチューブに足される
    Hme { rhme_cres: u32 },
    /// 加温加湿器(抵抗 0)
    Heated,
}

impl Humidifier {
    pub fn rhme_cres(self) -> u32 {
        match self {
            Humidifier::Hme { rhme_cres } => rhme_cres,
            Humidifier::Heated => 0,
        }
    }
}

#[derive(Clone, Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct CircuitConfig {
    /// 回路のコンプライアンス `Cc`(µL/cmH2O)
    #[serde(default = "nominal::cc_ulpc")]
    pub cc_ulpc: u32,
    /// 呼気の枝と呼気弁を合わせた抵抗 `Rexv`(0.01 cmH2O/(L/s))
    #[serde(default = "nominal::rexv_cres")]
    pub rexv_cres: u32,
    /// 回路のリーク(Y ピースの圧で漏れる)。書かなければ漏れない。書いたリークは、その箇所の接続を直すと止まる
    #[serde(default)]
    pub leak: Option<LeakConfig>,
    /// 書いたリークのある箇所(点検で「接続がゆるい」と分かる)。吸気の枝・呼気の枝・加湿器・Y ピースのどれか
    #[serde(default = "nominal::leak_site")]
    pub leak_site: Site,
}

impl Default for CircuitConfig {
    fn default() -> Self {
        CircuitConfig {
            cc_ulpc: nominal::cc_ulpc(),
            rexv_cres: nominal::rexv_cres(),
            leak: None,
            leak_site: nominal::leak_site(),
        }
    }
}

/// 患者の吸気努力(docs/models/ventilator.md「患者の吸気努力」)
#[derive(Clone, Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct EffortConfig {
    /// 駆動が 1 のときの回数 `f0`(/分)
    pub f0_bpm: u32,
    /// 神経の吸気時間 `Ti`(ms)
    pub ti_ms: u32,
    /// 駆動が 1 のときの強さ `Pmus1`(0.01 cmH2O)
    pub pmus1_ccm: u32,
    /// 筋力の上限 `Pcap`(0.01 cmH2O)
    #[serde(default = "nominal::pcap_ccm")]
    pub pcap_ccm: u32,
    /// 立ち上がりの時定数 `τc`(ms)
    #[serde(default = "nominal::tau_c_ms")]
    pub tau_c_ms: u32,
    /// 弛緩の時定数 `τr`(ms)
    #[serde(default = "nominal::tau_r_ms")]
    pub tau_r_ms: u32,
    /// 吸気の終了が遅いときの呼気の努力 `Pexp`(0.01 cmH2O)
    #[serde(default = "nominal::pexp_ccm")]
    pub pexp_ccm: u32,
    /// 呼吸ごとの周期と強さのゆらぎの幅(± %)。0 にすると、ゆらぎが無い(時刻を突き合わせるテスト・基礎の課題)
    #[serde(default = "nominal::variability_pct")]
    pub variability_pct: u32,
}

/// 呼吸ごとのゆらぎ。ゆらぎは真ん中に集まる形(4 つの一様乱数の和。`jitter::gauss_permil`)で、変動係数の 2.5 倍で止める
#[derive(Clone, Copy, Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct VariabilityConfig {
    /// 努力の強さの変動係数(%。既定 15。文献の PSV の 1 回換気量のばらつき 15〜20 % に合わせた)。
    /// これを書いた症例では、努力の `variability_pct`(一様なゆらぎ)の代わりに使う
    #[serde(default = "nominal::effort_cv_pct")]
    pub effort_cv_pct: u32,
    /// 努力の周期の変動係数(%。既定 10)
    #[serde(default = "nominal::period_cv_pct")]
    pub period_cv_pct: u32,
    /// 神経の吸気時間 `Ti` の変動係数(%。既定 15。2026-12-16 オーナー指示)【推定】
    #[serde(default = "nominal::ti_cv_pct")]
    pub ti_cv_pct: u32,
    /// 肺の容量(硬さ)の、呼吸の始まりごとの変動係数(千分率。既定 25 = 2.5 %)【推定】
    #[serde(default = "nominal::lung_cv_permil")]
    pub lung_cv_permil: u32,
    /// 心拍の揺れ(心原性振動)の、肺にかかる圧の振幅(0.01 cmH2O。既定 15 = 0.15 cmH2O)【推定】
    #[serde(default = "nominal::cardiac_ccm")]
    pub cardiac_ccm: u32,
}

/// 呼吸の駆動(docs/models/ventilator.md「呼吸の駆動」)
#[derive(Clone, Debug, Default, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct DriveConfig {
    /// 鎮静の深さ `σ`(%。100 = 覚醒、0 = 努力なし・筋弛緩)
    #[serde(default)]
    pub sigma_pct: Option<u32>,
    /// 痛み・不安などの上乗せ `D0`(%。50 = 0.5)
    #[serde(default)]
    pub d0_pct: Option<i32>,
    /// CO2 の設定点 `Pset`(0.1 mmHg)
    #[serde(default)]
    pub pset_dmmhg: Option<u32>,
    /// 駆動が見る PaCO2 の開始の値(0.1 mmHg)。書かなければ設定点と同じ(駆動は 1 + D0 から)。
    /// 準備の時間の間は、この値のまま変わらない(その後はガス交換の値)
    #[serde(default)]
    pub paco2_dmmhg: Option<u32>,
    /// SpO2 の開始の値(0.1 %)。準備の時間の間は、この値のまま変わらない(その後はガス交換の値)
    #[serde(default)]
    pub spo2_permil: Option<u32>,
    /// つぶれた肺による駆動の上乗せ `kl`(%。肺が全部つぶれたときの D の上乗せ。100 = 1.0)。既定 0。
    /// 含気が増える(CPAP・PEEP で肺が開く)と駆動と呼吸回数が下がる
    #[serde(default)]
    pub collapse_pct: Option<u32>,
}

impl DriveConfig {
    pub fn sigma_pct(&self) -> u32 {
        self.sigma_pct.unwrap_or(100)
    }
    pub fn d0_pct(&self) -> i32 {
        self.d0_pct.unwrap_or(0)
    }
    pub fn collapse_pct(&self) -> u32 {
        self.collapse_pct.unwrap_or(0)
    }
    pub fn pset_dmmhg(&self) -> u32 {
        self.pset_dmmhg.unwrap_or(400)
    }
    pub fn paco2_dmmhg(&self) -> u32 {
        self.paco2_dmmhg.unwrap_or(self.pset_dmmhg())
    }
    pub fn spo2_permil(&self) -> u32 {
        self.spo2_permil.unwrap_or(970)
    }
}

/// 症例に書かなかったときの値
mod nominal {
    use super::Site;

    pub fn cc_ulpc() -> u32 {
        1500
    }
    pub fn leak_site() -> Site {
        Site::InspLimb
    }
    /// カフ圧の目安 20〜30 cmH2O の中ほど
    pub fn cuff_ccm() -> u32 {
        2500
    }
    pub fn depth_mm() -> u32 {
        220
    }
    pub fn tip_to_carina_mm() -> u32 {
        40
    }
    pub fn rexv_cres() -> u32 {
        200
    }
    pub fn qs_mlps() -> u32 {
        400
    }
    pub fn leak_n_centi() -> u32 {
        50
    }
    pub fn upper_airway_cres() -> u32 {
        200
    }
    pub fn mask_dead_space_ml() -> u32 {
        50
    }
    pub fn pcap_ccm() -> u32 {
        2500
    }
    /// 仕様書に既定が無い。P0.1 が「ふつうの強さ 8 cmH2O で 3 cmH2O 前後」になる値にした
    pub fn tau_c_ms() -> u32 {
        200
    }
    pub fn tau_r_ms() -> u32 {
        80
    }
    pub fn pexp_ccm() -> u32 {
        300
    }
    pub fn variability_pct() -> u32 {
        5
    }
    pub fn effort_cv_pct() -> u32 {
        15
    }
    pub fn period_cv_pct() -> u32 {
        10
    }
    pub fn ti_cv_pct() -> u32 {
        15
    }
    pub fn lung_cv_permil() -> u32 {
        25
    }
    pub fn cardiac_ccm() -> u32 {
        15
    }
}

#[derive(Clone, Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct MachineConfig {
    /// 最初の設定。`mode` は必ず書く。ほかは、書かなければ仕様書の既定
    pub settings: SettingsChange,
    /// アラームの始めの上下限。書かなかった項目は、準備の時間の終わりに既定に決まる
    #[serde(default)]
    pub alarm_limits: AlarmLimits,
}

/// 区画のシャントの固定の分の既定(%)
pub const SHUNT_FIXED_DEFAULT_PCT: u32 = 2;

/// シャントと開きの係数の範囲(固定 + 開けば減る分は 100 % まで。`Pclosed` は `Popen` より低い)。
/// 区画の値は、実際に使う値(区画に書いた値、無ければ `gas` の値)で呼ぶ
fn check_shunt(
    own: &str,
    fixed_pct: Option<u32>,
    recruitable_pct: Option<u32>,
    popen_ccm: Option<i32>,
    pclosed_ccm: Option<i32>,
) -> Result<(), SimError> {
    let fixed = fixed_pct.unwrap_or(SHUNT_FIXED_DEFAULT_PCT);
    let recruitable = recruitable_pct.unwrap_or(0);
    in_range(&format!("{own}.shunt_fixed_pct"), fixed.into(), 0, 100)?;
    in_range(
        &format!("{own}.shunt_recruitable_pct"),
        recruitable.into(),
        0,
        100,
    )?;
    if fixed + recruitable > 100 {
        return fail(format!(
            "{own}: shunt_fixed_pct + shunt_recruitable_pct は 100 以下にしてください"
        ));
    }
    if let Some(popen) = popen_ccm {
        in_range(&format!("{own}.popen_ccm"), popen.into(), -3000, 6000)?;
    }
    if let Some(pclosed) = pclosed_ccm {
        in_range(&format!("{own}.pclosed_ccm"), pclosed.into(), -6000, 6000)?;
        if popen_ccm.is_some_and(|popen| pclosed >= popen) {
            return fail(format!(
                "{own}: pclosed_ccm は popen_ccm より低くしてください"
            ));
        }
    }
    Ok(())
}

pub(crate) fn fail<T>(message: String) -> Result<T, SimError> {
    Err(SimError::Scenario(message))
}

/// リークの係数と指数の範囲
pub(crate) fn check_leak(name: &str, leak: LeakConfig) -> Result<(), SimError> {
    in_range(&format!("{name}.k_clpm"), leak.k_clpm.into(), 0, 10_000)?;
    in_range(&format!("{name}.n_centi"), leak.n_centi.into(), 30, 100)
}

pub(crate) fn in_range(name: &str, value: i64, min: i64, max: i64) -> Result<(), SimError> {
    if (min..=max).contains(&value) {
        Ok(())
    } else {
        fail(format!(
            "{name} は {min}〜{max} にしてください(指定は {value})"
        ))
    }
}

impl Scenario {
    pub fn from_json(json: &str) -> Result<Self, SimError> {
        let scenario: Scenario =
            serde_json::from_str(json).map_err(|e| SimError::Scenario(e.to_string()))?;
        scenario.check()?;
        Ok(scenario)
    }

    /// 機械の最初の設定のマスクの種類(書かなければ口鼻)。呼気ポートの曲線を症例に書かなければ、実際のポートもこの曲線
    pub fn initial_mask_type(&self) -> crate::machine::settings::MaskType {
        self.machine
            .settings
            .mask_type
            .unwrap_or(crate::machine::settings::MaskType::Oronasal)
    }

    /// 予測体重(g)
    pub fn pbw_g(&self) -> u32 {
        self.patient.pbw_g()
    }

    /// 機能的残気量(mL)。書かなければ予測体重 × 30 mL(テスト肺は 0)
    pub fn frc_ml(&self) -> u32 {
        self.lung
            .as_ref()
            .and_then(|lung| lung.frc_ml)
            .unwrap_or(self.pbw_g() * 30 / 1000)
    }

    /// 胸郭の容量の限界(mL)。書かなければ機能的残気量と同じ
    pub fn chest_cap_ml(&self) -> u32 {
        self.chest_wall
            .as_ref()
            .and_then(|chest| chest.cap_ml)
            .unwrap_or_else(|| self.frc_ml())
    }

    /// 限界を超えた後の硬くなり方の幅(mL)
    pub fn chest_cap_stiff_ml(&self) -> u32 {
        self.chest_wall
            .as_ref()
            .and_then(|chest| chest.cap_stiff_ml)
            .unwrap_or(DEFAULT_CAP_STIFF_ML)
    }

    /// 縦隔の押し `k_med`(‰)
    pub fn mediastinal_push_permil(&self) -> u32 {
        self.chest_wall
            .as_ref()
            .and_then(|chest| chest.mediastinal_push_permil)
            .unwrap_or(DEFAULT_MEDIASTINAL_PUSH_PERMIL)
    }

    /// テスト肺の係数(患者なら無い)
    pub fn test_lung(&self) -> Option<TestLung> {
        if self.patient.kind != PatientKind::TestLung {
            return None;
        }
        Some(TestLung {
            compliance_ulpc: self.patient.compliance_ulpc?,
            resistance_cres: self.patient.resistance_cres?,
        })
    }

    /// 区画の数(テスト肺は 1)
    pub fn compartment_count(&self) -> usize {
        self.lung.as_ref().map_or(1, |lung| lung.compartments.len())
    }

    /// 呼吸の駆動の節(書かなければ、全部が既定)。CO2 の設定点を書かず、`gas.hco3_40_dmmol` が 24 mmol/L より低い
    /// (代謝性アシドーシス)ときは、設定点を `1.5 × HCO3_40 + 8` にする
    pub fn drive_config(&self) -> DriveConfig {
        let mut drive = self.drive.clone().unwrap_or_default();
        let hco3_40 = self.gas.as_ref().and_then(|gas| gas.hco3_40_dmmol);
        if drive.pset_dmmhg.is_none()
            && let Some(hco3_40) = hco3_40.filter(|&value| value < 240)
        {
            let pset_mmhg = crate::gas::acid_base::winters_pset_mmhg(f64::from(hco3_40) / 10.0);
            let pset_dmmhg = crate::units::round_i64(pset_mmhg * 10.0).clamp(300, 800);
            drive.pset_dmmhg = u32::try_from(pset_dmmhg).ok();
        }
        drive
    }

    /// 機械の最初の設定(症例に書いた項目 + 既定)。範囲・刻み・設定どうしの制約も見る。
    /// 気道内圧の上限 > PEEP + 5 も見る(学習者の操作では見ない関係だが、症例の始めから上限で吸気が打ち切られるのは
    /// 作者の書き誤りとみなす。準備の時間が上限に当たったまま進み、既定の上下限も崩れるため)
    pub fn initial_settings(&self) -> Result<Settings, SimError> {
        let Some(mode) = self.machine.settings.mode else {
            return fail("machine.settings.mode が要ります".to_string());
        };
        let settings = Settings::nominal(mode, self.pbw_g()).with(&self.machine.settings);
        self.machine
            .alarm_limits
            .check()
            .map_err(SimError::Scenario)?;
        settings.check().map_err(SimError::Scenario)?;
        settings
            .check_paw_high_above_base(&self.machine.alarm_limits)
            .map_err(SimError::Scenario)?;
        Ok(settings)
    }

    /// 値の範囲の検査。範囲は「成人でありうる値」より広めに取ってある所がある(下のコメント)
    fn check(&self) -> Result<(), SimError> {
        if self.sim != "ventilator" {
            return fail("sim が ventilator ではありません".to_string());
        }
        if self.id.is_empty() || self.version == 0 {
            return fail("id と 1 以上の version が要ります".to_string());
        }
        if self.exam_topics.is_empty()
            || self
                .exam_topics
                .iter()
                .enumerate()
                .any(|(index, topic)| topic.is_empty() || self.exam_topics[..index].contains(topic))
        {
            return fail("exam_topics は 1 個以上の、重ならない id にしてください".to_string());
        }
        if self.kind == Kind::Case && self.rubric.is_none() {
            return fail("症例(kind が case)には rubric が要ります".to_string());
        }
        match self.patient.kind {
            PatientKind::Human => self.check_human()?,
            PatientKind::TestLung => self.check_test_lung()?,
        }

        in_range("circuit.cc_ulpc", self.circuit.cc_ulpc.into(), 500, 2900)?;
        in_range("circuit.rexv_cres", self.circuit.rexv_cres.into(), 150, 300)?;
        if let Some(leak) = self.circuit.leak {
            check_leak("circuit.leak", leak)?;
        }
        if !matches!(
            self.circuit.leak_site,
            Site::InspLimb | Site::ExpLimb | Site::Humidifier | Site::YPiece
        ) {
            return fail(
                "circuit.leak_site は insp_limb・exp_limb・humidifier・y_piece のどれかにしてください"
                    .to_string(),
            );
        }

        self.check_effort()?;
        crate::incident::config::check(self)?;
        crate::findings::check(self)?;
        crate::questions::check(self)?;

        let settings = self.initial_settings()?;
        // NPPV はマスクの症例だけ(呼気弁の無い 1 本の回路)。マスクの症例はほかのモードにできない
        if (settings.mode == crate::machine::settings::Mode::Nppv) != self.mask.is_some() {
            return fail(
                "machine.settings.mode の NPPV は、mask を書いた症例だけで使えます(mask の症例は NPPV だけ)"
                    .to_string(),
            );
        }
        if self.mask.is_some() && self.circuit.leak_site == Site::ExpLimb {
            return fail("NPPV の回路に呼気の枝はありません(circuit.leak_site)".to_string());
        }
        Ok(())
    }

    /// テスト肺: 患者の節(肺・胸壁・気道・チューブ・努力・駆動)は書かない
    fn check_test_lung(&self) -> Result<(), SimError> {
        let patient = &self.patient;
        if patient.sex.is_some() || patient.height_cm.is_some() {
            return fail(
                "テスト肺(patient.kind が test_lung)には sex・height_cm を書きません".to_string(),
            );
        }
        let (Some(compliance_ulpc), Some(resistance_cres)) =
            (patient.compliance_ulpc, patient.resistance_cres)
        else {
            return fail(
                "テスト肺には patient.compliance_ulpc と patient.resistance_cres が要ります"
                    .to_string(),
            );
        };
        in_range(
            "patient.compliance_ulpc",
            compliance_ulpc.into(),
            5000,
            200_000,
        )?;
        in_range(
            "patient.resistance_cres",
            resistance_cres.into(),
            100,
            10_000,
        )?;
        if self.lung.is_some()
            || self.chest_wall.is_some()
            || self.airway.is_some()
            || self.tube.is_some()
            || self.mask.is_some()
            || self.effort.is_some()
            || self.drive.is_some()
            || self.gas.is_some()
            || self.circulation.is_some()
            || self.history.is_some()
        {
            return fail(
                "テスト肺には lung・chest_wall・airway・tube・mask・effort・drive・gas・circulation・history を書きません"
                    .to_string(),
            );
        }
        Ok(())
    }

    /// 患者: 肺・胸壁・気道・チューブの範囲
    fn check_human(&self) -> Result<(), SimError> {
        let patient = &self.patient;
        if patient.compliance_ulpc.is_some() || patient.resistance_cres.is_some() {
            return fail(
                "patient.compliance_ulpc・resistance_cres は、テスト肺(kind が test_lung)だけに書きます"
                    .to_string(),
            );
        }
        let (Some(_), Some(height_cm)) = (patient.sex, patient.height_cm) else {
            return fail("patient.sex と patient.height_cm が要ります".to_string());
        };
        let (Some(lung), Some(chest_wall), Some(airway)) =
            (&self.lung, &self.chest_wall, &self.airway)
        else {
            return fail("lung・chest_wall・airway が要ります".to_string());
        };
        match (&self.tube, &self.mask) {
            (Some(tube), None) => Self::check_tube(tube)?,
            (None, Some(mask)) => {
                if let Some(port) = mask.port {
                    check_leak("mask.port", port)?;
                }
                if let Some(leak) = mask.leak {
                    check_leak("mask.leak", leak)?;
                }
                in_range(
                    "mask.upper_airway_cres",
                    mask.upper_airway_cres.into(),
                    50,
                    2000,
                )?;
                in_range("mask.dead_space_ml", mask.dead_space_ml.into(), 0, 300)?;
            }
            _ => {
                return fail("患者には tube か mask のどちらか 1 つを書きます".to_string());
            }
        }
        in_range("patient.height_cm", height_cm.into(), 130, 210)?;
        // b と d の上は、ほぼ線形の肺(基礎の課題・解析解と突き合わせるテスト)を書けるように広く取る
        in_range("lung.b_ml", lung.b_ml.into(), 300, 1_000_000)?;
        in_range("lung.c_ccm", lung.c_ccm.into(), -2000, 10_000)?;
        in_range("lung.d_ccm", lung.d_ccm.into(), 100, 100_000)?;
        in_range("lung.pl0_ccm", lung.pl0_ccm.into(), -3000, 3000)?;
        in_range("lung.frc_ml", self.frc_ml().into(), 300, 6000)?;
        if !(1..=crate::lung::MAX_COMPARTMENTS).contains(&lung.compartments.len()) {
            return fail("lung.compartments は 1 つか 2 つにしてください".to_string());
        }
        // 全体の係数を先に確かめる(区画のシャントは、全体の値と合わせた実際に使う値で確かめるため)
        self.check_gas()?;
        let gas = self.gas.clone().unwrap_or_default();
        for compartment in &lung.compartments {
            in_range(
                "lung.compartments[].w_pct",
                compartment.w_pct.into(),
                5,
                100,
            )?;
            // 上は、片肺挿管(気道をほぼ閉じる)を書けるように広く取る
            in_range(
                "lung.compartments[].resistance_pct",
                compartment.resistance_pct.unwrap_or(100).into(),
                10,
                100_000,
            )?;
            let own = "lung.compartments[]";
            if let Some(b_ml) = compartment.b_ml {
                in_range(&format!("{own}.b_ml"), b_ml.into(), 300, 1_000_000)?;
            }
            if let Some(c_ccm) = compartment.c_ccm {
                in_range(&format!("{own}.c_ccm"), c_ccm.into(), -2000, 10_000)?;
            }
            if let Some(d_ccm) = compartment.d_ccm {
                in_range(&format!("{own}.d_ccm"), d_ccm.into(), 100, 100_000)?;
            }
            if let Some(pl0_ccm) = compartment.pl0_ccm {
                in_range(&format!("{own}.pl0_ccm"), pl0_ccm.into(), -3000, 3000)?;
            }
            // 実際に使う値(区画に書いた値、無ければ全体の値。gas::Gas::from_scenario と同じ)で確かめる。
            // 区画と全体で書き分けた値が組み合わさって、範囲の外になるのを弾くため
            check_shunt(
                own,
                compartment.shunt_fixed_pct.or(gas.shunt_fixed_pct),
                compartment
                    .shunt_recruitable_pct
                    .or(gas.shunt_recruitable_pct),
                compartment.popen_ccm.or(gas.popen_ccm),
                compartment.pclosed_ccm.or(gas.pclosed_ccm),
            )?;
        }
        crate::records::check(self)?;
        let total_pct: u32 = lung.compartments.iter().map(|c| c.w_pct).sum();
        if total_pct != 100 {
            return fail(format!(
                "lung.compartments の w_pct の合計は 100 にしてください(合計は {total_pct})"
            ));
        }

        // エラスタンスで 1〜50 cmH2O/L
        in_range(
            "chest_wall.compliance_ulpc",
            chest_wall.compliance_ulpc.into(),
            20_000,
            1_000_000,
        )?;
        in_range("chest_wall.cap_ml", self.chest_cap_ml().into(), 300, 10_000)?;
        in_range(
            "chest_wall.cap_stiff_ml",
            self.chest_cap_stiff_ml().into(),
            20,
            3000,
        )?;
        in_range(
            "chest_wall.mediastinal_push_permil",
            self.mediastinal_push_permil().into(),
            0,
            1000,
        )?;
        in_range("airway.rin_cres", airway.rin_cres.into(), 10, 20_000)?;
        in_range("airway.rex_cres", airway.rex_cres.into(), 10, 20_000)?;
        if let Some(limit) = &airway.flow_limit {
            in_range("airway.flow_limit.q0_mlps", limit.q0_mlps.into(), 0, 2000)?;
            in_range(
                "airway.flow_limit.g_mlps_per_l",
                limit.g_mlps_per_l.into(),
                0,
                5000,
            )?;
            in_range("airway.flow_limit.qs_mlps", limit.qs_mlps.into(), 0, 2000)?;
        }

        Ok(())
    }

    /// 気管チューブの範囲
    fn check_tube(tube: &TubeConfig) -> Result<(), SimError> {
        // 式のもとの実測は 6.0〜9.0 mm。上は、流量の 2 乗の項を小さくした条件(解析解と突き合わせるテスト)のために広く取る
        in_range("tube.id_dmm", tube.id_dmm.into(), 50, 120)?;
        in_range(
            "tube.deff_dmm",
            tube.deff_dmm().into(),
            20,
            tube.id_dmm.into(),
        )?;
        if let Humidifier::Hme { rhme_cres } = tube.humidifier {
            in_range("tube.humidifier.rhme_cres", rhme_cres.into(), 70, 380)?;
        }
        if let Some(leak) = tube.cuff_leak {
            check_leak("tube.cuff_leak", leak)?;
        }
        in_range("tube.cuff_ccm", tube.cuff_ccm.into(), 500, 6000)?;
        in_range("tube.depth_mm", tube.depth_mm.into(), 150, 300)?;
        in_range(
            "tube.tip_to_carina_mm",
            tube.tip_to_carina_mm.into(),
            0,
            100,
        )?;
        Ok(())
    }

    /// ガス交換と循環の範囲
    fn check_gas(&self) -> Result<(), SimError> {
        let gas = self.gas.clone().unwrap_or_default();
        let opt = |name: &str, value: Option<u32>, min: i64, max: i64| match value {
            Some(value) => in_range(name, value.into(), min, max),
            None => Ok(()),
        };
        opt("gas.vco2_mlpm", gas.vco2_mlpm, 50, 800)?;
        opt("gas.vd_anat_ml", gas.vd_anat_ml, 0, 500)?;
        opt("gas.vmix_ml", gas.vmix_ml, 10, 500)?;
        opt("gas.ad0_permil", gas.ad0_permil, 0, 800)?;
        opt("gas.hb_dgdl", gas.hb_dgdl, 30, 250)?;
        opt("gas.hco3_40_dmmol", gas.hco3_40_dmmol, 50, 600)?;
        opt("gas.low_vq_pct", gas.low_vq_pct, 0, 80)?;
        opt("gas.low_vq_m_x10", gas.low_vq_m_x10, 10, 60)?;
        check_shunt(
            "gas",
            gas.shunt_fixed_pct,
            gas.shunt_recruitable_pct,
            gas.popen_ccm,
            gas.pclosed_ccm,
        )?;
        let circulation = self.circulation.clone().unwrap_or_default();
        opt(
            "circulation.cardiac_output_mlpm",
            circulation.cardiac_output_mlpm,
            1000,
            15_000,
        )?;
        opt("circulation.map_mmhg", circulation.map_mmhg, 30, 200)?;
        opt("circulation.hr_bpm", circulation.hr_bpm, 30, 160)?;
        opt("circulation.volume_pct", circulation.volume_pct, 25, 400)?;
        opt(
            "circulation.pulse_pressure_mmhg",
            circulation.pulse_pressure_mmhg,
            15,
            120,
        )?;
        Ok(())
    }

    fn check_effort(&self) -> Result<(), SimError> {
        if let Some(v) = &self.variability {
            in_range("variability.effort_cv_pct", v.effort_cv_pct.into(), 0, 30)?;
            in_range("variability.period_cv_pct", v.period_cv_pct.into(), 0, 20)?;
            in_range("variability.ti_cv_pct", v.ti_cv_pct.into(), 0, 30)?;
            in_range(
                "variability.lung_cv_permil",
                v.lung_cv_permil.into(),
                0,
                100,
            )?;
            in_range("variability.cardiac_ccm", v.cardiac_ccm.into(), 0, 50)?;
        }
        let Some(effort) = &self.effort else {
            if self.drive.is_some() {
                return fail("drive を書くときは effort も要ります".to_string());
            }
            return Ok(());
        };
        in_range("effort.f0_bpm", effort.f0_bpm.into(), 4, 40)?;
        in_range("effort.ti_ms", effort.ti_ms.into(), 300, 3000)?;
        in_range("effort.pmus1_ccm", effort.pmus1_ccm.into(), 0, 4000)?;
        in_range("effort.pcap_ccm", effort.pcap_ccm.into(), 100, 6000)?;
        in_range("effort.tau_c_ms", effort.tau_c_ms.into(), 20, 1000)?;
        in_range("effort.tau_r_ms", effort.tau_r_ms.into(), 20, 500)?;
        in_range("effort.pexp_ccm", effort.pexp_ccm.into(), 0, 800)?;
        in_range(
            "effort.variability_pct",
            effort.variability_pct.into(),
            0,
            10,
        )?;
        // いちばん短い周期(駆動が上限・ゆらぎが短い側)でも、前の努力の弛緩が次の努力の始まりまでに消えていること。
        // 努力は 1 つずつ持つ(重なりを持たない)ので、重なる組み合わせは症例のエラーにする。4 時定数で 2 % 未満
        // (`variability` を書いた症例の周期のゆらぎは、この長さより短くならないよう Patient が止める)
        let shortest_ms = 60_000 * (100 - i64::from(effort.variability_pct))
            / (2 * i64::from(effort.f0_bpm) * 100);
        let needed_ms = i64::from(effort.ti_ms) + 4 * i64::from(effort.tau_r_ms);
        if shortest_ms < needed_ms {
            return fail(format!(
                "effort: いちばん短い周期({shortest_ms} ms)が ti_ms + 4 × tau_r_ms({needed_ms} ms)より短いです"
            ));
        }

        let drive = self.drive_config();
        in_range("drive.sigma_pct", drive.sigma_pct().into(), 0, 100)?;
        in_range("drive.d0_pct", drive.d0_pct().into(), -100, 200)?;
        in_range("drive.pset_dmmhg", drive.pset_dmmhg().into(), 300, 800)?;
        in_range("drive.paco2_dmmhg", drive.paco2_dmmhg().into(), 100, 1500)?;
        in_range("drive.spo2_permil", drive.spo2_permil().into(), 500, 1000)?;
        in_range("drive.collapse_pct", drive.collapse_pct().into(), 0, 1000)?;
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn patient(sex: Sex, height_cm: u32) -> Patient {
        Patient {
            kind: PatientKind::Human,
            sex: Some(sex),
            height_cm: Some(height_cm),
            compliance_ulpc: None,
            resistance_cres: None,
            age_years: None,
            weight_kg: None,
            course: None,
        }
    }

    /// 予測体重の式(仕様書「設定項目」)
    #[test]
    fn predicted_body_weight() {
        assert_eq!(patient(Sex::Male, 170).pbw_g(), 66_016);
        assert_eq!(patient(Sex::Female, 170).pbw_g(), 61_516);
        assert_eq!(patient(Sex::Female, 155).pbw_g(), 47_866);
    }
}
