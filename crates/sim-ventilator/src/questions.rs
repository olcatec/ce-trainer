//! 基礎の課題(`kind: drill`)の問い(docs/models/ventilator.md「基礎の課題と問い」)。
//!
//! 問いの型は 3 つ。
//!
//! - 計算(`calc`): 5 択。正解は、問いを出した刻みの**表示の値**(整数に丸めた測定値・ホールドの結果・検査の記録)から、
//!   決まった式でコアが出す(症例に正解を書かない)。誤答は「よくある間違い方」→ ± % → 「5 % 以上かつ 2 刻み以上」離れた
//!   ものだけ、の順に整数で作り、並びは seed つきの乱数で決める。測定がまだなら「先に測定が要る」の状態になる。
//! - 読み取り(`read`): 選択肢と正解の id を症例に書く。並びは seed つきの乱数。
//! - 操作(`action`): 問いを出してから行った操作と、答えた時点の設定で確かめる。
//!
//! コアは点を付けない。正誤と正しい値は、終えた後だけ指標に入れる(プレイ中の view に出さない)。

use serde::{Deserialize, Serialize};

use crate::bedside::{BedsideResult, Exam};
use crate::error::SimError;
use crate::hash::Fnv;
use crate::machine::settings::{AlarmLimits, Mode, Settings};
use crate::rng::Rng;
use crate::scenario::{Kind, PatientKind, Scenario, Site, fail, in_range};
use crate::units::div_round;

/// 計算の問いの種類
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Quantity {
    /// 静的コンプライアンス(mL/cmH2O)= 1 回換気量 ÷ (プラトー圧 − 総 PEEP)
    StaticCompliance,
    /// 気道抵抗(cmH2O/(L/s))=(ピーク圧 − プラトー圧)÷ 吸気流量(L/s)。矩形の量規定だけ
    AirwayResistance,
    /// 時定数(0.01 秒)= コンプライアンス × 抵抗
    TimeConstant,
    /// 駆動圧(cmH2O)= プラトー圧 − 総 PEEP
    DrivingPressure,
    /// 予測体重あたりの 1 回換気量(0.1 mL/kg)
    VtPerPbw,
    /// P/F 比 = PaO2 ÷ 酸素濃度(小数)
    PfRatio,
    /// 内因性 PEEP(cmH2O)= 総 PEEP − 設定の PEEP
    IntrinsicPeep,
    /// 分時換気量(0.1 L/min)= 1 回換気量 × 回数
    MinuteVentilation,
    /// 肺胞換気量(0.1 L/min)=(1 回換気量 − 死腔)× 回数。死腔は問いに書く
    AlveolarVentilation,
    /// A-aDO2(mmHg)=(酸素濃度 × 713 − PaCO2 ÷ 0.8)− PaO2
    Aado2,
    /// 浅速換気指数(/分/L)= 回数 ÷ 1 回換気量(L)
    Rsbi,
    /// 回路のコンプライアンス(0.1 mL/cmH2O)= Y ピースをふさいで入れた量 ÷ 圧の上がり
    CircuitCompliance,
    /// 酸素ボンベの使用可能時間(分)= 容積(L)× 圧力計の表示(MPa)× 10 ÷ 流量(L/分)
    O2CylinderTime,
}

impl Quantity {
    /// 表示の刻みの小数の桁(0 は 1、1 は 0.1、2 は 0.01)
    pub fn scale(self) -> u32 {
        match self {
            Quantity::TimeConstant => 2,
            Quantity::VtPerPbw
            | Quantity::MinuteVentilation
            | Quantity::AlveolarVentilation
            | Quantity::CircuitCompliance => 1,
            _ => 0,
        }
    }

    /// 単位(画面の表示用)
    pub fn unit(self) -> &'static str {
        match self {
            Quantity::StaticCompliance | Quantity::CircuitCompliance => "mL/cmH2O",
            Quantity::AirwayResistance => "cmH2O/(L/s)",
            Quantity::TimeConstant => "s",
            Quantity::DrivingPressure | Quantity::IntrinsicPeep => "cmH2O",
            Quantity::VtPerPbw => "mL/kg",
            Quantity::PfRatio => "",
            Quantity::MinuteVentilation | Quantity::AlveolarVentilation => "L/min",
            Quantity::Aado2 => "mmHg",
            Quantity::Rsbi => "/min/L",
            Quantity::O2CylinderTime => "min",
        }
    }

    /// 患者(予測体重・血液ガス)が要る(テスト肺では出せない)
    fn needs_patient(self) -> bool {
        matches!(
            self,
            Quantity::VtPerPbw | Quantity::PfRatio | Quantity::Aado2
        )
    }
}

/// 読み取りの問いの選択肢
#[derive(Clone, Debug, PartialEq, Eq, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct ChoiceConfig {
    pub id: String,
    pub text: String,
}

/// 1 つか複数の id
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(untagged)]
pub enum Picked {
    One(String),
    Many(Vec<String>),
}

impl Picked {
    pub fn to_vec(&self) -> Vec<String> {
        match self {
            Picked::One(id) => vec![id.clone()],
            Picked::Many(ids) => ids.clone(),
        }
    }
}

/// 確かめる設定の項目(確定した設定の、数の項目。単位は項目の名前のとおり)
#[derive(Clone, Copy, Debug, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum SettingField {
    VtMl,
    RateBpm,
    TiMs,
    PauseMs,
    PeepCcm,
    PinspCcm,
    Fio2Pct,
    RiseMs,
    PsCcm,
    FlowTriggerMlpm,
    PressureTriggerCcm,
    PsvCyclePct,
    ApneaMs,
    AprvHighCcm,
    AprvLowCcm,
    AprvHighMs,
    AprvLowMs,
    IpapCcm,
    EpapCcm,
    NppvRateBpm,
    NppvTiMs,
    NppvMaxTiMs,
    NppvRiseMs,
    AtcPct,
}

impl SettingField {
    fn value(self, s: &Settings) -> i64 {
        match self {
            SettingField::VtMl => s.vt_ml.into(),
            SettingField::RateBpm => s.rate_bpm.into(),
            SettingField::TiMs => s.ti_ms.into(),
            SettingField::PauseMs => s.pause_ms.into(),
            SettingField::PeepCcm => s.peep_ccm.into(),
            SettingField::PinspCcm => s.pinsp_ccm.into(),
            SettingField::Fio2Pct => s.fio2_pct.into(),
            SettingField::RiseMs => s.rise_ms.into(),
            SettingField::PsCcm => s.ps_ccm.into(),
            SettingField::FlowTriggerMlpm => s.flow_trigger_mlpm.into(),
            SettingField::PressureTriggerCcm => s.pressure_trigger_ccm.into(),
            SettingField::PsvCyclePct => s.psv_cycle_pct.into(),
            SettingField::ApneaMs => s.apnea_ms.into(),
            SettingField::AprvHighCcm => s.aprv_high_ccm.into(),
            SettingField::AprvLowCcm => s.aprv_low_ccm.into(),
            SettingField::AprvHighMs => s.aprv_high_ms.into(),
            SettingField::AprvLowMs => s.aprv_low_ms.into(),
            SettingField::IpapCcm => s.ipap_ccm.into(),
            SettingField::EpapCcm => s.epap_ccm.into(),
            SettingField::NppvRateBpm => s.nppv_rate_bpm.into(),
            SettingField::NppvTiMs => s.nppv_ti_ms.into(),
            SettingField::NppvMaxTiMs => s.nppv_max_ti_ms.into(),
            SettingField::NppvRiseMs => s.nppv_rise_ms.into(),
            SettingField::AtcPct => s.atc_pct.into(),
        }
    }
}

/// 確かめるアラームの上下限の項目
#[derive(Clone, Copy, Debug, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum AlarmField {
    PawHighCcm,
    PawLowCcm,
    MvHighMlpm,
    MvLowMlpm,
    VtHighMl,
    VtLowMl,
    RateHighBpm,
    Etco2HighDmmhg,
    Etco2LowDmmhg,
    Spo2LowPermil,
}

impl AlarmField {
    fn value(self, l: &AlarmLimits) -> Option<i64> {
        match self {
            AlarmField::PawHighCcm => l.paw_high_ccm.map(i64::from),
            AlarmField::PawLowCcm => l.paw_low_ccm.map(i64::from),
            AlarmField::MvHighMlpm => l.mv_high_mlpm.map(i64::from),
            AlarmField::MvLowMlpm => l.mv_low_mlpm.map(i64::from),
            AlarmField::VtHighMl => l.vt_high_ml.map(i64::from),
            AlarmField::VtLowMl => l.vt_low_ml.map(i64::from),
            AlarmField::RateHighBpm => l.rate_high_bpm.map(i64::from),
            AlarmField::Etco2HighDmmhg => l.etco2_high_dmmhg.map(i64::from),
            AlarmField::Etco2LowDmmhg => l.etco2_low_dmmhg.map(i64::from),
            AlarmField::Spo2LowPermil => l.spo2_low_permil.map(i64::from),
        }
    }
}

/// 操作の問いの条件。出来事の条件(ホールド・点検など)は「問いを出してから答えるまで」に起きたもの、
/// 設定・上下限の条件は答えた時点の値で見る
#[derive(Clone, Debug, PartialEq, Eq, Deserialize)]
#[serde(tag = "type", rename_all = "snake_case", deny_unknown_fields)]
pub enum Condition {
    /// 吸気ホールドの結果が出た
    InspHoldDone {},
    /// 呼気ホールドの結果が出た
    ExpHoldDone {},
    /// P0.1 の結果が出た
    P01Done {},
    /// Y ピースをふさいだまま吸気ホールドの結果が出た(リークテスト)
    LeakTestDone {},
    /// その箇所を点検した(結果は問わない)
    Inspected { site: Site },
    /// その箇所を点検して、異常が見つかった
    Found { site: Site },
    /// その箇所を直して、変わったものがあった
    Fixed { site: Site },
    /// 気管吸引を終えた
    Suctioned {},
    /// 診察を終えた
    Examined { exam: Exam },
    /// 血液ガスを採った
    AbgDrawn {},
    /// レントゲンを撮った
    XrayTaken {},
    /// 確定した設定の項目が範囲の中(両端を含む)
    SettingInRange {
        field: SettingField,
        min: i64,
        max: i64,
    },
    /// アラームの上下限が範囲の中(両端を含む。決まっていなければ満たさない)
    AlarmLimitInRange {
        field: AlarmField,
        min: i64,
        max: i64,
    },
    /// モード
    ModeIs { mode: Mode },
    /// 全部を満たす
    AllOf { conditions: Vec<Condition> },
}

/// 問い(症例の `questions[]`)
#[derive(Clone, Debug, PartialEq, Eq, Deserialize)]
#[serde(tag = "type", rename_all = "snake_case", deny_unknown_fields)]
pub enum QuestionConfig {
    Calc {
        text: String,
        quantity: Quantity,
        /// 死腔(mL。肺胞換気量)
        #[serde(default)]
        dead_space_ml: Option<u32>,
        /// 実体重(0.1 kg。予測体重あたりの 1 回換気量の「実体重で割る」誤答に使う)
        #[serde(default)]
        actual_weight_dkg: Option<u32>,
        /// ボンベの容積(0.1 L)・圧力計の表示(0.1 MPa)・酸素の流量(0.1 L/min)。酸素ボンベの使用可能時間
        #[serde(default)]
        cylinder_volume_dl: Option<u32>,
        #[serde(default)]
        cylinder_pressure_dmpa: Option<u32>,
        #[serde(default)]
        o2_flow_dlpm: Option<u32>,
    },
    Read {
        text: String,
        choices: Vec<ChoiceConfig>,
        /// 正解の id(1 つか複数。複数のときは全部選んで正解)
        answer: Picked,
    },
    Action {
        text: String,
        condition: Condition,
    },
}

impl QuestionConfig {
    fn kind(&self) -> QuestionKind {
        match self {
            QuestionConfig::Calc { .. } => QuestionKind::Calc,
            QuestionConfig::Read { .. } => QuestionKind::Read,
            QuestionConfig::Action { .. } => QuestionKind::Action,
        }
    }

    fn text(&self) -> &str {
        match self {
            QuestionConfig::Calc { text, .. }
            | QuestionConfig::Read { text, .. }
            | QuestionConfig::Action { text, .. } => text,
        }
    }
}

/// 問いの型
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum QuestionKind {
    Calc,
    Read,
    Action,
}

/// 計算の問いを出すのに足りない測定
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum Need {
    /// 終わった呼吸(1 回換気量・ピーク圧・回数)
    Breath,
    /// 吸気ホールド(プラトー圧)
    InspHold,
    /// 呼気ホールド(総 PEEP)
    ExpHold,
    /// 矩形の量規定の吸気(吸気流量)
    SquareFlow,
    /// 血液ガスの記録
    BloodGas,
    /// Y ピースをふさいだ吸気ホールド(リークテスト)
    LeakTest,
    /// 値はあるが式の分母が 0 以下(例: プラトー圧が総 PEEP 以下)
    ValidValues,
}

impl Need {
    fn code(self) -> u64 {
        self as u64 + 1
    }
}

/// 問いを出した刻みの表示の値(整数に丸めたもの)。コアの本体が作って渡す
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct Shown {
    /// 最後に終わった呼吸の呼気の 1 回換気量(mL)
    pub vt_ml: Option<i64>,
    /// 最後に終わった呼吸のピーク圧(cmH2O)
    pub peak_cmh2o: Option<i64>,
    /// 呼吸回数(/分。総数)
    pub rate_bpm: Option<i64>,
    /// 設定の PEEP(cmH2O)
    pub set_peep_cmh2o: i64,
    /// 吸気ホールドのプラトー圧・呼気ホールドの総 PEEP(cmH2O。最後に測った値)
    pub pplat_cmh2o: Option<i64>,
    pub total_peep_cmh2o: Option<i64>,
    /// 吸気流量(L/min。矩形の量規定のときだけ。設定の 1 回換気量 ÷ 流量の相の長さ)
    pub flow_lpm: Option<i64>,
    /// 予測体重と、男女の式を取り違えた予測体重(0.1 kg。テスト肺は無い)
    pub pbw_dkg: Option<i64>,
    pub pbw_other_sex_dkg: Option<i64>,
    /// 最新の血液ガスの記録(PaO2・PaCO2 は mmHg、酸素濃度・SaO2 は %)
    pub gas: Option<ShownGas>,
    /// Y ピースをふさいだ最後の吸気ホールド(入れた量 mL・プラトー圧 cmH2O)
    pub leak_hold: Option<(i64, i64)>,
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct ShownGas {
    pub pao2_mmhg: i64,
    pub paco2_mmhg: i64,
    pub fio2_pct: i64,
    pub sao2_pct: i64,
}

/// 計算の問いの値(表示の刻みの単位の整数)
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Computed {
    pub correct: i64,
    /// よくある間違い方の値(表の順。出せないものは入れない)
    pub mistakes: Vec<i64>,
}

/// 分母が正のときだけ、四捨五入した商
fn ratio(num: i64, den: i64) -> Option<i64> {
    (den > 0).then(|| div_round(num, den))
}

/// 計算の問いの、問い固有の値(症例に書く)
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct Given {
    pub dead_space_ml: Option<u32>,
    pub actual_weight_dkg: Option<u32>,
    pub cylinder_volume_dl: Option<u32>,
    pub cylinder_pressure_dmpa: Option<u32>,
    pub o2_flow_dlpm: Option<u32>,
}

/// 正解と誤答の元を、表示の値から決まった式で出す。足りない測定があれば、その一覧を返す
pub fn compute(quantity: Quantity, given: &Given, shown: &Shown) -> Result<Computed, Vec<Need>> {
    let mut needs = Vec::new();
    let mut need = |value: Option<i64>, what: Need| -> i64 {
        if value.is_none() && !needs.contains(&what) {
            needs.push(what);
        }
        value.unwrap_or(0)
    };
    let g = |value: Option<u32>| i64::from(value.unwrap_or(0));
    let gas = shown.gas.unwrap_or_default();
    // 総 PEEP は、呼気ホールドで測っていればその値、測っていなければ設定の PEEP
    let peep_total = shown.total_peep_cmh2o.unwrap_or(shown.set_peep_cmh2o);
    let set_peep = shown.set_peep_cmh2o;
    let (correct, mistakes): (Option<i64>, Vec<Option<i64>>) = match quantity {
        Quantity::StaticCompliance => {
            let vt = need(shown.vt_ml, Need::Breath);
            let pplat = need(shown.pplat_cmh2o, Need::InspHold);
            let peak = shown.peak_cmh2o.unwrap_or(0);
            (
                ratio(vt, pplat - peep_total),
                vec![
                    ratio(vt, pplat),
                    ratio(vt, peak - set_peep),
                    ratio((pplat - peep_total) * 1000, vt),
                ],
            )
        }
        Quantity::AirwayResistance => {
            let peak = need(shown.peak_cmh2o, Need::Breath);
            let pplat = need(shown.pplat_cmh2o, Need::InspHold);
            let flow = need(shown.flow_lpm, Need::SquareFlow);
            (
                ratio((peak - pplat) * 60, flow),
                vec![
                    ratio(peak - pplat, flow),
                    ratio((peak - set_peep) * 60, flow),
                ],
            )
        }
        Quantity::TimeConstant => {
            let vt = need(shown.vt_ml, Need::Breath);
            let peak = need(shown.peak_cmh2o, Need::Breath);
            let pplat = need(shown.pplat_cmh2o, Need::InspHold);
            let flow = need(shown.flow_lpm, Need::SquareFlow);
            // 先にコンプライアンス(mL/cmH2O)と抵抗(cmH2O/(L/s))を表示の刻みに丸め、その積(ms)を 0.01 秒に
            let c = ratio(vt, pplat - peep_total);
            let r = ratio((peak - pplat) * 60, flow);
            let cr = c.zip(r).map(|(c, r)| c * r);
            (
                cr.and_then(|cr| ratio(cr, 10)),
                // 単位の取り違え: mL のまま L として掛ける(1000 倍)
                vec![cr.map(|cr| cr * 100)],
            )
        }
        Quantity::DrivingPressure => {
            let pplat = need(shown.pplat_cmh2o, Need::InspHold);
            let peak = shown.peak_cmh2o.unwrap_or(pplat);
            (Some(pplat - peep_total), vec![Some(peak - set_peep)])
        }
        Quantity::VtPerPbw => {
            let vt = need(shown.vt_ml, Need::Breath);
            let pbw = shown.pbw_dkg.unwrap_or(0);
            (
                ratio(vt * 100, pbw),
                vec![
                    given
                        .actual_weight_dkg
                        .and_then(|w| ratio(vt * 100, w.into())),
                    shown.pbw_other_sex_dkg.and_then(|w| ratio(vt * 100, w)),
                ],
            )
        }
        Quantity::PfRatio => {
            need(shown.gas.map(|g| g.pao2_mmhg), Need::BloodGas);
            (
                ratio(gas.pao2_mmhg * 100, gas.fio2_pct),
                vec![
                    ratio(gas.pao2_mmhg, gas.fio2_pct),
                    ratio(gas.sao2_pct * 100, gas.fio2_pct),
                ],
            )
        }
        Quantity::IntrinsicPeep => {
            let total = need(shown.total_peep_cmh2o, Need::ExpHold);
            (Some(total - set_peep), vec![Some(total)])
        }
        Quantity::MinuteVentilation => {
            let vt = need(shown.vt_ml, Need::Breath);
            let rate = need(shown.rate_bpm, Need::Breath);
            (ratio(vt * rate, 100), Vec::new())
        }
        Quantity::AlveolarVentilation => {
            let vt = need(shown.vt_ml, Need::Breath);
            let rate = need(shown.rate_bpm, Need::Breath);
            let vd = g(given.dead_space_ml);
            (
                ratio((vt - vd) * rate, 100),
                vec![ratio(vt * rate, 100), ratio(vt * rate - vd, 100)],
            )
        }
        Quantity::Aado2 => {
            need(shown.gas.map(|g| g.pao2_mmhg), Need::BloodGas);
            // 800 倍して整数で: 酸素濃度(%)× 713 ÷ 100 = × 5704 ÷ 800、PaCO2 ÷ 0.8 = × 1000 ÷ 800
            let (fio2, paco2, pao2) = (gas.fio2_pct, gas.paco2_mmhg, gas.pao2_mmhg);
            (
                ratio(fio2 * 5704 - paco2 * 1000 - pao2 * 800, 800),
                vec![
                    ratio(fio2 * 6080 - paco2 * 1000 - pao2 * 800, 800),
                    ratio(fio2 * 5704 - pao2 * 800, 800),
                ],
            )
        }
        Quantity::Rsbi => {
            let vt = need(shown.vt_ml, Need::Breath);
            let rate = need(shown.rate_bpm, Need::Breath);
            (
                ratio(rate * 1000, vt),
                vec![ratio(rate, vt), ratio(vt, rate)],
            )
        }
        Quantity::CircuitCompliance => {
            let (delivered, pplat) = shown.leak_hold.unwrap_or((0, 0));
            need(shown.leak_hold.map(|(d, _)| d), Need::LeakTest);
            (
                ratio(delivered * 10, pplat - set_peep),
                vec![ratio(delivered * 10, pplat)],
            )
        }
        Quantity::O2CylinderTime => {
            // V(L)× P(MPa)× 10 ÷ F(L/min)=(dL/10)×(dMPa/10)× 10 ÷(dL/min ÷ 10)= dL × dMPa ÷ dL/min
            let vp = g(given.cylinder_volume_dl) * g(given.cylinder_pressure_dmpa);
            let flow = g(given.o2_flow_dlpm);
            (
                ratio(vp, flow),
                vec![ratio(vp, flow * 10), ratio(vp, 10), ratio(vp, flow * 60)],
            )
        }
    };
    if !needs.is_empty() {
        return Err(needs);
    }
    match correct {
        Some(correct) => Ok(Computed {
            correct,
            mistakes: mistakes.into_iter().flatten().collect(),
        }),
        None => Err(vec![Need::ValidValues]),
    }
}

/// 明らかに外れていない: 正解が表示の刻みの 10 以上なら、誤答は正解の 10 分の 1 以上・10 倍以下(0 や 1000 倍の誤答は、
/// 選ぶまでもなく外せるので採らない。課題の担当の指摘)。正解が小さいときは、± 刻みの候補が要るので絞らない
pub fn plausible(candidate: i64, correct: i64) -> bool {
    correct < 10 || (candidate * 10 >= correct && candidate <= correct * 10)
}

/// 誤答の数
pub const WRONG_CHOICES: usize = 4;

/// 2 つの値が十分に離れている: 差が 2 刻み以上で、大きい方の 5 % 以上
pub fn far_apart(a: i64, b: i64) -> bool {
    let diff = (a - b).abs();
    diff >= 2 && 20 * diff >= a.abs().max(b.abs())
}

/// 誤答を 4 つ作る(表示の刻みの単位の整数)。よくある間違い方 → ± % (正解が刻みの 10 倍未満なら ± 刻み × 2・4・6・8)
/// → 足りなければ、正解から上へ広げた値。負の値・正解かもう採った誤答に近い値・明らかに外れた値は採らない
pub fn wrong_values(correct: i64, mistakes: &[i64]) -> Vec<i64> {
    let mut candidates: Vec<i64> = mistakes.to_vec();
    if correct.abs() >= 10 {
        for pct in [-20, 20, -35, 35, 50, -50] {
            candidates.push(div_round(correct * (100 + pct), 100));
        }
    } else {
        for steps in [2, -2, 4, -4, 6, -6, 8, -8] {
            candidates.push(correct + steps);
        }
    }
    // 念のための予備(上の候補で 4 つに届かないときだけ使われる)
    let spread = (correct.abs() / 10).max(2);
    candidates.extend((5..60).map(|k| correct.max(0) + k * spread));
    let mut picked: Vec<i64> = Vec::with_capacity(WRONG_CHOICES);
    for candidate in candidates {
        if picked.len() == WRONG_CHOICES {
            break;
        }
        if candidate >= 0
            && plausible(candidate, correct)
            && far_apart(candidate, correct)
            && picked.iter().all(|&other| far_apart(candidate, other))
        {
            picked.push(candidate);
        }
    }
    picked
}

/// 問いごとの並びの乱数(seed と問いの番号から。出した刻みには依らない)
fn order_rng(seed: u64, index: usize) -> Rng {
    Rng::new(seed ^ 0x5155_4553_5449_4F4E_u64.wrapping_mul(index as u64 + 1))
}

/// seed つきの乱数で並べ替える(Fisher–Yates)
fn shuffle<T>(items: &mut [T], rng: &mut Rng) {
    for i in (1..items.len()).rev() {
        let j = rng.below(u32::try_from(i + 1).unwrap_or(u32::MAX)) as usize;
        items.swap(i, j);
    }
}

/// 画面に出す選択肢。計算は値(表示の刻みの単位の整数)、読み取りは文
#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
pub struct Choice {
    pub id: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub text: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub value: Option<i64>,
}

/// 問いの状態
#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(tag = "state", rename_all = "snake_case")]
pub enum Status {
    NotAsked,
    /// 出そうとしたが、先に測定が要る(もう一度出せる)
    NeedsMeasurement {
        needs: Vec<Need>,
    },
    Asked,
    Answered,
}

impl Status {
    fn code(&self) -> u64 {
        match self {
            Status::NotAsked => 1,
            Status::NeedsMeasurement { .. } => 2,
            Status::Asked => 3,
            Status::Answered => 4,
        }
    }
}

/// 1 つの問いの進み
#[derive(Clone, Debug, PartialEq, Eq)]
struct Slot {
    status: Status,
    asked_tick: Option<u64>,
    answered_tick: Option<u64>,
    /// 先に測定が要るで返した回数
    blocked_asks: u32,
    choices: Vec<Choice>,
    /// 正解の選択肢の id(計算は 1 つ、読み取りは症例に書いたもの。操作は無い)
    correct_ids: Vec<String>,
    /// 計算の正しい値
    correct_value: Option<i64>,
    picked: Vec<String>,
    outcome: Option<bool>,
}

impl Slot {
    fn new() -> Self {
        Slot {
            status: Status::NotAsked,
            asked_tick: None,
            answered_tick: None,
            blocked_asks: 0,
            choices: Vec::new(),
            correct_ids: Vec::new(),
            correct_value: None,
            picked: Vec::new(),
            outcome: None,
        }
    }
}

/// 操作の問いを確かめる材料(コアの本体が作って渡す。`since_tick` は問いごとに差し替える)
#[derive(Clone, Copy)]
pub struct ActionContext<'a> {
    /// 問いを出した刻み(この刻み以降の操作だけを数える)
    pub since_tick: u64,
    /// 吸気ホールドの結果が出た刻みと、そのとき Y ピースをふさいでいたか
    pub insp_holds: &'a [(u64, bool)],
    pub exp_hold_ticks: &'a [u64],
    pub p01_ticks: &'a [u64],
    /// 点検の結果の刻み・箇所・異常があったか
    pub inspections: &'a [(u64, Site, bool)],
    pub bedside: &'a [BedsideResult],
    pub abg_ticks: &'a [u64],
    pub xray_ticks: &'a [u64],
    pub settings: &'a Settings,
    pub limits: &'a AlarmLimits,
}

impl Condition {
    fn holds(&self, cx: &ActionContext<'_>) -> bool {
        let since = |tick: &u64| *tick >= cx.since_tick;
        match self {
            Condition::InspHoldDone {} => cx.insp_holds.iter().any(|(tick, _)| since(tick)),
            Condition::ExpHoldDone {} => cx.exp_hold_ticks.iter().any(since),
            Condition::P01Done {} => cx.p01_ticks.iter().any(since),
            Condition::LeakTestDone {} => cx
                .insp_holds
                .iter()
                .any(|(tick, occluded)| since(tick) && *occluded),
            Condition::Inspected { site } => cx
                .inspections
                .iter()
                .any(|(tick, at, _)| since(tick) && at == site),
            Condition::Found { site } => cx
                .inspections
                .iter()
                .any(|(tick, at, abnormal)| since(tick) && at == site && *abnormal),
            Condition::Fixed { site } => cx.bedside.iter().any(|result| {
                matches!(result, BedsideResult::Fix { tick, site: at, changed: true }
                    if since(tick) && at == site)
            }),
            Condition::Suctioned {} => cx
                .bedside
                .iter()
                .any(|result| matches!(result, BedsideResult::Suction { tick, .. } if since(tick))),
            Condition::Examined { exam } => cx.bedside.iter().any(|result| match (result, exam) {
                (BedsideResult::Auscultation { tick, .. }, Exam::Auscultation)
                | (BedsideResult::ChestMotion { tick, .. }, Exam::ChestMotion) => since(tick),
                _ => false,
            }),
            Condition::AbgDrawn {} => cx.abg_ticks.iter().any(since),
            Condition::XrayTaken {} => cx.xray_ticks.iter().any(since),
            Condition::SettingInRange { field, min, max } => {
                (*min..=*max).contains(&field.value(cx.settings))
            }
            Condition::AlarmLimitInRange { field, min, max } => field
                .value(cx.limits)
                .is_some_and(|value| (*min..=*max).contains(&value)),
            Condition::ModeIs { mode } => cx.settings.mode == *mode,
            Condition::AllOf { conditions } => conditions.iter().all(|c| c.holds(cx)),
        }
    }

    fn check(&self, own: &str) -> Result<(), SimError> {
        match self {
            Condition::SettingInRange { min, max, .. }
            | Condition::AlarmLimitInRange { min, max, .. } => {
                if min > max {
                    return fail(format!("{own}: min は max 以下にしてください"));
                }
                Ok(())
            }
            Condition::AllOf { conditions } => {
                if conditions.is_empty() {
                    return fail(format!("{own}.conditions が空です"));
                }
                for (index, condition) in conditions.iter().enumerate() {
                    condition.check(&format!("{own}.conditions[{index}]"))?;
                }
                Ok(())
            }
            _ => Ok(()),
        }
    }
}

/// 問いの検査(読み込みのとき)
pub fn check(scenario: &Scenario) -> Result<(), SimError> {
    if scenario.kind == Kind::Case && !scenario.questions.is_empty() {
        return fail("questions は基礎の課題(kind が drill)だけに書けます".to_string());
    }
    let test_lung = scenario.patient.kind == PatientKind::TestLung;
    for (index, question) in scenario.questions.iter().enumerate() {
        let own = format!("questions[{index}]");
        if question.text().is_empty() {
            return fail(format!("{own}.text が空です"));
        }
        match question {
            QuestionConfig::Calc {
                quantity,
                dead_space_ml,
                actual_weight_dkg,
                cylinder_volume_dl,
                cylinder_pressure_dmpa,
                o2_flow_dlpm,
                ..
            } => {
                if test_lung && quantity.needs_patient() {
                    return fail(format!(
                        "{own}: テスト肺では、この計算(予測体重・血液ガス)は出せません"
                    ));
                }
                let given = [
                    ("dead_space_ml", *dead_space_ml, 0, 1000),
                    ("actual_weight_dkg", *actual_weight_dkg, 200, 3000),
                    ("cylinder_volume_dl", *cylinder_volume_dl, 1, 500),
                    ("cylinder_pressure_dmpa", *cylinder_pressure_dmpa, 1, 200),
                    ("o2_flow_dlpm", *o2_flow_dlpm, 1, 600),
                ];
                let (required, optional): (&[&str], &[&str]) = match quantity {
                    Quantity::AlveolarVentilation => (&["dead_space_ml"], &[]),
                    Quantity::VtPerPbw => (&[], &["actual_weight_dkg"]),
                    Quantity::O2CylinderTime => (
                        &[
                            "cylinder_volume_dl",
                            "cylinder_pressure_dmpa",
                            "o2_flow_dlpm",
                        ],
                        &[],
                    ),
                    _ => (&[], &[]),
                };
                for (name, value, min, max) in given {
                    match value {
                        Some(value) => {
                            if !required.contains(&name) && !optional.contains(&name) {
                                return fail(format!("{own}.{name} は、この計算には書けません"));
                            }
                            in_range(&format!("{own}.{name}"), value.into(), min, max)?;
                        }
                        None if required.contains(&name) => {
                            return fail(format!("{own}.{name} が要ります"));
                        }
                        None => {}
                    }
                }
            }
            QuestionConfig::Read {
                choices, answer, ..
            } => {
                if !(2..=8).contains(&choices.len()) {
                    return fail(format!("{own}.choices は 2〜8 個にしてください"));
                }
                for (i, choice) in choices.iter().enumerate() {
                    if choice.id.is_empty() || choice.text.is_empty() {
                        return fail(format!("{own}.choices[{i}] の id と text が要ります"));
                    }
                    if choices[..i].iter().any(|other| other.id == choice.id) {
                        return fail(format!(
                            "{own}.choices の id「{}」が重なっています",
                            choice.id
                        ));
                    }
                }
                let answer = answer.to_vec();
                if answer.is_empty() {
                    return fail(format!("{own}.answer が空です"));
                }
                for (i, id) in answer.iter().enumerate() {
                    if !choices.iter().any(|choice| choice.id == *id) {
                        return fail(format!("{own}.answer「{id}」が choices にありません"));
                    }
                    if answer[..i].contains(id) {
                        return fail(format!("{own}.answer が重なっています"));
                    }
                }
            }
            QuestionConfig::Action { condition, .. } => {
                condition.check(&format!("{own}.condition"))?;
            }
        }
    }
    Ok(())
}

/// 問いを出した結果(出来事にする)
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Asked {
    Asked { choices: Vec<Choice> },
    NeedsMeasurement { needs: Vec<Need> },
}

/// 画面に出す問い(正誤・正しい値は入れない)
#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
pub struct QuestionView {
    pub index: usize,
    pub kind: QuestionKind,
    pub text: String,
    /// 計算の種類・表示の刻みの小数の桁・単位
    #[serde(skip_serializing_if = "Option::is_none")]
    pub quantity: Option<Quantity>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub scale: Option<u32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub unit: Option<&'static str>,
    /// 読み取りで、正解が複数か(全部選ぶ問い)
    pub multiple: bool,
    pub status: Status,
    pub choices: Vec<Choice>,
    pub asked_tick: Option<u64>,
    pub answered_tick: Option<u64>,
    pub picked: Vec<String>,
}

/// 問いの指標。正しい値・正解の選択肢・正誤は、終えた後だけ入る
#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
pub struct QuestionMetrics {
    pub index: usize,
    pub kind: QuestionKind,
    pub quantity: Option<Quantity>,
    pub scale: Option<u32>,
    pub asked_tick: Option<u64>,
    pub answered_tick: Option<u64>,
    /// 先に測定が要るで返した回数
    pub blocked_asks: u32,
    pub picked: Vec<String>,
    /// 計算: 選んだ値(表示の刻みの単位の整数)
    pub picked_value: Option<i64>,
    pub correct_value: Option<i64>,
    pub correct_choices: Option<Vec<String>>,
    pub correct: Option<bool>,
}

/// 基礎の課題の問いの進み
#[derive(Clone, Debug, PartialEq, Eq, Default)]
pub struct Questions {
    slots: Vec<Slot>,
}

impl Questions {
    pub fn from_scenario(scenario: &Scenario) -> Self {
        Questions {
            slots: scenario.questions.iter().map(|_| Slot::new()).collect(),
        }
    }

    fn slot(&mut self, index: usize) -> Result<&mut Slot, SimError> {
        self.slots
            .get_mut(index)
            .ok_or_else(|| SimError::Command("その番号の問いはありません".to_string()))
    }

    /// 問いを出す。計算は、この刻みの表示の値で正解と選択肢を決める。測定が足りなければ、その状態にして返す
    pub fn ask(
        &mut self,
        configs: &[QuestionConfig],
        index: usize,
        shown: &Shown,
        seed: u64,
        tick: u64,
    ) -> Result<Asked, SimError> {
        let slot = self.slot(index)?;
        if matches!(slot.status, Status::Asked | Status::Answered) {
            return Err(SimError::Command(
                "その問いは、もう出しています".to_string(),
            ));
        }
        let Some(config) = configs.get(index) else {
            return Err(SimError::Command("その番号の問いはありません".to_string()));
        };
        let mut rng = order_rng(seed, index);
        match config {
            QuestionConfig::Calc {
                quantity,
                dead_space_ml,
                actual_weight_dkg,
                cylinder_volume_dl,
                cylinder_pressure_dmpa,
                o2_flow_dlpm,
                ..
            } => {
                let given = Given {
                    dead_space_ml: *dead_space_ml,
                    actual_weight_dkg: *actual_weight_dkg,
                    cylinder_volume_dl: *cylinder_volume_dl,
                    cylinder_pressure_dmpa: *cylinder_pressure_dmpa,
                    o2_flow_dlpm: *o2_flow_dlpm,
                };
                let computed = match compute(*quantity, &given, shown) {
                    Ok(computed) => computed,
                    Err(needs) => {
                        slot.status = Status::NeedsMeasurement {
                            needs: needs.clone(),
                        };
                        slot.blocked_asks += 1;
                        return Ok(Asked::NeedsMeasurement { needs });
                    }
                };
                let mut values = vec![computed.correct];
                values.extend(wrong_values(computed.correct, &computed.mistakes));
                shuffle(&mut values, &mut rng);
                let ids = ["a", "b", "c", "d", "e"];
                slot.choices = values
                    .iter()
                    .zip(ids)
                    .map(|(&value, id)| Choice {
                        id: id.to_string(),
                        text: None,
                        value: Some(value),
                    })
                    .collect();
                slot.correct_ids = slot
                    .choices
                    .iter()
                    .filter(|choice| choice.value == Some(computed.correct))
                    .map(|choice| choice.id.clone())
                    .collect();
                slot.correct_value = Some(computed.correct);
            }
            QuestionConfig::Read {
                choices, answer, ..
            } => {
                let mut list: Vec<Choice> = choices
                    .iter()
                    .map(|choice| Choice {
                        id: choice.id.clone(),
                        text: Some(choice.text.clone()),
                        value: None,
                    })
                    .collect();
                shuffle(&mut list, &mut rng);
                slot.choices = list;
                slot.correct_ids = answer.to_vec();
            }
            QuestionConfig::Action { .. } => {}
        }
        slot.status = Status::Asked;
        slot.asked_tick = Some(tick);
        Ok(Asked::Asked {
            choices: slot.choices.clone(),
        })
    }

    /// 出している問いに答える。計算・読み取りは選択肢の id、操作は選ばずに「できた」と答える(条件をこの時点で確かめる)
    pub fn answer(
        &mut self,
        configs: &[QuestionConfig],
        index: usize,
        picked: Option<&Picked>,
        cx: &ActionContext<'_>,
        tick: u64,
    ) -> Result<(), SimError> {
        let slot = self.slot(index)?;
        let reject = |message: &str| Err(SimError::Command(message.to_string()));
        match slot.status {
            Status::Asked => {}
            Status::Answered => return reject("その問いには、もう答えています"),
            _ => return reject("その問いは、まだ出していません"),
        }
        let Some(config) = configs.get(index) else {
            return reject("その番号の問いはありません");
        };
        let outcome = match (config, picked) {
            (QuestionConfig::Action { condition, .. }, None) => {
                let cx = ActionContext {
                    since_tick: slot.asked_tick.unwrap_or(0),
                    ..*cx
                };
                condition.holds(&cx)
            }
            (QuestionConfig::Action { .. }, Some(_)) => {
                return reject("操作の問いには choice を書きません");
            }
            (_, None) => return reject("choice(選んだ選択肢の id)が要ります"),
            (config, Some(picked)) => {
                let ids = picked.to_vec();
                let multiple = matches!(
                    config,
                    QuestionConfig::Read {
                        answer: Picked::Many(_),
                        ..
                    }
                );
                if ids.is_empty() || (!multiple && ids.len() > 1) {
                    return reject("選ぶ数が合いません");
                }
                for (i, id) in ids.iter().enumerate() {
                    if !slot.choices.iter().any(|choice| choice.id == *id) || ids[..i].contains(id)
                    {
                        return reject("選択肢に無い id か、重なりがあります");
                    }
                }
                slot.picked = ids;
                let mut a = slot.picked.clone();
                let mut b = slot.correct_ids.clone();
                a.sort();
                b.sort();
                a == b
            }
        };
        slot.outcome = Some(outcome);
        slot.status = Status::Answered;
        slot.answered_tick = Some(tick);
        Ok(())
    }

    pub fn view(&self, configs: &[QuestionConfig]) -> Vec<QuestionView> {
        self.slots
            .iter()
            .zip(configs)
            .enumerate()
            .map(|(index, (slot, config))| {
                let quantity = match config {
                    QuestionConfig::Calc { quantity, .. } => Some(*quantity),
                    _ => None,
                };
                QuestionView {
                    index,
                    kind: config.kind(),
                    text: config.text().to_string(),
                    quantity,
                    scale: quantity.map(Quantity::scale),
                    unit: quantity.map(Quantity::unit),
                    multiple: matches!(
                        config,
                        QuestionConfig::Read {
                            answer: Picked::Many(_),
                            ..
                        }
                    ),
                    status: slot.status.clone(),
                    choices: slot.choices.clone(),
                    asked_tick: slot.asked_tick,
                    answered_tick: slot.answered_tick,
                    picked: slot.picked.clone(),
                }
            })
            .collect()
    }

    /// 指標。`finished` でなければ、正しい値・正解の選択肢・正誤を入れない
    pub fn metrics(&self, configs: &[QuestionConfig], finished: bool) -> Vec<QuestionMetrics> {
        self.slots
            .iter()
            .zip(configs)
            .enumerate()
            .map(|(index, (slot, config))| {
                let quantity = match config {
                    QuestionConfig::Calc { quantity, .. } => Some(*quantity),
                    _ => None,
                };
                let picked_value = slot.picked.first().and_then(|id| {
                    slot.choices
                        .iter()
                        .find(|choice| choice.id == *id)
                        .and_then(|choice| choice.value)
                });
                let has_choices = !matches!(config, QuestionConfig::Action { .. });
                QuestionMetrics {
                    index,
                    kind: config.kind(),
                    quantity,
                    scale: quantity.map(Quantity::scale),
                    asked_tick: slot.asked_tick,
                    answered_tick: slot.answered_tick,
                    blocked_asks: slot.blocked_asks,
                    picked: slot.picked.clone(),
                    picked_value,
                    correct_value: slot.correct_value.filter(|_| finished),
                    correct_choices: (finished && has_choices && slot.asked_tick.is_some())
                        .then(|| slot.correct_ids.clone()),
                    correct: slot.outcome.filter(|_| finished),
                }
            })
            .collect()
    }

    pub fn hash_into(&self, h: &mut Fnv) {
        let write_str = |h: &mut Fnv, text: &str| {
            h.write_u64(text.len() as u64);
            for byte in text.bytes() {
                h.write_u64(byte.into());
            }
        };
        h.write_u64(self.slots.len() as u64);
        for slot in &self.slots {
            h.write_u64(slot.status.code());
            if let Status::NeedsMeasurement { needs } = &slot.status {
                for need in needs {
                    h.write_u64(need.code());
                }
            }
            h.write_opt(slot.asked_tick);
            h.write_opt(slot.answered_tick);
            h.write_u64(slot.blocked_asks.into());
            h.write_u64(slot.choices.len() as u64);
            for choice in &slot.choices {
                write_str(h, &choice.id);
                h.write_opt(choice.value.map(|v| v as u64));
            }
            h.write_u64(slot.correct_ids.len() as u64);
            for id in &slot.correct_ids {
                write_str(h, id);
            }
            h.write_opt(slot.correct_value.map(|v| v as u64));
            h.write_u64(slot.picked.len() as u64);
            for id in &slot.picked {
                write_str(h, id);
            }
            h.write_opt(slot.outcome.map(u64::from));
        }
    }
}
