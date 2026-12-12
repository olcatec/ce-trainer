//! 症例(= scenarios/cath/*.yaml を JSON にしたもの)。値は整数(0.1 mm・0.1 度・ms・%)で持つ。
//!
//! 形の検査は serde(知らない項目を断る)、値と組み合わせの検査は `check`(case_check.rs)。

use serde::{Deserialize, Serialize};

use crate::anatomy::HeartPose;
use crate::error::CathError;
use crate::segment::{Dominance, Segment, Vessel};

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Case {
    /// 症例の番号(`ca-001`)。内容を表さない
    pub id: String,
    pub version: u32,
    /// 必ず "cath"
    pub sim: String,
    /// 形のばらつき・ゆらぎの種(10 進の文字列。JSON の数の精度に頼らない)
    pub seed: String,
    pub anatomy: Anatomy,
    pub patient: Patient,
    pub injection: Injection,
    pub view: View,
    pub clip: Clip,
    pub lesions: Vec<Lesion>,
    /// 左室の壁運動(省くと冠動脈の木から自動。見た目だけで、正解とハッシュには入れない)
    #[serde(default)]
    pub wall: Wall,
    pub quiz: Quiz,
    #[serde(default)]
    pub debrief: Option<serde_json::Value>,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Anatomy {
    pub dominance: Dominance,
    /// 血管ごとの大きさ(100 が標準)
    pub size_pct: VesselSizes,
    /// 蛇行の強さ(0: なし〜100)
    pub tortuosity_pct: u32,
    /// 心臓の大きさと傾き(省くと標準。見た目だけで、正解とハッシュには入れない)
    #[serde(default)]
    pub heart: HeartPose,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct VesselSizes {
    pub lad: u32,
    pub lcx: u32,
    pub rca: u32,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Breath {
    /// 息止め(ごく小さな動きだけ)
    Hold,
    /// 安静の呼吸
    Quiet,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Patient {
    pub heart_rate_bpm: u32,
    /// RR 間隔のゆらぎの幅(ms)
    pub rr_jitter_ms: u32,
    pub breath: Breath,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Injection {
    pub vessel: Vessel,
    /// 造影剤の量(µL)
    pub volume_ul: u32,
    pub duration_ms: u32,
    /// 動画の始まりから注入までの時間
    pub start_ms: u32,
    /// バルサルバ洞への逆流を描くか
    pub reflux: bool,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct View {
    /// LAO が正・RAO が負(0.1 度。DICOM の符号)
    pub lao_ddeg: i32,
    /// 頭側(CRA)が正・尾側(CAU)が負(0.1 度)
    pub cranial_ddeg: i32,
    /// 検出器の視野の 1 辺(mm)
    pub fov_mm: u32,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Clip {
    pub fps: u32,
    pub duration_ms: u32,
    pub size_px: u32,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum LesionKind {
    Stenosis,
    /// 慢性完全閉塞
    Cto,
    /// 急性の閉塞(側副血行路なし)
    AcuteOcclusion,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Lesion {
    pub segment: Segment,
    pub kind: LesionKind,
    /// 区域の中の位置(0: 始まり〜100: 終わり)
    pub position_pct: u32,
    /// 狭窄度(AHA の 25・50・75・90・99・100)
    pub severity_pct: u32,
    /// 病変の長さ(0.1 mm)
    pub length_dmm: u32,
    /// 偏心(0: 同心〜100)
    pub eccentricity_pct: u32,
    #[serde(default)]
    pub cto: Option<Cto>,
    /// 内腔の形(Ambrose。プラークの中身は造影では分からないので、形で表す)
    #[serde(default)]
    pub morphology: Morphology,
    /// 石灰化(CTO では cto.calcification と強い方を使う)
    #[serde(default)]
    pub calcification: Calcification,
    /// TIMI の血栓の分類(0: なし〜5: 閉塞)
    #[serde(default)]
    pub thrombus: u32,
    /// 解離(NHLBI の A〜F・SCAD の 1〜4)
    #[serde(default)]
    pub dissection: Option<Dissection>,
}

/// 病変の内腔の形(Ambrose 1985 の分類と、その後の造影の形の分類から)
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Morphology {
    /// 滑らか(同心・偏心の I 型)
    #[default]
    Smooth,
    /// ふちが不整(II 型)
    Irregular,
    /// 潰瘍(くぼみに造影剤が入る)
    Ulcerated,
    /// 張り出した縁(近位の肩が切り立ち、その下に造影剤が回る)
    Overhanging,
    /// 多発の不整(III 型)
    Multiple,
}

/// 解離の型。NHLBI の A〜F(主にカテーテル・バルーンによる)と、SCAD(特発性冠動脈解離)の 1〜4(Saw の分類)
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Dissection {
    /// 内腔の中の細い透亮線。造影剤の残りは無い
    NhlbiA,
    /// 透亮線で隔てた二重の内腔
    NhlbiB,
    /// 内腔の外の帽子状の造影剤。流れ去った後も残る
    NhlbiC,
    /// らせん状の欠損
    NhlbiD,
    /// 新しく出て、残る欠損
    NhlbiE,
    /// 閉塞
    NhlbiF,
    /// 1 型: 複数の内腔・壁の染まり
    Scad1,
    /// 2A 型: 20 mm を超える長い滑らかな狭窄(先は正常)
    Scad2a,
    /// 2B 型: 長い滑らかな狭窄が、枝の先まで続く
    Scad2b,
    /// 3 型: 20 mm 未満の限局した狭窄(動脈硬化と見分けにくい)
    Scad3,
    /// 4 型: 閉塞
    Scad4,
}

impl Dissection {
    /// 閉塞する型か
    pub fn occludes(self) -> bool {
        matches!(self, Dissection::NhlbiF | Dissection::Scad4)
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Stump {
    Tapered,
    Blunt,
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, PartialOrd, Ord, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Calcification {
    #[default]
    None,
    /// 中等度: 拍動で動くときだけ見える
    Mild,
    /// 高度: 造影の前から、血管の両側に平行な 2 本の線(tram track)
    Severe,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Cto {
    pub stump: Stump,
    pub calcification: Calcification,
    /// 閉塞の中に 45 度を超える屈曲があるか(J-CTO)
    pub bend_gt45: bool,
    /// ブリッジ側副の本数
    pub bridging: u32,
    #[serde(default)]
    pub collaterals: Vec<Collateral>,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum CollateralKind {
    Septal,
    Epicardial,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Collateral {
    pub kind: CollateralKind,
    /// 供血する側の区域
    pub donor: Segment,
    /// 受ける側(閉塞の先)の区域
    pub recipient: Segment,
    /// Werner の CC 分類(0〜2)
    pub werner_cc: u32,
    /// Rentrop 分類(0〜3)
    pub rentrop: u32,
}

/// 左室の壁運動。倍率は冠動脈の木(病変の先の血流・側副血行路)から自動で決め、梗塞と区域ごとの上書きをここに書く
#[derive(Clone, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Wall {
    #[serde(default)]
    pub infarcts: Vec<Infarct>,
    /// AHA 17 区域ごとの上書き(梗塞と血流からの値に代える)
    #[serde(default)]
    pub overrides: Vec<WallOverride>,
}

/// 心筋梗塞: 責任病変の冠動脈の区域の、その位置より先の灌流域
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Infarct {
    pub segment: Segment,
    /// 区域の中の位置(0: 始まり〜100: 終わり)
    pub position_pct: u32,
    /// 壁の厚さのうち梗塞の割合(%。0〜100)
    pub transmural_pct: u32,
    pub phase: InfarctPhase,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum InfarctPhase {
    /// 急性期(梗塞でない領域が少し過収縮する)
    Acute,
    /// 慢性期
    Chronic,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct WallOverride {
    /// AHA 17 区域の番号(1〜17)
    pub lv_segment: u32,
    pub motion: WallMotion,
}

/// 壁運動の段階
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum WallMotion {
    Normal,
    Hypokinesis,
    SevereHypokinesis,
    Akinesis,
    Dyskinesis,
}

impl WallMotion {
    /// 収縮の倍率(正常 1・無収縮 0・奇異性はマイナス)。値は推定(監修待ち)
    pub fn factor(self) -> f64 {
        match self {
            WallMotion::Normal => 1.0,
            WallMotion::Hypokinesis => 0.6,
            WallMotion::SevereHypokinesis => 0.3,
            WallMotion::Akinesis => 0.0,
            WallMotion::Dyskinesis => -0.3,
        }
    }
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Quiz {
    /// 正解の区域
    pub answer: Vec<Segment>,
    /// 正解として受け付ける区域(境目の病変では隣も入れる)。answer を含む
    pub accept: Vec<Segment>,
    /// 難しさ(1〜3)
    pub tier: u32,
}

impl Case {
    /// JSON から読み、形と値を確かめる
    pub fn from_json(json: &str) -> Result<Self, CathError> {
        let case: Case = serde_json::from_str(json).map_err(|e| CathError::Case(e.to_string()))?;
        case.check()?;
        Ok(case)
    }

    /// 種を数にする(`check` が、数として読めることを先に確かめている)
    pub fn seed_value(&self) -> u64 {
        self.seed.parse().unwrap_or(0)
    }
}
