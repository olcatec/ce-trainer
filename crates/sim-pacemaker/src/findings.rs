//! 利用者が見分けた自己調律(所見)と、シナリオの心臓の設定から出す正解。

use serde::{Deserialize, Serialize};

use crate::scenario::{AvBlock, HeartConfig};

/// 洞結節の周期がこれより長ければ徐脈(60 回/分未満)
const BRADYCARDIA_CYCLE_MS: u32 = 1000;

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Sinus {
    /// 60 回/分以上
    Normal,
    /// 60 回/分未満
    Bradycardia,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum AvConduction {
    Intact,
    /// 完全房室ブロック
    Blocked,
}

/// 刺激をやめたときに、自己の心室の拍(伝導か補充調律)が出るか
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum IntrinsicVentricular {
    Present,
    /// 出ない(ペースメーカー依存)
    Absent,
}

/// 自己調律の所見
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Rhythm {
    pub sinus: Sinus,
    pub av_conduction: AvConduction,
    pub intrinsic_ventricular: IntrinsicVentricular,
}

impl Rhythm {
    /// シナリオの心臓の設定から、正解の所見を出す
    pub fn of(heart: &HeartConfig) -> Self {
        let av_conduction = match heart.av_block {
            AvBlock::None => AvConduction::Intact,
            AvBlock::Complete => AvConduction::Blocked,
        };
        let intrinsic = av_conduction == AvConduction::Intact || heart.escape_cycle_ms.is_some();
        Rhythm {
            sinus: if heart.sinus_cycle_ms > BRADYCARDIA_CYCLE_MS {
                Sinus::Bradycardia
            } else {
                Sinus::Normal
            },
            av_conduction,
            intrinsic_ventricular: if intrinsic {
                IntrinsicVentricular::Present
            } else {
                IntrinsicVentricular::Absent
            },
        }
    }

    /// 状態のハッシュに入れる数
    pub fn code(self) -> u64 {
        let sinus = u64::from(self.sinus == Sinus::Bradycardia);
        let av = u64::from(self.av_conduction == AvConduction::Blocked);
        let intrinsic = u64::from(self.intrinsic_ventricular == IntrinsicVentricular::Absent);
        1 + sinus + (av << 1) + (intrinsic << 2)
    }
}
