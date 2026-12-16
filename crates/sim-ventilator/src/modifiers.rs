//! 途中の出来事と機器の外の操作が、力学と患者に効く形。整数だけで持つ。
//!
//! 出来事と操作の状態(整数)から、毎刻みこの値を作り、前の刻みと違うときだけ力学の係数を作り直す
//! (`Plant::apply`・`Patient::apply`)。この値そのものは状態ではない(もとの状態がハッシュに入る)。

use crate::lung::MAX_COMPARTMENTS;
use crate::scenario::{Humidifier, LeakConfig, Scenario};

/// 千分率の「変えない」
pub const PERMIL: u32 = 1000;

/// 流量の揺れ(回路の水・痰)
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Wobble {
    /// 振幅(mL/min)
    pub amp_mlpm: u32,
    /// 周波数(0.1 Hz)
    pub freq_dhz: u32,
    /// 位相(1 周期の千分率)
    pub phase_permil: u32,
}

/// 力学(肺・チューブ・回路)に効く値
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Modifiers {
    /// 区画ごとの気道抵抗の倍率(千分率)
    pub airway_permil: [u32; MAX_COMPARTMENTS],
    /// 流量の頭打ちの `q0`・`g` の倍率(千分率)
    pub q0_permil: u32,
    pub g_permil: u32,
    /// チューブの内腔の径 `Deff`(µm)
    pub deff_um: u32,
    /// 人工鼻の抵抗 `Rhme`(0.01 cmH2O/(L/s))
    pub rhme_cres: u32,
    /// 呼気の枝と呼気弁の抵抗 `Rexv`(0.01 cmH2O/(L/s))
    pub rexv_cres: u32,
    /// カフ漏れ・回路のリーク(無ければ漏れない)
    pub cuff_leak: Option<LeakConfig>,
    pub circuit_leak: Option<LeakConfig>,
    /// NPPV のマスクの縁の意図しないリーク(Y ピースの圧で漏れる。無ければ漏れない)
    pub mask_leak: Option<LeakConfig>,
    /// 回路が外れている(`Py` を 0 に固定する)
    pub disconnected: bool,
    /// Y ピースをふさいでいる(Y ピースから先へ流れない)
    pub y_occluded: bool,
    /// 肺の圧–量曲線の `b` の倍率・胸壁のコンプライアンスの倍率(千分率)
    pub lung_b_permil: u32,
    pub chest_compliance_permil: u32,
    /// 区画ごとの、肺から胸腔へ漏れる係数 `gpx`(経肺圧 1 cmH2O あたりの µL/s)
    pub gpx_ul_per_s_cmh2o: [u32; MAX_COMPARTMENTS],
    /// 回路の水の揺れ・痰の揺れ
    pub water: Option<Wobble>,
    pub sputum: Option<Wobble>,
}

impl Modifiers {
    /// 症例のままの値(出来事も操作も無いとき)
    pub fn base(scenario: &Scenario) -> Self {
        let tube = scenario.tube.as_ref();
        Modifiers {
            airway_permil: [PERMIL; MAX_COMPARTMENTS],
            q0_permil: PERMIL,
            g_permil: PERMIL,
            deff_um: tube.map_or(0, |tube| tube.deff_dmm() * 100),
            rhme_cres: tube.map_or(0, |tube| match tube.humidifier {
                Humidifier::Hme { rhme_cres } => rhme_cres,
                Humidifier::Heated => 0,
            }),
            rexv_cres: scenario.circuit.rexv_cres,
            cuff_leak: tube.and_then(|tube| tube.cuff_leak),
            circuit_leak: scenario.circuit.leak,
            mask_leak: scenario.mask.as_ref().and_then(|mask| mask.leak),
            disconnected: false,
            y_occluded: false,
            lung_b_permil: PERMIL,
            chest_compliance_permil: PERMIL,
            gpx_ul_per_s_cmh2o: [0; MAX_COMPARTMENTS],
            water: None,
            sputum: None,
        }
    }
}

/// 患者(努力と駆動)に効く値
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct PatientMods {
    /// 鎮静の深さ `σ`(千分率)
    pub sigma_permil: u32,
    /// 駆動の上乗せ `D0`(千分率)
    pub d0_permil: i32,
    /// 駆動が 1 のときの強さ `Pmus1`(0.01 cmH2O)
    pub pmus1_ccm: u32,
    /// CO2 の産生の倍率(千分率。発熱・敗血症など。酸素の消費も同じ割合で変わる)
    pub vco2_permil: u32,
}

impl PatientMods {
    /// 症例のままの値。吸気努力の無い症例は、全部 0
    pub fn base(scenario: &Scenario) -> Self {
        let drive = scenario.drive_config();
        PatientMods {
            sigma_permil: drive.sigma_pct() * 10,
            d0_permil: drive.d0_pct() * 10,
            pmus1_ccm: scenario.effort.as_ref().map_or(0, |e| e.pmus1_ccm),
            vco2_permil: PERMIL,
        }
    }
}

/// `from` から `to` へ、千分率 `progress_permil` だけ進んだ値(整数。四捨五入)
pub fn lerp(from: i64, to: i64, progress_permil: u32) -> i64 {
    let p = i64::from(progress_permil.min(PERMIL));
    from + crate::units::div_round((to - from) * p, i64::from(PERMIL))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn lerp_ends_and_middle() {
        assert_eq!(lerp(1000, 3000, 0), 1000);
        assert_eq!(lerp(1000, 3000, 500), 2000);
        assert_eq!(lerp(1000, 3000, 1000), 3000);
        assert_eq!(lerp(1000, 3000, 5000), 3000);
        assert_eq!(lerp(800, 550, 500), 675);
        assert_eq!(lerp(-100, 200, 333), 0);
    }
}
