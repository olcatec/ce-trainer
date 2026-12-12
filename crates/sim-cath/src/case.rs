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
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Stump {
    Tapered,
    Blunt,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Calcification {
    None,
    Mild,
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
