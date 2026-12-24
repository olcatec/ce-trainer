//! 患者の様子(画面の患者の人形と、解説に使う段階)。docs/specs/ventilator-screen.md「コアに足すもの」。
//!
//! 状態は持たない。いまの状態(鎮静の深さ・最後の吸気努力の強さ・駆動・最後の 60 秒の非同調指数・
//! SpO2・PaCO2・平均血圧・NPPV の患者リーク)から段階を出す。**閾値はすべて推定で、監修で決める。**
//! 胸とお腹の動きは段階にせず、画面が波形のチャンネル(換気量・吸気努力)から作る。

use serde::Serialize;

/// 鎮静の深さ σ がこれ未満なら深い鎮静(千分率)
const DEEP_SIGMA_PERMIL: i32 = 300;
/// これ未満なら浅い鎮静。以上は覚醒(千分率)
const LIGHT_SIGMA_PERMIL: i32 = 700;
/// 吸気努力の強さの段階の境(0.01 cmH2O): 0.5 未満は「なし」、10 以下は「ふつう」、10 を超えると「強い」、15 を超えると「とても強い」
/// (安静の自発呼吸の吸気努力は 5〜10 cmH2O が目安)
const EFFORT_STEPS_CCM: [i32; 3] = [50, 1001, 1501];
/// 最後の努力がこれより前に始まったなら、努力は無いとみなす(ms)
const EFFORT_RECENT_MS: u64 = 15_000;
/// 発汗の条件: PaCO2(0.1 mmHg)・SpO2(0.1 %)・平均血圧(mmHg)
const SWEAT_PACO2_DMMHG: i32 = 600;
const SWEAT_SPO2_PERMIL: i32 = 880;
const SWEAT_MAP_MMHG: i32 = 65;
/// チアノーゼの境(SpO2。0.1 %)
const CYANOSIS_SPO2_PERMIL: [i32; 2] = [850, 750];
/// 不穏の条件: 駆動(0.0001)と、最後の 60 秒の非同調指数(0.1 %。10 % 以上)
const AGITATION_DRIVE_E4: i64 = 15_000;
const AGITATION_ASYNCHRONY_PERMIL: u32 = 100;
/// マスクの縁の漏れの段階の境(患者リーク。mL/min)
const MASK_LEAK_MLPM: [i32; 2] = [20_000, 40_000];

/// 気道の確保の仕方
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum Interface {
    /// 気管チューブ
    Tube,
    /// NPPV のマスク
    Mask,
}

/// 意識(鎮静の深さから)
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum Consciousness {
    Deep,
    Light,
    Awake,
}

/// 患者の様子
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
pub struct PatientView {
    pub interface: Interface,
    pub consciousness: Consciousness,
    /// 吸気努力の強さ(0 なし・1 ふつう・2 強い・3 とても強い)
    pub effort: u8,
    /// 首と肩の呼吸補助筋を使っている(`effort` が 2 以上)
    pub accessory: bool,
    /// 発汗(0〜2)
    pub sweating: u8,
    /// チアノーゼ(0〜2)
    pub cyanosis: u8,
    /// 不穏(0〜2)
    pub agitation: u8,
    /// マスクの縁の漏れ(0〜2)。気管チューブでは 0
    pub mask_leak: u8,
}

/// 段階を出す材料
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct AppearanceInput {
    pub interface: Interface,
    /// 鎮静の深さ σ(千分率)。吸気努力の無い症例は無い(深い鎮静・筋弛緩として扱う)
    pub sigma_permil: Option<i32>,
    /// 最後の努力の強さ(0.01 cmH2O)。最後の努力が無い・止まっている・古いなら無い
    pub last_effort_ccm: Option<i32>,
    /// 駆動(0.0001)
    pub drive_e4: i64,
    /// 最後の 60 秒の非同調指数(0.1 %)
    pub asynchrony_permil: Option<u32>,
    pub spo2_permil: i32,
    pub paco2_dmmhg: i32,
    pub map_mmhg: i32,
    /// NPPV の患者リーク(最後の 60 秒の平均。mL/min)
    pub patient_leak_mlpm: Option<i32>,
}

/// 最後の努力を「いま」の努力とみなすか(始まりからの経過で決める)
pub fn effort_is_recent(start_clock: u64, clock: u64) -> bool {
    clock.saturating_sub(start_clock) < EFFORT_RECENT_MS
}

/// 段階を出す
pub fn appearance(input: &AppearanceInput) -> PatientView {
    let consciousness = match input.sigma_permil {
        Some(sigma) if sigma >= LIGHT_SIGMA_PERMIL => Consciousness::Awake,
        Some(sigma) if sigma >= DEEP_SIGMA_PERMIL => Consciousness::Light,
        _ => Consciousness::Deep,
    };
    let effort = input.last_effort_ccm.map_or(0, |pk| {
        EFFORT_STEPS_CCM.iter().filter(|&&step| pk >= step).count() as u8
    });
    let sweating = [
        input.paco2_dmmhg > SWEAT_PACO2_DMMHG,
        input.spo2_permil < SWEAT_SPO2_PERMIL,
        input.map_mmhg < SWEAT_MAP_MMHG,
        effort >= 3,
    ]
    .iter()
    .filter(|&&hit| hit)
    .count()
    .min(2) as u8;
    let cyanosis = CYANOSIS_SPO2_PERMIL
        .iter()
        .filter(|&&step| input.spo2_permil < step)
        .count() as u8;
    let agitation = if consciousness == Consciousness::Awake {
        [
            input.drive_e4 > AGITATION_DRIVE_E4,
            input
                .asynchrony_permil
                .is_some_and(|index| index >= AGITATION_ASYNCHRONY_PERMIL),
        ]
        .iter()
        .filter(|&&hit| hit)
        .count() as u8
    } else {
        0
    };
    let mask_leak = match (input.interface, input.patient_leak_mlpm) {
        (Interface::Mask, Some(leak)) => {
            MASK_LEAK_MLPM.iter().filter(|&&step| leak >= step).count() as u8
        }
        _ => 0,
    };
    PatientView {
        interface: input.interface,
        consciousness,
        effort,
        accessory: effort >= 2,
        sweating,
        cyanosis,
        agitation,
        mask_leak,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn calm() -> AppearanceInput {
        AppearanceInput {
            interface: Interface::Tube,
            sigma_permil: Some(1000),
            last_effort_ccm: Some(500),
            drive_e4: 10_000,
            asynchrony_permil: Some(0),
            spo2_permil: 970,
            paco2_dmmhg: 400,
            map_mmhg: 80,
            patient_leak_mlpm: None,
        }
    }

    #[test]
    fn calm_patient_shows_nothing() {
        let view = appearance(&calm());
        assert_eq!(view.consciousness, Consciousness::Awake);
        assert_eq!(view.effort, 1);
        assert!(!view.accessory);
        assert_eq!(
            (view.sweating, view.cyanosis, view.agitation, view.mask_leak),
            (0, 0, 0, 0)
        );
    }

    #[test]
    fn sedation_steps() {
        let at = |sigma| {
            appearance(&AppearanceInput {
                sigma_permil: sigma,
                ..calm()
            })
            .consciousness
        };
        assert_eq!(at(Some(299)), Consciousness::Deep);
        assert_eq!(at(Some(300)), Consciousness::Light);
        assert_eq!(at(Some(699)), Consciousness::Light);
        assert_eq!(at(Some(700)), Consciousness::Awake);
        assert_eq!(at(None), Consciousness::Deep);
    }

    #[test]
    fn effort_steps_and_accessory_muscles() {
        let at = |pk| {
            appearance(&AppearanceInput {
                last_effort_ccm: pk,
                ..calm()
            })
        };
        assert_eq!(at(None).effort, 0);
        assert_eq!(at(Some(49)).effort, 0);
        assert_eq!(at(Some(50)).effort, 1);
        assert_eq!(at(Some(1000)).effort, 1);
        assert_eq!(at(Some(1001)).effort, 2);
        assert!(at(Some(1001)).accessory);
        assert_eq!(at(Some(1500)).effort, 2);
        assert_eq!(at(Some(1501)).effort, 3);
        // とても強い努力は、それだけで発汗 1
        assert_eq!(at(Some(1501)).sweating, 1);
    }

    #[test]
    fn sweating_counts_causes_up_to_two() {
        let view = appearance(&AppearanceInput {
            paco2_dmmhg: 601,
            spo2_permil: 879,
            map_mmhg: 64,
            ..calm()
        });
        assert_eq!(view.sweating, 2);
        let view = appearance(&AppearanceInput {
            paco2_dmmhg: 600,
            map_mmhg: 64,
            ..calm()
        });
        assert_eq!(view.sweating, 1);
    }

    #[test]
    fn cyanosis_steps() {
        let at = |spo2| {
            appearance(&AppearanceInput {
                spo2_permil: spo2,
                ..calm()
            })
            .cyanosis
        };
        assert_eq!(at(850), 0);
        assert_eq!(at(849), 1);
        assert_eq!(at(749), 2);
    }

    #[test]
    fn agitation_needs_awake_patient() {
        let distressed = AppearanceInput {
            drive_e4: 15_001,
            asynchrony_permil: Some(100),
            ..calm()
        };
        assert_eq!(appearance(&distressed).agitation, 2);
        let sedated = AppearanceInput {
            sigma_permil: Some(500),
            ..distressed
        };
        assert_eq!(appearance(&sedated).agitation, 0);
        let few = AppearanceInput {
            asynchrony_permil: Some(99),
            ..distressed
        };
        assert_eq!(appearance(&few).agitation, 1);
    }

    #[test]
    fn mask_leak_only_with_mask() {
        let tube = AppearanceInput {
            patient_leak_mlpm: Some(50_000),
            ..calm()
        };
        assert_eq!(appearance(&tube).mask_leak, 0);
        let at = |leak| {
            appearance(&AppearanceInput {
                interface: Interface::Mask,
                patient_leak_mlpm: Some(leak),
                ..calm()
            })
            .mask_leak
        };
        assert_eq!(at(19_999), 0);
        assert_eq!(at(20_000), 1);
        assert_eq!(at(40_000), 2);
    }

    #[test]
    fn recent_effort_window() {
        assert!(effort_is_recent(1_000, 15_999));
        assert!(!effort_is_recent(1_000, 16_000));
    }
}
