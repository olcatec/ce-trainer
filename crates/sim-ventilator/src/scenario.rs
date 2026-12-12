//! 症例(JSON)の形と検査。単位は名前の末尾に書く(`_ml`・`_ccm`・`_ulpc`・`_cres`・`_dmm`・`_pct`・`_cm`)。
//!
//! いま読むのは、患者・肺・胸壁・気道・気管チューブ・回路・機械の最初の設定まで。
//! 吸気努力・ガス交換・循環・出来事・検査の記録・問い・所見は、それぞれの手順で節を足す
//! (`deny_unknown_fields` なので、足すまでは書くとエラーになる)。

use serde::Deserialize;
use serde::de::IgnoredAny;

use crate::error::SimError;
use crate::machine::settings::{AlarmLimits, Settings, SettingsChange};

#[derive(Clone, Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Scenario {
    pub id: String,
    pub version: u32,
    pub sim: String,
    pub kind: Kind,
    /// 終了した後に画面が見せる解説(コアは使わないので、中身を読み飛ばす)
    #[serde(default)]
    pub debrief: Option<IgnoredAny>,
    /// 出題範囲の項目のタグ(コアは使わないので、中身を読み飛ばす)
    #[serde(default)]
    pub exam_topics: Option<IgnoredAny>,
    pub patient: Patient,
    pub lung: LungConfig,
    pub chest_wall: ChestWallConfig,
    pub airway: AirwayConfig,
    pub tube: TubeConfig,
    #[serde(default)]
    pub circuit: CircuitConfig,
    pub machine: MachineConfig,
}

/// 症例か、基礎の課題か
#[derive(Clone, Copy, Debug, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Kind {
    Case,
    Drill,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Sex {
    Male,
    Female,
}

#[derive(Clone, Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Patient {
    pub sex: Sex,
    /// 身長(cm)
    pub height_cm: u32,
}

impl Patient {
    /// 予測体重(g)。男 `50.0 + 0.91 × (身長 − 152.4)`、女 `45.5 + 0.91 × (身長 − 152.4)` kg
    pub fn pbw_g(&self) -> u32 {
        let base_g: i64 = match self.sex {
            Sex::Male => 50_000,
            Sex::Female => 45_500,
        };
        // 0.91 kg/cm = 910 g/cm、152.4 cm × 910 g/cm = 138,684 g
        let pbw_g = base_g + 910 * i64::from(self.height_cm) - 138_684;
        u32::try_from(pbw_g.max(0)).unwrap_or(u32::MAX)
    }
}

/// 肺の圧–量曲線(1 区画にまとめたときの係数)と区画
#[derive(Clone, Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct LungConfig {
    /// 上下の漸近線の差 `b`(mL)
    pub b_ml: u32,
    /// コンプライアンスが最大になる経肺圧 `c`(0.01 cmH2O)
    pub c_ccm: i32,
    /// 曲線の幅 `d`(0.01 cmH2O)
    pub d_ccm: u32,
    /// 力を抜いたときの経肺圧 `PL0`(0.01 cmH2O)
    pub pl0_ccm: i32,
    /// 機能的残気量 `FRC`(mL)。書かなければ予測体重 × 30 mL
    #[serde(default)]
    pub frc_ml: Option<u32>,
    /// 区画(1 つか、右・左の 2 つ)。取り分の合計は 100 %
    pub compartments: Vec<CompartmentConfig>,
}

#[derive(Clone, Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct CompartmentConfig {
    /// 区画の取り分 `w`(%)
    pub w_pct: u32,
}

#[derive(Clone, Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct ChestWallConfig {
    /// 胸壁のコンプライアンス(µL/cmH2O)。`Ecw` はこの逆数(200 mL/cmH2O = 5 cmH2O/L)
    pub compliance_ulpc: u32,
}

/// 気道の抵抗(気管チューブの分を含まない値)
#[derive(Clone, Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct AirwayConfig {
    /// 吸気の抵抗 `Rin`(0.01 cmH2O/(L/s))
    pub rin_cres: u32,
    /// 呼気の抵抗 `Rex`(0.01 cmH2O/(L/s))
    pub rex_cres: u32,
}

#[derive(Clone, Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct TubeConfig {
    /// 気管チューブの内径 `D`(0.1 mm)
    pub id_dmm: u32,
    /// 内腔が狭くなったときの、同じ断面積の円の径 `Deff`(0.1 mm)。書かなければ内径と同じ
    #[serde(default)]
    pub deff_dmm: Option<u32>,
    pub humidifier: Humidifier,
}

impl TubeConfig {
    pub fn deff_dmm(&self) -> u32 {
        self.deff_dmm.unwrap_or(self.id_dmm)
    }
}

/// 加湿の方法
#[derive(Clone, Copy, Debug, PartialEq, Eq, Deserialize)]
#[serde(tag = "type", rename_all = "snake_case", deny_unknown_fields)]
pub enum Humidifier {
    /// 人工鼻。抵抗 `Rhme`(0.01 cmH2O/(L/s))がチューブに足される
    Hme { rhme_cres: u32 },
    /// 加温加湿器(抵抗 0)
    Heated,
}

impl Humidifier {
    pub fn rhme_cres(self) -> u32 {
        match self {
            Humidifier::Hme { rhme_cres } => rhme_cres,
            Humidifier::Heated => 0,
        }
    }
}

#[derive(Clone, Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct CircuitConfig {
    /// 回路のコンプライアンス `Cc`(µL/cmH2O)
    #[serde(default = "nominal::cc_ulpc")]
    pub cc_ulpc: u32,
    /// 呼気の枝と呼気弁を合わせた抵抗 `Rexv`(0.01 cmH2O/(L/s))
    #[serde(default = "nominal::rexv_cres")]
    pub rexv_cres: u32,
}

impl Default for CircuitConfig {
    fn default() -> Self {
        CircuitConfig {
            cc_ulpc: nominal::cc_ulpc(),
            rexv_cres: nominal::rexv_cres(),
        }
    }
}

/// 症例に書かなかったときの値
mod nominal {
    pub fn cc_ulpc() -> u32 {
        1500
    }
    pub fn rexv_cres() -> u32 {
        200
    }
}

#[derive(Clone, Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct MachineConfig {
    /// 最初の設定。`mode` は必ず書く。ほかは、書かなければ仕様書の既定
    pub settings: SettingsChange,
    /// アラームの始めの上下限。いまは気道内圧の上限だけ(吸気を打ち切る)
    #[serde(default)]
    pub alarm_limits: AlarmLimits,
}

fn fail<T>(message: String) -> Result<T, SimError> {
    Err(SimError::Scenario(message))
}

fn in_range(name: &str, value: i64, min: i64, max: i64) -> Result<(), SimError> {
    if (min..=max).contains(&value) {
        Ok(())
    } else {
        fail(format!(
            "{name} は {min}〜{max} にしてください(指定は {value})"
        ))
    }
}

impl Scenario {
    pub fn from_json(json: &str) -> Result<Self, SimError> {
        let scenario: Scenario =
            serde_json::from_str(json).map_err(|e| SimError::Scenario(e.to_string()))?;
        scenario.check()?;
        Ok(scenario)
    }

    /// 予測体重(g)
    pub fn pbw_g(&self) -> u32 {
        self.patient.pbw_g()
    }

    /// 機能的残気量(mL)。書かなければ予測体重 × 30 mL
    pub fn frc_ml(&self) -> u32 {
        self.lung.frc_ml.unwrap_or(self.pbw_g() * 30 / 1000)
    }

    /// 機械の最初の設定(症例に書いた項目 + 既定)。範囲・刻み・設定どうしの制約も見る
    pub fn initial_settings(&self) -> Result<Settings, SimError> {
        let Some(mode) = self.machine.settings.mode else {
            return fail("machine.settings.mode が要ります".to_string());
        };
        let settings = Settings::nominal(mode, self.pbw_g()).with(&self.machine.settings);
        self.machine
            .alarm_limits
            .check()
            .map_err(SimError::Scenario)?;
        settings
            .check(&self.machine.alarm_limits)
            .map_err(SimError::Scenario)?;
        Ok(settings)
    }

    /// 値の範囲の検査。範囲は「成人でありうる値」より広めに取ってある所がある(下のコメント)
    fn check(&self) -> Result<(), SimError> {
        if self.sim != "ventilator" {
            return fail("sim が ventilator ではありません".to_string());
        }
        if self.id.is_empty() || self.version == 0 {
            return fail("id と 1 以上の version が要ります".to_string());
        }
        in_range("patient.height_cm", self.patient.height_cm.into(), 130, 210)?;

        let lung = &self.lung;
        // b と d の上は、ほぼ線形の肺(基礎の課題・解析解と突き合わせるテスト)を書けるように広く取る
        in_range("lung.b_ml", lung.b_ml.into(), 300, 1_000_000)?;
        in_range("lung.c_ccm", lung.c_ccm.into(), -2000, 10_000)?;
        in_range("lung.d_ccm", lung.d_ccm.into(), 100, 100_000)?;
        in_range("lung.pl0_ccm", lung.pl0_ccm.into(), -3000, 3000)?;
        in_range("lung.frc_ml", self.frc_ml().into(), 300, 6000)?;
        if !(1..=crate::lung::MAX_COMPARTMENTS).contains(&lung.compartments.len()) {
            return fail("lung.compartments は 1 つか 2 つにしてください".to_string());
        }
        for compartment in &lung.compartments {
            in_range(
                "lung.compartments[].w_pct",
                compartment.w_pct.into(),
                5,
                100,
            )?;
        }
        let total_pct: u32 = lung.compartments.iter().map(|c| c.w_pct).sum();
        if total_pct != 100 {
            return fail(format!(
                "lung.compartments の w_pct の合計は 100 にしてください(合計は {total_pct})"
            ));
        }

        // エラスタンスで 1〜50 cmH2O/L
        in_range(
            "chest_wall.compliance_ulpc",
            self.chest_wall.compliance_ulpc.into(),
            20_000,
            1_000_000,
        )?;
        in_range("airway.rin_cres", self.airway.rin_cres.into(), 10, 20_000)?;
        in_range("airway.rex_cres", self.airway.rex_cres.into(), 10, 20_000)?;

        // 式のもとの実測は 6.0〜9.0 mm。上は、流量の 2 乗の項を小さくした条件(解析解と突き合わせるテスト)のために広く取る
        in_range("tube.id_dmm", self.tube.id_dmm.into(), 50, 120)?;
        in_range(
            "tube.deff_dmm",
            self.tube.deff_dmm().into(),
            20,
            self.tube.id_dmm.into(),
        )?;
        if let Humidifier::Hme { rhme_cres } = self.tube.humidifier {
            in_range("tube.humidifier.rhme_cres", rhme_cres.into(), 70, 380)?;
        }

        in_range("circuit.cc_ulpc", self.circuit.cc_ulpc.into(), 500, 2900)?;
        in_range("circuit.rexv_cres", self.circuit.rexv_cres.into(), 150, 300)?;

        self.initial_settings()?;
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn patient(sex: Sex, height_cm: u32) -> Patient {
        Patient { sex, height_cm }
    }

    /// 予測体重の式(仕様書「設定項目」)
    #[test]
    fn predicted_body_weight() {
        assert_eq!(patient(Sex::Male, 170).pbw_g(), 66_016);
        assert_eq!(patient(Sex::Female, 170).pbw_g(), 61_516);
        assert_eq!(patient(Sex::Female, 155).pbw_g(), 47_866);
    }
}
