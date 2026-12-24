//! 胸部の状態(docs/models/ventilator.md「検査の記録」の胸部の状態)。レントゲンの絵と、終えた後の解説に使う。
//!
//! - プレイ中は読めない(`Sim::chest_view` は `finish` の後だけ)。隠れた原因(気胸の側・チューブの先の位置)が分かるため。
//! - レントゲンの記録は、撮った後の最初の吸気の終わりにこの写しを取る(`snapshot`)。症例の前の写真は、開始時点の写しに
//!   症例の上書きを当てたもの(`records`)。
//! - 判定の閾値は【独自】。

use serde::{Deserialize, Serialize};

use crate::lung::{Lung, MAX_COMPARTMENTS};
use crate::modifiers::{Modifiers, PERMIL};
use crate::plant::Continuous;
use crate::scenario::{Scenario, Side};
use crate::units::round_i64;

/// 含気が、力を抜いたときの量(FRC の取り分)のこの割合(千分率)以上なら「過膨張」
pub const HYPERINFLATED_PERMIL: i64 = 1400;
/// 気道抵抗の倍率がこれ以上(千分率)の区画は「換気されていない」(片肺挿管で閉じた側)
pub const CLOSED_AIRWAY_PERMIL: u32 = 100 * PERMIL;

/// 陰影の型(症例の型。`lung.opacity`)
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Opacity {
    /// なし
    #[default]
    None,
    /// 両側のびまん性(ARDS など)
    DiffuseBilateral,
    /// 肺門の周り(心原性の肺水腫など)
    Perihilar,
}

impl Opacity {
    pub fn code(self) -> u64 {
        match self {
            Opacity::None => 0,
            Opacity::DiffuseBilateral => 1,
            Opacity::Perihilar => 2,
        }
    }
}

/// ガス交換から出す、胸部の状態の材料(区画の含気とシャントの割合)
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct GasShadow {
    /// 区画の含気(‰。ガス交換の「区画の含気」)
    pub aerated_permil: [i64; MAX_COMPARTMENTS],
    /// シャントの割合(‰)
    pub shunt_permil: i64,
}

/// チューブの先の位置
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
pub struct TubeTip {
    /// 口角での深さ(mm)
    pub depth_mm: i32,
    /// 先端から気管分岐部までの距離(mm)。負は分岐部を越えている
    pub tip_to_carina_mm: i32,
    /// 右の主気管支に入っている
    pub right_mainstem: bool,
}

/// 区画(右か左)の状態
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
pub struct Zone {
    /// 2 区画の肺は右・左。1 区画の肺(とテスト肺)は無い
    pub side: Option<Side>,
    /// 肺の量: 区画の気体の量 ÷ 力を抜いたときの量(千分率)
    pub aeration_permil: i64,
    /// 区画の含気(‰。ガス交換の「区画の含気」= 換気されて開いている割合。テスト肺は 1000)
    pub aerated_permil: i64,
    /// 換気されている(気道が閉じていない)
    pub ventilated: bool,
    pub hyperinflated: bool,
    /// その側の胸腔にたまった空気(mL)
    pub pneumothorax_ml: i64,
}

/// 胸部の状態の写し
#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
pub struct ChestView {
    /// チューブ(テスト肺は無い)
    pub tube: Option<TubeTip>,
    pub zones: Vec<Zone>,
    /// 縦隔の偏り: 気胸の側の胸腔内圧の上がり(0.01 cmH2O。右・左)
    pub pleural_rise_ccm: [i64; MAX_COMPARTMENTS],
    /// 陰影の型(症例の型)と、強さに使うシャントの割合(‰)
    pub opacity: Opacity,
    pub shunt_permil: i64,
    /// NPPV のマスクと回路(いまは挿管だけなので false)
    pub nppv: bool,
}

impl ChestView {
    /// 状態のハッシュに入れる(整数だけ)
    pub fn hash_into(&self, h: &mut crate::hash::Fnv) {
        h.write_bool(self.tube.is_some());
        if let Some(tube) = self.tube {
            h.write_u64(i64::from(tube.depth_mm) as u64);
            h.write_u64(i64::from(tube.tip_to_carina_mm) as u64);
            h.write_bool(tube.right_mainstem);
        }
        h.write_u64(self.zones.len() as u64);
        for zone in &self.zones {
            h.write_opt(zone.side.map(|side| side.index() as u64));
            h.write_u64(zone.aeration_permil as u64);
            h.write_u64(zone.aerated_permil as u64);
            h.write_bool(zone.ventilated);
            h.write_bool(zone.hyperinflated);
            h.write_u64(zone.pneumothorax_ml as u64);
        }
        for rise in self.pleural_rise_ccm {
            h.write_u64(rise as u64);
        }
        h.write_u64(self.opacity.code());
        h.write_u64(self.shunt_permil as u64);
        h.write_bool(self.nppv);
    }
}

/// いまの胸部の状態の写しを取る。`advance_mm` は片肺挿管でチューブが深く入っている長さ、
/// `shadow` はガス交換の含気とシャント(テスト肺は無い)
pub fn snapshot(
    scenario: &Scenario,
    lung: &Lung,
    state: &Continuous,
    applied: &Modifiers,
    advance_mm: u32,
    shadow: Option<GasShadow>,
) -> ChestView {
    let two = lung.compartments.len() == MAX_COMPARTMENTS;
    let rise = lung.pleural_air_cmh2o(&state.vpx_l);
    let zones = lung
        .compartments
        .iter()
        .enumerate()
        .map(|(index, compartment)| {
            let relaxed_l = compartment.w * lung.frc_l;
            let gas_l = relaxed_l + state.v_l[index];
            let aeration_permil = if relaxed_l > 0.0 {
                round_i64(gas_l.max(0.0) / relaxed_l * 1000.0)
            } else {
                PERMIL.into()
            };
            Zone {
                side: two.then_some(if index == 0 { Side::Right } else { Side::Left }),
                aeration_permil,
                aerated_permil: shadow.map_or(PERMIL.into(), |shadow| shadow.aerated_permil[index]),
                ventilated: applied.airway_permil[index] < CLOSED_AIRWAY_PERMIL,
                hyperinflated: aeration_permil >= HYPERINFLATED_PERMIL,
                pneumothorax_ml: round_i64(state.vpx_l[index] * 1000.0),
            }
        })
        .collect();
    let tube = scenario.tube.as_ref().map(|tube| {
        let advance = i32::try_from(advance_mm).unwrap_or(0);
        let tip = i32::try_from(tube.tip_to_carina_mm).unwrap_or(0) - advance;
        TubeTip {
            depth_mm: i32::try_from(tube.depth_mm).unwrap_or(0) + advance,
            tip_to_carina_mm: tip,
            right_mainstem: tip < 0,
        }
    });
    ChestView {
        tube,
        zones,
        pleural_rise_ccm: [round_i64(rise[0] * 100.0), round_i64(rise[1] * 100.0)],
        opacity: scenario
            .lung
            .as_ref()
            .and_then(|lung| lung.opacity)
            .unwrap_or_default(),
        shunt_permil: shadow.map_or(0, |shadow| shadow.shunt_permil),
        // マスク・回路: NPPV(マスクの症例)か
        nppv: scenario.mask.is_some(),
    }
}
