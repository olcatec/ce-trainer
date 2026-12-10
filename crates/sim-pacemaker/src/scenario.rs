//! シナリオ(JSON)の形。単位は名前の末尾に書く(`_ms`・`_cv`・`_us`・`_uv`・`_ohm`)。

use serde::Deserialize;

use crate::error::SimError;

#[derive(Clone, Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Debrief {
    pub diagnosis: String,
    pub explanation: String,
}

#[derive(Clone, Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Scenario {
    pub id: String,
    pub version: u32,
    pub sim: String,
    /// 終了した後に画面が見せる解説(コアは使わない)
    pub debrief: Debrief,
    /// 機器が覚えている記録(自動測定の推移・イベント・電池)。
    /// インテロゲートの後のホームの画面が見せる。コアは使わない。形はスキーマで検査する。
    #[serde(default)]
    pub history: Option<serde_json::Value>,
    pub heart: HeartConfig,
    pub leads: Leads,
    pub device: DeviceConfig,
    pub rubric: Rubric,
}

#[derive(Clone, Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct HeartConfig {
    /// 洞結節の周期
    pub sinus_cycle_ms: u32,
    /// 心房の不応期
    pub a_erp_ms: u32,
    pub av_block: AvBlock,
    /// 房室伝導時間(`av_block` が `none` のときに要る)
    #[serde(default)]
    pub av_conduction_ms: Option<u32>,
    /// 心室の不応期
    pub v_erp_ms: u32,
    /// 補充調律の周期。無ければ補充調律なし(ペースメーカー依存)
    #[serde(default)]
    pub escape_cycle_ms: Option<u32>,
    /// ペーシングで捕捉していた後の最初の補充収縮を遅らせる時間
    #[serde(default)]
    pub overdrive_suppression_ms: u32,
    /// 捕捉の後この時間の中に自己の興奮が届けばフュージョン
    pub fusion_window_ms: u32,
    /// 自己の興奮の後この時間の中の刺激は偽フュージョン
    pub pseudofusion_window_ms: u32,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum AvBlock {
    None,
    Complete,
}

#[derive(Clone, Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Leads {
    #[serde(default)]
    pub a: Option<Lead>,
    pub v: Lead,
}

#[derive(Clone, Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Lead {
    /// 基電流(0.01 V)
    pub rheobase_cv: u32,
    /// 時値(µs)
    pub chronaxie_us: u32,
    /// 閾値の上下この幅の中は確率で捕捉する。0 なら閾値ちょうどで切り替わる
    pub capture_band_cv: u32,
    /// R 波の波高(µV)。心室リードに要る
    #[serde(default)]
    pub r_wave_uv: Option<u32>,
    /// P 波の波高(µV)。心房リードに要る
    #[serde(default)]
    pub p_wave_uv: Option<u32>,
    pub impedance_ohm: u32,
}

impl Lead {
    /// パルス幅ごとの閾値(0.01 V)。Lapicque の式を整数で切り上げる。
    pub fn threshold_cv(&self, pulse_width_us: u32) -> u32 {
        let pw = u64::from(pulse_width_us.max(1));
        let numerator = u64::from(self.rheobase_cv) * (pw + u64::from(self.chronaxie_us));
        u32::try_from(numerator.div_ceil(pw)).unwrap_or(u32::MAX)
    }
}

#[derive(Clone, Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct DeviceConfig {
    pub mode: Mode,
    pub lower_rate_bpm: u32,
    pub v_amplitude_cv: u32,
    pub v_pulse_width_us: u32,
    pub v_sensitivity_uv: u32,
    /// ペースメーカーの心室不応期
    pub vrp_ms: u32,
    /// 刺激の後のブランキング
    pub v_blank_ms: u32,
    #[serde(default = "nominal::a_amplitude_cv")]
    pub a_amplitude_cv: u32,
    #[serde(default = "nominal::a_pulse_width_us")]
    pub a_pulse_width_us: u32,
    #[serde(default = "nominal::a_sensitivity_uv")]
    pub a_sensitivity_uv: u32,
    /// 房室遅延(DDD。心房の刺激・感知から心室の刺激まで)
    #[serde(default = "nominal::av_delay_ms")]
    pub av_delay_ms: u32,
    /// 心室の出来事の後の心房不応期(DDD)
    #[serde(default = "nominal::pvarp_ms")]
    pub pvarp_ms: u32,
    /// 心房の出来事の後の心房不応期(AAI)
    #[serde(default = "nominal::arp_ms")]
    pub arp_ms: u32,
    /// 心房の刺激の後のブランキング
    #[serde(default = "nominal::a_blank_ms")]
    pub a_blank_ms: u32,
    /// 心房に追従して心室を刺激する上限のレート(DDD)
    #[serde(default = "nominal::upper_rate_bpm")]
    pub upper_rate_bpm: u32,
    /// PV ディレイ(心房を感知してから心室を刺激するまで。DDD)
    #[serde(default = "nominal::pv_delay_ms")]
    pub pv_delay_ms: u32,
    #[serde(default)]
    pub rate_response: bool,
    #[serde(default = "nominal::max_sensor_rate_bpm")]
    pub max_sensor_rate_bpm: u32,
    /// 活動の閾値(1: 低い〜5: 高い)
    #[serde(default = "nominal::activity_threshold")]
    pub activity_threshold: u32,
    /// 反応の強さ(1〜16)
    #[serde(default = "nominal::response_factor")]
    pub response_factor: u32,
    #[serde(default = "nominal::reaction_time_s")]
    pub reaction_time_s: u32,
    #[serde(default = "nominal::recovery_time_min")]
    pub recovery_time_min: u32,
    /// オートモードスイッチ
    #[serde(default = "nominal::mode_switch")]
    pub mode_switch: bool,
    #[serde(default = "nominal::ams_detect_rate_bpm")]
    pub ams_detect_rate_bpm: u32,
    /// モードスイッチ中の下限レート
    #[serde(default = "nominal::ams_base_rate_bpm")]
    pub ams_base_rate_bpm: u32,
}

/// シナリオに書かなかったときの値
mod nominal {
    pub fn a_amplitude_cv() -> u32 {
        350
    }
    pub fn a_pulse_width_us() -> u32 {
        400
    }
    pub fn a_sensitivity_uv() -> u32 {
        500
    }
    pub fn av_delay_ms() -> u32 {
        180
    }
    pub fn pvarp_ms() -> u32 {
        250
    }
    pub fn arp_ms() -> u32 {
        250
    }
    pub fn a_blank_ms() -> u32 {
        30
    }
    pub fn upper_rate_bpm() -> u32 {
        130
    }
    pub fn sensing_margin_percent() -> u32 {
        200
    }
    pub fn pv_delay_ms() -> u32 {
        150
    }
    pub fn max_sensor_rate_bpm() -> u32 {
        120
    }
    pub fn activity_threshold() -> u32 {
        3
    }
    pub fn response_factor() -> u32 {
        8
    }
    pub fn reaction_time_s() -> u32 {
        30
    }
    pub fn recovery_time_min() -> u32 {
        5
    }
    pub fn mode_switch() -> bool {
        true
    }
    pub fn ams_detect_rate_bpm() -> u32 {
        170
    }
    pub fn ams_base_rate_bpm() -> u32 {
        70
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Deserialize, serde::Serialize)]
pub enum Mode {
    #[serde(rename = "AAI")]
    Aai,
    #[serde(rename = "VVI")]
    Vvi,
    #[serde(rename = "DDD")]
    Ddd,
    /// 非同期(感知しない)の心房の刺激
    #[serde(rename = "AOO")]
    Aoo,
    /// 非同期の心室の刺激
    #[serde(rename = "VOO")]
    Voo,
    /// 非同期の心房と心室の刺激
    #[serde(rename = "DOO")]
    Doo,
    /// 心房と心室を刺激・感知するが、心房に追従しない(モードスイッチの切り替え先)
    #[serde(rename = "DDI")]
    Ddi,
}

impl Mode {
    /// 心房を刺激するか
    pub fn uses_a(self) -> bool {
        matches!(
            self,
            Mode::Aai | Mode::Aoo | Mode::Ddd | Mode::Doo | Mode::Ddi
        )
    }

    /// 心室を刺激するか
    pub fn uses_v(self) -> bool {
        matches!(
            self,
            Mode::Vvi | Mode::Voo | Mode::Ddd | Mode::Doo | Mode::Ddi
        )
    }

    /// 自己の興奮を感知するか(非同期のモードは感知しない)
    pub fn senses(self) -> bool {
        matches!(self, Mode::Aai | Mode::Vvi | Mode::Ddd | Mode::Ddi)
    }

    /// 心房の後に房室遅延をおいて心室を刺激するか
    pub fn is_dual(self) -> bool {
        matches!(self, Mode::Ddd | Mode::Doo | Mode::Ddi)
    }

    pub fn code(self) -> u64 {
        match self {
            Mode::Aai => 1,
            Mode::Vvi => 2,
            Mode::Ddd => 3,
            Mode::Aoo => 4,
            Mode::Voo => 5,
            Mode::Doo => 6,
            Mode::Ddi => 7,
        }
    }
}

#[derive(Clone, Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Rubric {
    pub version: u32,
    pub threshold_tolerance_cv: u32,
    pub max_pause_ms: u32,
    pub safety_margin_percent: [u32; 2],
    /// 波高 ÷ 感度(%)の下限。これより小さいとアンダーセンシングの恐れ
    #[serde(default = "nominal::sensing_margin_percent")]
    pub sensing_margin_percent: u32,
}

impl Scenario {
    pub fn from_json(json: &str) -> Result<Self, SimError> {
        let scenario: Scenario =
            serde_json::from_str(json).map_err(|e| SimError::Scenario(e.to_string()))?;
        scenario.check()?;
        Ok(scenario)
    }

    fn check(&self) -> Result<(), SimError> {
        let fail = |message: &str| Err(SimError::Scenario(message.to_string()));
        if self.sim != "pacemaker" {
            return fail("sim が pacemaker ではありません");
        }
        if self.heart.av_block == AvBlock::None && self.heart.av_conduction_ms.is_none() {
            return fail("av_block が none のときは av_conduction_ms が要ります");
        }
        if self.leads.v.r_wave_uv.is_none() {
            return fail("心室リードには r_wave_uv が要ります");
        }
        match &self.leads.a {
            None if self.device.mode.uses_a() => {
                return fail("このモードには心房リードが要ります");
            }
            Some(lead) if lead.p_wave_uv.is_none() || lead.rheobase_cv == 0 => {
                return fail("心房リードには p_wave_uv と基電流が要ります");
            }
            _ => {}
        }
        if self.heart.sinus_cycle_ms == 0 || self.heart.v_erp_ms == 0 {
            return fail("周期と不応期は 0 より大きくしてください");
        }
        if self
            .heart
            .escape_cycle_ms
            .is_some_and(|c| c <= self.heart.v_erp_ms)
        {
            return fail("escape_cycle_ms は v_erp_ms より長くしてください");
        }
        if !(30..=200).contains(&self.device.lower_rate_bpm) {
            return fail("lower_rate_bpm は 30〜200 にしてください");
        }
        if self.device.v_pulse_width_us == 0 || self.leads.v.rheobase_cv == 0 {
            return fail("パルス幅と基電流は 0 より大きくしてください");
        }
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn lead() -> Lead {
        Lead {
            rheobase_cv: 35,
            chronaxie_us: 300,
            capture_band_cv: 0,
            r_wave_uv: Some(8000),
            p_wave_uv: None,
            impedance_ohm: 520,
        }
    }

    /// docs/models/pacemaker.md の検証の表 8
    #[test]
    fn strength_duration_table() {
        let lead = lead();
        assert_eq!(lead.threshold_cv(200), 88);
        assert_eq!(lead.threshold_cv(400), 62);
        assert_eq!(lead.threshold_cv(1000), 46);
        assert_eq!(lead.threshold_cv(1500), 42);
    }

    #[test]
    fn threshold_falls_as_pulse_width_grows() {
        let lead = lead();
        let mut previous = u32::MAX;
        for pw in (50..=1500).step_by(50) {
            let threshold = lead.threshold_cv(pw);
            assert!(threshold <= previous);
            assert!(threshold >= lead.rheobase_cv);
            previous = threshold;
        }
    }
}
