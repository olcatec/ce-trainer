//! 症例(JSON)の形と検査。単位は名前の末尾に書く(`_ml`・`_ccm`・`_ulpc`・`_cres`・`_dmm`・`_pct`・`_cm`)。
//!
//! いま読むのは、患者・肺・胸壁・気道(呼気の流量の頭打ち)・気管チューブ(カフ漏れ)・回路(リーク)・
//! 吸気努力(`effort`)・呼吸の駆動(`drive`)・機械の最初の設定とアラームの上下限まで。
//! ガス交換・循環・出来事・検査の記録・問い・所見は、それぞれの手順で節を足す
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
    /// 患者の吸気努力。書かなければ、努力は無い(`Pmus` は 0)
    #[serde(default)]
    pub effort: Option<EffortConfig>,
    /// 呼吸の駆動。書かなければ、全部が既定(覚醒・設定点 40 mmHg)。`effort` が無いのに書くとエラー
    #[serde(default)]
    pub drive: Option<DriveConfig>,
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
    /// この区画の気道抵抗の倍率(%。吸気・呼気とも。書かなければ 100 = 全体の値を取り分で分けたまま)
    #[serde(default)]
    pub resistance_pct: Option<u32>,
    /// この区画だけの圧–量曲線の係数(左右で違う病変)。1 区画にまとめたときの値で書き、取り分で分ける。
    /// 書かなければ `lung` の値
    #[serde(default)]
    pub b_ml: Option<u32>,
    #[serde(default)]
    pub c_ccm: Option<i32>,
    #[serde(default)]
    pub d_ccm: Option<u32>,
    /// この区画の、力を抜いたときの経肺圧 `PL0`(0.01 cmH2O)。その側の `Ppl0 = −PL0` も、この値から決まる
    #[serde(default)]
    pub pl0_ccm: Option<i32>,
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
    /// 呼気の流量の頭打ち。書かなければ、頭打ちなし(流量制限の無い症例)
    #[serde(default)]
    pub flow_limit: Option<FlowLimitConfig>,
}

/// 呼気の流量の頭打ち `Qlim = q0 + g · max(V, 0) + qs · e^(−t_e / 0.08 秒)`(1 区画にまとめたときの係数)
#[derive(Clone, Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct FlowLimitConfig {
    /// 量が 0 のときの頭打ち `q0`(mL/s。0.04 L/s = 40)
    pub q0_mlps: u32,
    /// 量に比例する分 `g`(量 1 L あたりの mL/s。0.1 /s = 100)
    pub g_mlps_per_l: u32,
    /// 呼気の始めの尖り `qs`(mL/s)。書かなければ 400(区画には取り分で分ける = `w_i × 0.4 L/s`)
    #[serde(default = "nominal::qs_mlps")]
    pub qs_mlps: u32,
}

/// リーク `q = k · |P|^n`(`|P| < 1` は直線)。`k` は 1 cmH2O での流量
#[derive(Clone, Copy, Debug, PartialEq, Eq, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct LeakConfig {
    /// 係数 `k`(0.01 L/min。30 L/min = 3000)
    pub k_clpm: u32,
    /// 指数 `n` の 100 倍(0.5 = 50)
    #[serde(default = "nominal::leak_n_centi")]
    pub n_centi: u32,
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
    /// カフ漏れ(気管の圧で漏れる)。書かなければ漏れない
    #[serde(default)]
    pub cuff_leak: Option<LeakConfig>,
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
    /// 回路のリーク(Y ピースの圧で漏れる)。書かなければ漏れない
    #[serde(default)]
    pub leak: Option<LeakConfig>,
}

impl Default for CircuitConfig {
    fn default() -> Self {
        CircuitConfig {
            cc_ulpc: nominal::cc_ulpc(),
            rexv_cres: nominal::rexv_cres(),
            leak: None,
        }
    }
}

/// 患者の吸気努力(docs/models/ventilator.md「患者の吸気努力」)
#[derive(Clone, Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct EffortConfig {
    /// 駆動が 1 のときの回数 `f0`(/分)
    pub f0_bpm: u32,
    /// 神経の吸気時間 `Ti`(ms)
    pub ti_ms: u32,
    /// 駆動が 1 のときの強さ `Pmus1`(0.01 cmH2O)
    pub pmus1_ccm: u32,
    /// 筋力の上限 `Pcap`(0.01 cmH2O)
    #[serde(default = "nominal::pcap_ccm")]
    pub pcap_ccm: u32,
    /// 立ち上がりの時定数 `τc`(ms)
    #[serde(default = "nominal::tau_c_ms")]
    pub tau_c_ms: u32,
    /// 弛緩の時定数 `τr`(ms)
    #[serde(default = "nominal::tau_r_ms")]
    pub tau_r_ms: u32,
    /// 吸気の終了が遅いときの呼気の努力 `Pexp`(0.01 cmH2O)
    #[serde(default = "nominal::pexp_ccm")]
    pub pexp_ccm: u32,
    /// 呼吸ごとの周期と強さのゆらぎの幅(± %)。0 にすると、ゆらぎが無い(時刻を突き合わせるテスト・基礎の課題)
    #[serde(default = "nominal::variability_pct")]
    pub variability_pct: u32,
}

/// 呼吸の駆動(docs/models/ventilator.md「呼吸の駆動」)
#[derive(Clone, Debug, Default, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct DriveConfig {
    /// 鎮静の深さ `σ`(%。100 = 覚醒、0 = 努力なし・筋弛緩)
    #[serde(default)]
    pub sigma_pct: Option<u32>,
    /// 痛み・不安などの上乗せ `D0`(%。50 = 0.5)
    #[serde(default)]
    pub d0_pct: Option<i32>,
    /// CO2 の設定点 `Pset`(0.1 mmHg)
    #[serde(default)]
    pub pset_dmmhg: Option<u32>,
    /// 駆動が見る PaCO2 の開始の値(0.1 mmHg)。書かなければ設定点と同じ(駆動は 1 + D0 から)。
    /// ガス交換を足す手順までは、この値のまま変わらない
    #[serde(default)]
    pub paco2_dmmhg: Option<u32>,
    /// SpO2 の開始の値(0.1 %)。ガス交換を足す手順までは、この値のまま変わらない
    #[serde(default)]
    pub spo2_permil: Option<u32>,
}

impl DriveConfig {
    pub fn sigma_pct(&self) -> u32 {
        self.sigma_pct.unwrap_or(100)
    }
    pub fn d0_pct(&self) -> i32 {
        self.d0_pct.unwrap_or(0)
    }
    pub fn pset_dmmhg(&self) -> u32 {
        self.pset_dmmhg.unwrap_or(400)
    }
    pub fn paco2_dmmhg(&self) -> u32 {
        self.paco2_dmmhg.unwrap_or(self.pset_dmmhg())
    }
    pub fn spo2_permil(&self) -> u32 {
        self.spo2_permil.unwrap_or(970)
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
    pub fn qs_mlps() -> u32 {
        400
    }
    pub fn leak_n_centi() -> u32 {
        50
    }
    pub fn pcap_ccm() -> u32 {
        2500
    }
    /// 仕様書に既定が無い。P0.1 が「ふつうの強さ 8 cmH2O で 3 cmH2O 前後」になる値にした
    pub fn tau_c_ms() -> u32 {
        200
    }
    pub fn tau_r_ms() -> u32 {
        80
    }
    pub fn pexp_ccm() -> u32 {
        300
    }
    pub fn variability_pct() -> u32 {
        5
    }
}

#[derive(Clone, Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct MachineConfig {
    /// 最初の設定。`mode` は必ず書く。ほかは、書かなければ仕様書の既定
    pub settings: SettingsChange,
    /// アラームの始めの上下限。書かなかった項目は、準備の時間の終わりに既定に決まる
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

    /// 呼吸の駆動の節(書かなければ、全部が既定)
    pub fn drive_config(&self) -> DriveConfig {
        self.drive.clone().unwrap_or_default()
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
            // 上は、片肺挿管(気道をほぼ閉じる)を書けるように広く取る
            in_range(
                "lung.compartments[].resistance_pct",
                compartment.resistance_pct.unwrap_or(100).into(),
                10,
                100_000,
            )?;
            let own = "lung.compartments[]";
            if let Some(b_ml) = compartment.b_ml {
                in_range(&format!("{own}.b_ml"), b_ml.into(), 300, 1_000_000)?;
            }
            if let Some(c_ccm) = compartment.c_ccm {
                in_range(&format!("{own}.c_ccm"), c_ccm.into(), -2000, 10_000)?;
            }
            if let Some(d_ccm) = compartment.d_ccm {
                in_range(&format!("{own}.d_ccm"), d_ccm.into(), 100, 100_000)?;
            }
            if let Some(pl0_ccm) = compartment.pl0_ccm {
                in_range(&format!("{own}.pl0_ccm"), pl0_ccm.into(), -3000, 3000)?;
            }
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
        if let Some(limit) = &self.airway.flow_limit {
            in_range("airway.flow_limit.q0_mlps", limit.q0_mlps.into(), 0, 2000)?;
            in_range(
                "airway.flow_limit.g_mlps_per_l",
                limit.g_mlps_per_l.into(),
                0,
                5000,
            )?;
            in_range("airway.flow_limit.qs_mlps", limit.qs_mlps.into(), 0, 2000)?;
        }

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
        for (name, leak) in [
            ("circuit.leak", self.circuit.leak),
            ("tube.cuff_leak", self.tube.cuff_leak),
        ] {
            if let Some(leak) = leak {
                in_range(&format!("{name}.k_clpm"), leak.k_clpm.into(), 0, 10_000)?;
                in_range(&format!("{name}.n_centi"), leak.n_centi.into(), 30, 100)?;
            }
        }

        self.check_effort()?;

        self.initial_settings()?;
        Ok(())
    }

    fn check_effort(&self) -> Result<(), SimError> {
        let Some(effort) = &self.effort else {
            if self.drive.is_some() {
                return fail("drive を書くときは effort も要ります".to_string());
            }
            return Ok(());
        };
        in_range("effort.f0_bpm", effort.f0_bpm.into(), 4, 40)?;
        in_range("effort.ti_ms", effort.ti_ms.into(), 300, 3000)?;
        in_range("effort.pmus1_ccm", effort.pmus1_ccm.into(), 0, 4000)?;
        in_range("effort.pcap_ccm", effort.pcap_ccm.into(), 100, 6000)?;
        in_range("effort.tau_c_ms", effort.tau_c_ms.into(), 20, 1000)?;
        in_range("effort.tau_r_ms", effort.tau_r_ms.into(), 20, 500)?;
        in_range("effort.pexp_ccm", effort.pexp_ccm.into(), 0, 800)?;
        in_range(
            "effort.variability_pct",
            effort.variability_pct.into(),
            0,
            10,
        )?;
        // いちばん短い周期(駆動が上限・ゆらぎが短い側)でも、前の努力の弛緩が次の努力の始まりまでに消えていること。
        // 努力は 1 つずつ持つ(重なりを持たない)ので、重なる組み合わせは症例のエラーにする。4 時定数で 2 % 未満
        let shortest_ms = 60_000 * (100 - i64::from(effort.variability_pct))
            / (2 * i64::from(effort.f0_bpm) * 100);
        let needed_ms = i64::from(effort.ti_ms) + 4 * i64::from(effort.tau_r_ms);
        if shortest_ms < needed_ms {
            return fail(format!(
                "effort: いちばん短い周期({shortest_ms} ms)が ti_ms + 4 × tau_r_ms({needed_ms} ms)より短いです"
            ));
        }

        let drive = self.drive_config();
        in_range("drive.sigma_pct", drive.sigma_pct().into(), 0, 100)?;
        in_range("drive.d0_pct", drive.d0_pct().into(), -100, 200)?;
        in_range("drive.pset_dmmhg", drive.pset_dmmhg().into(), 300, 800)?;
        in_range("drive.paco2_dmmhg", drive.paco2_dmmhg().into(), 100, 1500)?;
        in_range("drive.spo2_permil", drive.spo2_permil().into(), 500, 1000)?;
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
