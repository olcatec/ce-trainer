//! 病変のまわりの、木の枝ではない形: 石灰化・潰瘍のくぼみ・血栓・解離のフラップと偽腔・側副血行路。
//!
//! どれも中心線と太さの管(描く側は冠動脈と同じ、式で厚みを出す層)で、写り方の種類(`FeatureKind`)だけが違う。
//! 造影剤の時間は、木の点(anchor)から借りるか(病変の所)、自分で持つ(側副血行路)。形は表示用で、採点とハッシュには使わない。

use super::tree::TreeBranch;
use crate::geom::Vec3;
use crate::segment::Vessel;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum FeatureKind {
    /// 石灰化(骨のチャンネル)。造影剤によらず、造影の前から写る
    Calcium,
    /// 内腔とつながる所(潰瘍のくぼみ・側副血行路)。造影剤の流れのまま染まって流れ去る
    Lumen,
    /// 内腔の中の欠損(血栓・解離のフラップ)。その所の内腔の造影剤を引く(level が引く割合)
    Defect,
    /// 壁や内腔の外に入り、ゆっくり流れ去る造影剤(解離の偽腔・帽子状の染まり・血栓の染まり)
    Stain,
    /// 流れの止まった内腔(閉塞の手前)。内腔より遅く流れ去る分だけを足す
    Stagnant,
}

impl FeatureKind {
    /// 描く側へ渡す番号
    pub fn code(self) -> u32 {
        match self {
            FeatureKind::Calcium => 0,
            FeatureKind::Lumen => 1,
            FeatureKind::Defect => 2,
            FeatureKind::Stain => 3,
            FeatureKind::Stagnant => 4,
        }
    }
}

#[derive(Clone, Copy, Debug)]
pub struct FeaturePoint {
    pub position: Vec3,
    pub radius_mm: f64,
    /// 造影剤の時間と濃さを借りる木の点(枝・点の番号)。None なら arrival_ms と level をそのまま使う
    pub anchor: Option<(usize, usize)>,
    /// anchor の時間からの遅れ(ms。流れで進む時間)
    pub delay_ms: f64,
    /// 濃さの掛け目(anchor の濃さに掛ける。石灰化では骨に対する濃さ)
    pub level: f64,
    /// 造影剤が届くまでの時間(ms。届かなければ無限大)
    pub arrival_ms: f64,
    /// 届く濃さ
    pub density: f64,
}

impl FeaturePoint {
    /// 木の点から時間を借りる点
    pub fn anchored(
        position: Vec3,
        radius_mm: f64,
        anchor: (usize, usize),
        delay_ms: f64,
        level: f64,
    ) -> Self {
        FeaturePoint {
            position,
            radius_mm,
            anchor: Some(anchor),
            delay_ms,
            level,
            arrival_ms: f64::INFINITY,
            density: 0.0,
        }
    }

    /// 自分で時間を持つ点(側副血行路・石灰化)
    pub fn timed(position: Vec3, radius_mm: f64, arrival_ms: f64, level: f64) -> Self {
        FeaturePoint {
            position,
            radius_mm,
            anchor: None,
            delay_ms: 0.0,
            level,
            arrival_ms,
            density: level,
        }
    }
}

#[derive(Clone, Debug)]
pub struct Feature {
    pub kind: FeatureKind,
    /// どちらの冠動脈の造影で写るか
    pub vessel: Vessel,
    /// 流れ去るまでの時定数(ms。Stain と Stagnant だけ)。臨床の値が見つからないので目安(監修の前)
    pub washout_ms: f64,
    pub points: Vec<FeaturePoint>,
}

impl Feature {
    pub fn new(
        kind: FeatureKind,
        vessel: Vessel,
        washout_ms: f64,
        points: Vec<FeaturePoint>,
    ) -> Option<Self> {
        (points.len() >= 2).then_some(Feature {
            kind,
            vessel,
            washout_ms,
            points,
        })
    }
}

/// 木の点から借りる点の、時間と濃さを決める(流れの計算と側副血行路の後に呼ぶ)
pub fn settle(features: &mut [Feature], branches: &[TreeBranch]) {
    for feature in features {
        for point in &mut feature.points {
            if let Some((b, i)) = point.anchor {
                let anchor = &branches[b].points[i];
                point.arrival_ms = anchor.arrival_ms + point.delay_ms;
                point.density = anchor.density * point.level;
            }
        }
    }
}
