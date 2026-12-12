//! 設定項目の範囲・刻み・設定どうしの制約(docs/models/ventilator.md「設定項目」)。
//!
//! いまあるのは VCV と PCV の項目だけ。SIMV・PSV・APRV・NPPV の項目は、そのモードを足す手順で足す。
//!
//! 設定が効く時期: モード・1 回換気量・吸気圧・吸気時間・ポーズ・流量の形・回数・立ち上がりは、次の吸気の始まりから
//! (`BreathPlan` が吸気の始まりに写し取る)。PEEP・酸素濃度・アラームの値は、確定した刻みから。

use serde::{Deserialize, Serialize};

use crate::hash::Fnv;
use crate::units::div_round;

/// 換気のモード。足すときは、ここと `BreathPlan::latch` の `match` に足す
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub enum Mode {
    /// 量規定の調節換気
    #[serde(rename = "VCV")]
    Vcv,
    /// 圧規定の調節換気
    #[serde(rename = "PCV")]
    Pcv,
}

impl Mode {
    pub fn code(self) -> u64 {
        match self {
            Mode::Vcv => 1,
            Mode::Pcv => 2,
        }
    }
}

/// 量規定の吸気の流量の形
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum FlowShape {
    /// 矩形(一定の流量)
    Square,
    /// 漸減(終わりが最大の 50 %)
    Decelerating,
}

impl FlowShape {
    pub fn code(self) -> u64 {
        match self {
            FlowShape::Square => 1,
            FlowShape::Decelerating => 2,
        }
    }
}

/// 設定項目の範囲と刻み(整数の単位で)
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Range {
    pub min: i64,
    pub max: i64,
    pub step: i64,
}

impl Range {
    const fn new(min: i64, max: i64, step: i64) -> Self {
        Range { min, max, step }
    }

    fn check(&self, name: &str, value: i64) -> Result<(), String> {
        if !(self.min..=self.max).contains(&value) {
            return Err(format!(
                "{name} は {}〜{} にしてください(指定は {value})",
                self.min, self.max
            ));
        }
        if (value - self.min) % self.step != 0 {
            return Err(format!(
                "{name} は {} 刻みにしてください(指定は {value})",
                self.step
            ));
        }
        Ok(())
    }
}

/// 1 回換気量(mL): 100〜2000・10 刻み
pub const VT_ML: Range = Range::new(100, 2000, 10);
/// 呼吸回数(/分): 4〜60・1 刻み
pub const RATE_BPM: Range = Range::new(4, 60, 1);
/// 吸気時間(ms): 0.3〜5.0 秒・0.1 秒刻み
pub const TI_MS: Range = Range::new(300, 5000, 100);
/// 吸気ポーズ(ms。VCV): 0〜1.0 秒・0.1 秒刻み
pub const PAUSE_MS: Range = Range::new(0, 1000, 100);
/// PEEP(0.01 cmH2O): 0〜40・1 刻み
pub const PEEP_CCM: Range = Range::new(0, 4000, 100);
/// 吸気圧(0.01 cmH2O。PEEP からの高さ): 5〜60・1 刻み
pub const PINSP_CCM: Range = Range::new(500, 6000, 100);
/// 酸素濃度(%): 21〜100・1 刻み
pub const FIO2_PCT: Range = Range::new(21, 100, 1);
/// 圧の立ち上がり時間(ms): 0.05〜0.4 秒・0.05 秒刻み
pub const RISE_MS: Range = Range::new(50, 400, 50);
/// 気道内圧の上限のアラーム(0.01 cmH2O): 10〜80・1 刻み
pub const PAW_HIGH_CCM: Range = Range::new(1000, 8000, 100);

/// 吸気時間 + ポーズ が、周期に占めてよい割合の上限(%)
const MAX_INSP_PCT: u64 = 80;
/// 呼気の時間の下限(ms)
const MIN_EXP_MS: u64 = 200;
/// PEEP + 吸気圧 の上限(0.01 cmH2O)
const MAX_TOTAL_PRESSURE_CCM: i32 = 8000;
/// 気道内圧の上限のアラームは、PEEP よりこれだけ上を越えていること(0.01 cmH2O)
const PAW_HIGH_ABOVE_PEEP_CCM: i32 = 500;
/// 1 分(ms)
const MINUTE_MS: u64 = 60_000;

/// 確定した設定の全体
#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
pub struct Settings {
    pub mode: Mode,
    /// 1 回換気量(mL。VCV)
    pub vt_ml: u32,
    /// 呼吸回数(/分)
    pub rate_bpm: u32,
    /// 吸気時間(ms)
    pub ti_ms: u32,
    /// 吸気ポーズ(ms。VCV)
    pub pause_ms: u32,
    /// 流量の形(VCV)
    pub flow_shape: FlowShape,
    /// PEEP(0.01 cmH2O)
    pub peep_ccm: i32,
    /// 吸気圧(0.01 cmH2O。PEEP からの高さ。PCV)
    pub pinsp_ccm: i32,
    /// 酸素濃度(%)
    pub fio2_pct: u32,
    /// 圧の立ち上がり時間(ms)
    pub rise_ms: u32,
}

/// 設定の変更。書いた項目だけが変わる(まとめて確定する)
#[derive(Clone, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct SettingsChange {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub mode: Option<Mode>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub vt_ml: Option<u32>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub rate_bpm: Option<u32>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub ti_ms: Option<u32>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub pause_ms: Option<u32>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub flow_shape: Option<FlowShape>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub peep_ccm: Option<i32>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub pinsp_ccm: Option<i32>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub fio2_pct: Option<u32>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub rise_ms: Option<u32>,
}

impl SettingsChange {
    /// 変える項目が 1 つも無い
    pub fn is_empty(&self) -> bool {
        *self == SettingsChange::default()
    }
}

/// アラームの上下限。いまは、吸気を打ち切る気道内圧の上限だけ(ほかは、アラームを足す手順で足す)
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct AlarmLimits {
    /// 気道内圧の上限(0.01 cmH2O)。達したら、その場で吸気を打ち切る
    #[serde(default = "default_paw_high_ccm")]
    pub paw_high_ccm: i32,
}

fn default_paw_high_ccm() -> i32 {
    4000
}

impl Default for AlarmLimits {
    fn default() -> Self {
        AlarmLimits {
            paw_high_ccm: default_paw_high_ccm(),
        }
    }
}

impl AlarmLimits {
    pub fn check(&self) -> Result<(), String> {
        PAW_HIGH_CCM.check("paw_high_ccm", self.paw_high_ccm.into())
    }

    pub fn hash_into(&self, h: &mut Fnv) {
        h.write_u64(i64::from(self.paw_high_ccm) as u64);
    }
}

impl Settings {
    /// 仕様書の既定。1 回換気量は予測体重 × 7 mL を 10 mL の刻みに丸める
    pub fn nominal(mode: Mode, pbw_g: u32) -> Self {
        let vt_ml = div_round(i64::from(pbw_g) * 7, 10_000) * 10;
        Settings {
            mode,
            vt_ml: u32::try_from(vt_ml.clamp(VT_ML.min, VT_ML.max)).unwrap_or(500),
            rate_bpm: 12,
            ti_ms: 1000,
            pause_ms: 0,
            flow_shape: FlowShape::Square,
            peep_ccm: 500,
            pinsp_ccm: 1500,
            fio2_pct: 40,
            rise_ms: 100,
        }
    }

    /// 変更を当てた後の設定(自分は変えない)
    pub fn with(&self, change: &SettingsChange) -> Self {
        Settings {
            mode: change.mode.unwrap_or(self.mode),
            vt_ml: change.vt_ml.unwrap_or(self.vt_ml),
            rate_bpm: change.rate_bpm.unwrap_or(self.rate_bpm),
            ti_ms: change.ti_ms.unwrap_or(self.ti_ms),
            pause_ms: change.pause_ms.unwrap_or(self.pause_ms),
            flow_shape: change.flow_shape.unwrap_or(self.flow_shape),
            peep_ccm: change.peep_ccm.unwrap_or(self.peep_ccm),
            pinsp_ccm: change.pinsp_ccm.unwrap_or(self.pinsp_ccm),
            fio2_pct: change.fio2_pct.unwrap_or(self.fio2_pct),
            rise_ms: change.rise_ms.unwrap_or(self.rise_ms),
        }
    }

    /// 周期(ms)= 60 秒 ÷ 回数(1 ms に丸める)
    pub fn period_ms(&self) -> u32 {
        let period = div_round(MINUTE_MS as i64, i64::from(self.rate_bpm.max(1)));
        u32::try_from(period).unwrap_or(u32::MAX)
    }

    /// 吸気相の長さ(ms)。VCV は吸気時間 + ポーズ、PCV は吸気時間
    pub fn insp_ms(&self) -> u32 {
        match self.mode {
            Mode::Vcv => self.ti_ms + self.pause_ms,
            Mode::Pcv => self.ti_ms,
        }
    }

    /// 項目ごとの範囲・刻みと、設定どうしの制約を見る。どれかに当たれば、理由を返す
    pub fn check(&self, limits: &AlarmLimits) -> Result<(), String> {
        VT_ML.check("vt_ml", self.vt_ml.into())?;
        RATE_BPM.check("rate_bpm", self.rate_bpm.into())?;
        TI_MS.check("ti_ms", self.ti_ms.into())?;
        PAUSE_MS.check("pause_ms", self.pause_ms.into())?;
        PEEP_CCM.check("peep_ccm", self.peep_ccm.into())?;
        PINSP_CCM.check("pinsp_ccm", self.pinsp_ccm.into())?;
        FIO2_PCT.check("fio2_pct", self.fio2_pct.into())?;
        RISE_MS.check("rise_ms", self.rise_ms.into())?;
        self.check_constraints(limits)
    }

    /// 設定どうしの制約(まとめて確定する設定の全体を見て決める)。使っているモードに当たるものだけを見る
    fn check_constraints(&self, limits: &AlarmLimits) -> Result<(), String> {
        let insp_ms = u64::from(self.insp_ms());
        let rate = u64::from(self.rate_bpm);
        // 周期 = 60000 ÷ 回数。割り算を避けて、両辺に回数を掛けて比べる
        if insp_ms * rate * 100 > MAX_INSP_PCT * MINUTE_MS {
            return Err("吸気時間 + 吸気ポーズ が、周期(60 ÷ 回数)の 80 % を越えます".to_string());
        }
        if (insp_ms + MIN_EXP_MS) * rate > MINUTE_MS {
            return Err("呼気の時間が 0.2 秒より短くなります".to_string());
        }
        match self.mode {
            Mode::Vcv => {}
            Mode::Pcv => {
                if self.peep_ccm + self.pinsp_ccm > MAX_TOTAL_PRESSURE_CCM {
                    return Err("PEEP + 吸気圧 が 80 cmH2O を越えます".to_string());
                }
            }
        }
        if limits.paw_high_ccm <= self.peep_ccm + PAW_HIGH_ABOVE_PEEP_CCM {
            return Err("気道内圧の上限のアラームが、PEEP + 5 cmH2O 以下になります".to_string());
        }
        Ok(())
    }

    pub fn hash_into(&self, h: &mut Fnv) {
        h.write_u64(self.mode.code());
        h.write_u64(self.vt_ml.into());
        h.write_u64(self.rate_bpm.into());
        h.write_u64(self.ti_ms.into());
        h.write_u64(self.pause_ms.into());
        h.write_u64(self.flow_shape.code());
        h.write_u64(i64::from(self.peep_ccm) as u64);
        h.write_u64(i64::from(self.pinsp_ccm) as u64);
        h.write_u64(self.fio2_pct.into());
        h.write_u64(self.rise_ms.into());
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn base(mode: Mode) -> Settings {
        Settings::nominal(mode, 66_016)
    }

    fn limits() -> AlarmLimits {
        AlarmLimits::default()
    }

    /// 仕様書の既定(1 回換気量は予測体重 66.0 kg × 7 = 462 → 460 mL)
    #[test]
    fn nominal_values() {
        let s = base(Mode::Vcv);
        assert_eq!(s.vt_ml, 460);
        assert_eq!(
            (s.rate_bpm, s.ti_ms, s.pause_ms, s.peep_ccm, s.pinsp_ccm),
            (12, 1000, 0, 500, 1500)
        );
        assert_eq!((s.fio2_pct, s.rise_ms), (40, 100));
        assert_eq!(s.flow_shape, FlowShape::Square);
        assert_eq!(s.period_ms(), 5000);
        assert!(s.check(&limits()).is_ok());
        assert!(base(Mode::Pcv).check(&limits()).is_ok());
    }

    #[test]
    fn range_and_step_of_each_item() {
        let cases: [(&str, SettingsChange); 12] = [
            (
                "vt 小",
                SettingsChange {
                    vt_ml: Some(90),
                    ..Default::default()
                },
            ),
            (
                "vt 刻み",
                SettingsChange {
                    vt_ml: Some(455),
                    ..Default::default()
                },
            ),
            (
                "回数 小",
                SettingsChange {
                    rate_bpm: Some(3),
                    ..Default::default()
                },
            ),
            (
                "回数 大",
                SettingsChange {
                    rate_bpm: Some(61),
                    ..Default::default()
                },
            ),
            (
                "吸気時間 刻み",
                SettingsChange {
                    ti_ms: Some(1050),
                    ..Default::default()
                },
            ),
            (
                "ポーズ 大",
                SettingsChange {
                    pause_ms: Some(1100),
                    ..Default::default()
                },
            ),
            (
                "PEEP 負",
                SettingsChange {
                    peep_ccm: Some(-100),
                    ..Default::default()
                },
            ),
            (
                "PEEP 刻み",
                SettingsChange {
                    peep_ccm: Some(550),
                    ..Default::default()
                },
            ),
            (
                "吸気圧 小",
                SettingsChange {
                    pinsp_ccm: Some(400),
                    ..Default::default()
                },
            ),
            (
                "酸素 小",
                SettingsChange {
                    fio2_pct: Some(20),
                    ..Default::default()
                },
            ),
            (
                "立ち上がり 刻み",
                SettingsChange {
                    rise_ms: Some(120),
                    ..Default::default()
                },
            ),
            (
                "立ち上がり 大",
                SettingsChange {
                    rise_ms: Some(450),
                    ..Default::default()
                },
            ),
        ];
        for (name, change) in cases {
            assert!(
                base(Mode::Vcv).with(&change).check(&limits()).is_err(),
                "{name} が通ってしまった"
            );
        }
        // 範囲の端は通る
        let edge = SettingsChange {
            vt_ml: Some(2000),
            rate_bpm: Some(4),
            ti_ms: Some(5000),
            pause_ms: Some(1000),
            peep_ccm: Some(0),
            pinsp_ccm: Some(6000),
            fio2_pct: Some(100),
            rise_ms: Some(400),
            ..Default::default()
        };
        assert!(base(Mode::Vcv).with(&edge).check(&limits()).is_ok());
    }

    /// 吸気時間 + ポーズ が周期の 80 % を越える(回数 20 = 周期 3 秒。上限は 2.4 秒)
    #[test]
    fn inspiration_longer_than_80_percent() {
        let ok = SettingsChange {
            rate_bpm: Some(20),
            ti_ms: Some(1900),
            pause_ms: Some(500),
            ..Default::default()
        };
        assert!(base(Mode::Vcv).with(&ok).check(&limits()).is_ok());
        let over = SettingsChange {
            pause_ms: Some(600),
            ..ok.clone()
        };
        assert!(base(Mode::Vcv).with(&over).check(&limits()).is_err());
        // PCV はポーズを使わないので、同じ値でも通る
        assert!(base(Mode::Pcv).with(&over).check(&limits()).is_ok());
        let over_pcv = SettingsChange {
            ti_ms: Some(2500),
            ..over
        };
        assert!(base(Mode::Pcv).with(&over_pcv).check(&limits()).is_err());
    }

    /// 呼気の時間の下限 0.2 秒は、いまの範囲(回数 60 まで)では 80 % の制約より先に当たらない
    #[test]
    fn expiration_never_shorter_than_200ms_within_ranges() {
        for rate_bpm in 4..=60 {
            for ti_ms in (300..=5000).step_by(100) {
                let s = Settings {
                    rate_bpm,
                    ti_ms,
                    ..base(Mode::Pcv)
                };
                if s.check(&limits()).is_ok() {
                    assert!(s.period_ms() - s.insp_ms() >= 200);
                }
            }
        }
        // 式そのものは、範囲の外の値で確かめる(回数 75 = 周期 0.8 秒、吸気 0.62 秒は 80 % 以内だが呼気 0.18 秒)
        let s = Settings {
            rate_bpm: 75,
            ti_ms: 620,
            ..base(Mode::Pcv)
        };
        assert!(s.check_constraints(&limits()).is_err());
    }

    /// PEEP + 吸気圧 が 80 cmH2O を越える(PCV のときだけ見る)
    #[test]
    fn total_pressure_above_80() {
        let high = AlarmLimits { paw_high_ccm: 8000 };
        let change = SettingsChange {
            peep_ccm: Some(3000),
            pinsp_ccm: Some(5100),
            ..Default::default()
        };
        assert!(base(Mode::Pcv).with(&change).check(&high).is_err());
        assert!(base(Mode::Vcv).with(&change).check(&high).is_ok());
        let at_limit = SettingsChange {
            pinsp_ccm: Some(5000),
            ..change
        };
        assert!(base(Mode::Pcv).with(&at_limit).check(&high).is_ok());
    }

    /// 気道内圧の上限のアラームが PEEP + 5 以下
    #[test]
    fn pressure_limit_too_close_to_peep() {
        let change = SettingsChange {
            peep_ccm: Some(3500),
            ..Default::default()
        };
        assert!(base(Mode::Vcv).with(&change).check(&limits()).is_err());
        let change = SettingsChange {
            peep_ccm: Some(3400),
            ..Default::default()
        };
        assert!(base(Mode::Vcv).with(&change).check(&limits()).is_ok());
        assert!(AlarmLimits { paw_high_ccm: 900 }.check().is_err());
        assert!(AlarmLimits { paw_high_ccm: 4050 }.check().is_err());
    }
}
