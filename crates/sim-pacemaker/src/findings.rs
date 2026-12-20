//! 利用者が見分けた所見(自己調律と、機器・リードの問題)と、シナリオから出す正解。

use serde::{Deserialize, Serialize};

use crate::scenario::{AtrialRhythm, AvBlock, HeartConfig};

/// 洞結節の周期がこれより長ければ徐脈(60 回/分未満)
const BRADYCARDIA_CYCLE_MS: u32 = 1000;
/// 心房の周期がこれより短ければ心房頻拍(150 回/分より速い)
const TACHYCARDIA_CYCLE_MS: u32 = 400;

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Sinus {
    /// 洞調律(60 回/分以上)
    Normal,
    /// 洞徐脈・洞停止
    Bradycardia,
    /// 心房細動
    AtrialFibrillation,
    /// 心房頻拍
    AtrialTachycardia,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum AvConduction {
    Intact,
    /// 2 度房室ブロック(Wenckebach・Mobitz II・2:1)
    SecondDegree,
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

/// 機器・リードの問題
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Problem {
    #[default]
    None,
    /// 閾値の上昇・捕捉不全
    CaptureFailure,
    Undersensing,
    Oversensing,
    /// リードの断線(高いリード抵抗)
    LeadFracture,
    /// リードの絶縁不良(低いリード抵抗)
    InsulationFailure,
    /// 電池の消耗(交換の目安)
    BatteryDepletion,
    /// ペースメーカー起因性頻拍
    Pmt,
    /// ペースメーカー症候群(心室ペーシングと室房伝導)
    PacemakerSyndrome,
    /// 反復性非リエントリー性室房同期(逆行性の P 波が PVARP の中・次の心房の刺激が不応期で捕捉しない)
    Rnrvas,
}

impl Problem {
    fn code(self) -> u64 {
        self as u64
    }
}

/// 所見
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Rhythm {
    pub sinus: Sinus,
    pub av_conduction: AvConduction,
    pub intrinsic_ventricular: IntrinsicVentricular,
    pub problem: Problem,
}

impl Rhythm {
    /// シナリオの心臓の設定と、解説に書いた問題から、正解の所見を出す
    pub fn of(heart: &HeartConfig, problem: Problem) -> Self {
        let sinus = if heart.atrial_rhythm == AtrialRhythm::Af {
            Sinus::AtrialFibrillation
        } else if heart.sinus_cycle_ms < TACHYCARDIA_CYCLE_MS {
            Sinus::AtrialTachycardia
        } else if heart.atrial_rhythm == AtrialRhythm::Arrest
            || heart.sinus_cycle_ms > BRADYCARDIA_CYCLE_MS
            || heart.sinus_pause_every.is_some()
        {
            Sinus::Bradycardia
        } else {
            Sinus::Normal
        };
        let av_conduction = match heart.av_block {
            AvBlock::None => AvConduction::Intact,
            AvBlock::Wenckebach | AvBlock::Mobitz2 => AvConduction::SecondDegree,
            AvBlock::Complete => AvConduction::Blocked,
        };
        let intrinsic = av_conduction != AvConduction::Blocked || heart.escape_cycle_ms.is_some();
        Rhythm {
            sinus,
            av_conduction,
            intrinsic_ventricular: if intrinsic {
                IntrinsicVentricular::Present
            } else {
                IntrinsicVentricular::Absent
            },
            problem,
        }
    }

    /// 状態のハッシュに入れる数
    pub fn code(self) -> u64 {
        let sinus = self.sinus as u64;
        let av = self.av_conduction as u64;
        let intrinsic = self.intrinsic_ventricular as u64;
        1 + sinus + (av << 3) + (intrinsic << 5) + (self.problem.code() << 6)
    }
}
