//! 設定項目の範囲・刻み・設定どうしの制約(docs/models/ventilator.md「設定項目」)。
//!
//! VCV・PCV・PSV/CPAP・SIMV(量規定・圧規定)・APRV・NPPV(S・S/T・CPAP)の項目と、アラームの上下限。
//!
//! 設定が効く時期: モード・1 回換気量・吸気圧・PS・吸気時間・ポーズ・流量の形・回数・立ち上がり・APRV と NPPV の圧と時間は、
//! 次の吸気の始まりから(`BreathPlan` が吸気の始まりに写し取る。APRV の低圧・NPPV の EPAP も、次の吸気の始まりから)。PEEP・酸素濃度・トリガー・終了基準・無呼吸時間・アラームの値は、確定した刻みから。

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
    /// 目標の 1 回換気量に合わせて、吸気圧を呼吸ごとに自動で加減する圧規定の調節換気(PRVC・VC+。2026-12-16 オーナー決定)。
    /// 吸気は PCV と同じ(圧を保って時間で終わる)。調整した圧は機械が持つ(`Machine::regulated_ccm`)
    #[serde(rename = "PRVC")]
    Prvc,
    /// プレッシャーサポート(患者のトリガーだけで始まる)。PS 0 が CPAP
    #[serde(rename = "PSV")]
    Psv,
    /// SIMV(強制換気は量規定)+ PS
    #[serde(rename = "SIMV_VC")]
    SimvVc,
    /// SIMV(強制換気は圧規定)+ PS
    #[serde(rename = "SIMV_PC")]
    SimvPc,
    /// APRV(高圧相と低圧相を時間で切り替える。どちらの相でも自発呼吸できる。低圧相は呼気相)
    #[serde(rename = "APRV")]
    Aprv,
    /// NPPV(マスク。呼気弁の無い 1 本の回路。型は S・S/T・CPAP)。マスクの症例だけで使え、ほかのモードとは切り替えられない
    #[serde(rename = "NPPV")]
    Nppv,
}

impl Mode {
    /// 全部のモード(画面に出す並び)
    pub const ALL: [Mode; 8] = [
        Mode::Vcv,
        Mode::Pcv,
        Mode::Prvc,
        Mode::Psv,
        Mode::SimvVc,
        Mode::SimvPc,
        Mode::Aprv,
        Mode::Nppv,
    ];

    pub fn code(self) -> u64 {
        match self {
            Mode::Vcv => 1,
            Mode::Pcv => 2,
            Mode::Psv => 3,
            Mode::SimvVc => 4,
            Mode::SimvPc => 5,
            Mode::Aprv => 6,
            Mode::Nppv => 7,
            Mode::Prvc => 8,
        }
    }

    pub fn is_simv(self) -> bool {
        matches!(self, Mode::SimvVc | Mode::SimvPc)
    }

    /// 無呼吸のバックアップ換気が働くモードか(強制換気が時間で必ず来るモードでは働かない)。
    /// NPPV は型で決まる(S だけ。`Settings::apnea_backup`)ので、ここには入れない
    pub fn has_apnea_backup(self) -> bool {
        matches!(self, Mode::Psv | Mode::SimvVc | Mode::SimvPc)
    }

    /// PS の自発呼吸があるモードか
    pub fn has_support(self) -> bool {
        self.has_apnea_backup()
    }

    /// 強制換気が量規定か
    pub fn volume_mandatory(self) -> bool {
        matches!(self, Mode::Vcv | Mode::SimvVc)
    }

    /// 強制換気が圧規定か(APRV は別の項目の高圧・低圧を使うので入れない)
    pub fn pressure_mandatory(self) -> bool {
        matches!(self, Mode::Pcv | Mode::SimvPc)
    }

    /// 吸気時間と回数で決まる強制換気があるか(吸気時間 + ポーズ と周期の制約を見るモード)
    pub fn timed_mandatory(self) -> bool {
        matches!(
            self,
            Mode::Vcv | Mode::Pcv | Mode::Prvc | Mode::SimvVc | Mode::SimvPc
        )
    }

    /// 吸気圧を呼吸ごとに自動で加減する(PRVC)
    pub fn regulated(self) -> bool {
        self == Mode::Prvc
    }
}

/// トリガーの種類
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum TriggerType {
    /// 流量トリガー(「吸気弁の流量 − 呼気弁の流量」が設定以上)
    Flow,
    /// 圧トリガー(Y ピースの圧が「PEEP − 設定」以下)
    Pressure,
}

impl TriggerType {
    pub const ALL: [TriggerType; 2] = [TriggerType::Flow, TriggerType::Pressure];

    pub fn code(self) -> u64 {
        match self {
            TriggerType::Flow => 1,
            TriggerType::Pressure => 2,
        }
    }
}

/// NPPV の型
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub enum NppvType {
    /// 患者のトリガーだけ(吸気は IPAP。PSV と同じ終わり方)
    #[serde(rename = "S")]
    S,
    /// 患者のトリガーか、間隔(60 ÷ 回数)が過ぎたとき(機械の呼吸は吸気時間で終わる)
    #[serde(rename = "ST")]
    St,
    /// EPAP(CPAP)を保つだけ
    #[serde(rename = "CPAP")]
    Cpap,
}

impl NppvType {
    pub const ALL: [NppvType; 3] = [NppvType::S, NppvType::St, NppvType::Cpap];

    pub fn code(self) -> u64 {
        match self {
            NppvType::S => 1,
            NppvType::St => 2,
            NppvType::Cpap => 3,
        }
    }
}

/// マスクの種類(NPPV)。機械は、この設定から意図的リーク(呼気ポート)の曲線を知る
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum MaskType {
    /// 口鼻マスク
    Oronasal,
    /// 鼻マスク
    Nasal,
    /// 顔全体を覆うマスク
    FullFace,
}

impl MaskType {
    pub const ALL: [MaskType; 3] = [MaskType::Oronasal, MaskType::Nasal, MaskType::FullFace];

    pub fn code(self) -> u64 {
        match self {
            MaskType::Oronasal => 1,
            MaskType::Nasal => 2,
            MaskType::FullFace => 3,
        }
    }

    /// 呼気ポートの曲線 `q = k · P^n`(`k` は 0.01 L/min、`n` は 0.01)。
    /// 口鼻は仕様書の値(k 7.3・n 0.56。10 cmH2O で約 27 L/min)。鼻と顔全体は【独自】(鼻は小さめ・顔全体は大きめのポート)
    pub fn port_curve(self) -> (u32, u32) {
        match self {
            MaskType::Oronasal => (730, 56),
            MaskType::Nasal => (620, 56),
            MaskType::FullFace => (900, 56),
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
    pub const ALL: [FlowShape; 2] = [FlowShape::Square, FlowShape::Decelerating];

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
/// 呼吸回数(/分。SIMV): 2〜60・1 刻み
pub const RATE_SIMV_BPM: Range = Range::new(2, 60, 1);
/// 吸気時間(ms): 0.3〜5.0 秒・0.1 秒刻み
pub const TI_MS: Range = Range::new(300, 5000, 100);
/// 吸気ポーズ(ms。VCV): 0〜1.0 秒・0.1 秒刻み
pub const PAUSE_MS: Range = Range::new(0, 1000, 100);
/// PEEP(0.01 cmH2O): 0〜40・1 刻み
pub const PEEP_CCM: Range = Range::new(0, 4000, 100);
/// 吸気圧(0.01 cmH2O。PEEP からの高さ): 5〜60・1 刻み
pub const PINSP_CCM: Range = Range::new(500, 6000, 100);
/// PS(0.01 cmH2O。PEEP からの高さ): 0〜40・1 刻み。0 が CPAP
pub const PS_CCM: Range = Range::new(0, 4000, 100);
/// 流量トリガー(mL/min): 1.0〜15 L/min・0.5 刻み
pub const FLOW_TRIGGER_MLPM: Range = Range::new(1000, 15_000, 500);
/// 圧トリガー(0.01 cmH2O。PEEP より下): 0.5〜10・0.5 刻み
pub const PRESSURE_TRIGGER_CCM: Range = Range::new(50, 1000, 50);
/// PSV の終了基準(最大流量に対する %): 10〜70・5 刻み
pub const PSV_CYCLE_PCT: Range = Range::new(10, 70, 5);
/// 無呼吸時間(ms): 10〜60 秒・5 秒刻み
pub const APNEA_MS: Range = Range::new(10_000, 60_000, 5000);
/// 酸素濃度(%): 21〜100・1 刻み
pub const FIO2_PCT: Range = Range::new(21, 100, 1);
/// 圧の立ち上がり時間(ms): 0.05〜0.4 秒・0.05 秒刻み
pub const RISE_MS: Range = Range::new(50, 400, 50);
/// 気道内圧の上限のアラーム(0.01 cmH2O): 10〜80・1 刻み
pub const PAW_HIGH_CCM: Range = Range::new(1000, 8000, 100);
/// 1 回換気量の下限のアラーム(mL): 0〜2000・10 刻み。0 は鳴らない
pub const VT_LOW_ML: Range = Range::new(0, 2000, 10);
/// 気道内圧の下限のアラーム(0.01 cmH2O): 0〜60・1 刻み。0 は鳴らない
pub const PAW_LOW_CCM: Range = Range::new(0, 6000, 100);
/// 分時換気量の上限のアラーム(mL/min): 1.0〜60 L/min・0.1 刻み
pub const MV_HIGH_MLPM: Range = Range::new(1000, 60_000, 100);
/// 分時換気量の下限のアラーム(mL/min): 0〜40 L/min・0.1 刻み。0 は鳴らない
pub const MV_LOW_MLPM: Range = Range::new(0, 40_000, 100);
/// 1 回換気量の上限のアラーム(mL): 50〜3000・10 刻み
pub const VT_HIGH_ML: Range = Range::new(50, 3000, 10);
/// 呼吸回数の上限のアラーム(/分): 10〜80・1 刻み
pub const RATE_HIGH_BPM: Range = Range::new(10, 80, 1);
/// EtCO2 の上限のアラーム(0.1 mmHg): 20〜100 mmHg・1 刻み
pub const ETCO2_HIGH_DMMHG: Range = Range::new(200, 1000, 10);
/// EtCO2 の下限のアラーム(0.1 mmHg): 0〜60 mmHg・1 刻み。0 は鳴らない
pub const ETCO2_LOW_DMMHG: Range = Range::new(0, 600, 10);
/// SpO2 の下限のアラーム(0.1 %): 70〜100 %・1 刻み
pub const SPO2_LOW_PERMIL: Range = Range::new(700, 1000, 10);
/// 心拍数の上限のアラーム(/分): 40〜250・1 刻み【独自】
pub const HR_HIGH_BPM: Range = Range::new(40, 250, 1);
/// 心拍数の下限のアラーム(/分): 0〜200・1 刻み。0 は鳴らない【独自】
pub const HR_LOW_BPM: Range = Range::new(0, 200, 1);
/// 動脈圧(収縮期)の上限のアラーム(mmHg): 50〜300・5 刻み【独自】
pub const ABP_HIGH_MMHG: Range = Range::new(50, 300, 5);
/// 動脈圧(収縮期)の下限のアラーム(mmHg): 0〜250・5 刻み。0 は鳴らない【独自】
pub const ABP_LOW_MMHG: Range = Range::new(0, 250, 5);
/// APRV の高圧(0.01 cmH2O。絶対の圧): 5〜45・1 刻み
pub const APRV_HIGH_CCM: Range = Range::new(500, 4500, 100);
/// APRV の低圧(0.01 cmH2O。絶対の圧): 0〜20・1 刻み
pub const APRV_LOW_CCM: Range = Range::new(0, 2000, 100);
/// APRV の高圧の時間(ms): 0.5〜15 秒・0.1 秒刻み
pub const APRV_HIGH_MS: Range = Range::new(500, 15_000, 100);
/// APRV の低圧の時間(ms): 0.2〜2.0 秒・0.05 秒刻み
pub const APRV_LOW_MS: Range = Range::new(200, 2000, 50);
/// NPPV の IPAP(0.01 cmH2O。絶対の圧): 5〜40・1 刻み
pub const IPAP_CCM: Range = Range::new(500, 4000, 100);
/// NPPV の EPAP・CPAP(0.01 cmH2O。絶対の圧): 4〜20・1 刻み
pub const EPAP_CCM: Range = Range::new(400, 2000, 100);
/// NPPV の S/T の回数(/分): 4〜40・1 刻み
pub const NPPV_RATE_BPM: Range = Range::new(4, 40, 1);
/// NPPV の機械の呼吸の吸気時間(ms): 0.4〜2.5 秒・0.1 秒刻み
pub const NPPV_TI_MS: Range = Range::new(400, 2500, 100);
/// NPPV の最大吸気時間(ms): 0.5〜2.5 秒・0.1 秒刻み
pub const NPPV_MAX_TI_MS: Range = Range::new(500, 2500, 100);
/// NPPV の立ち上がり(ms): 0.05〜0.5 秒・0.05 秒刻み
pub const NPPV_RISE_MS: Range = Range::new(50, 500, 50);
/// ATC(チューブの抵抗の補正)の割合(%): 0〜100・10 刻み。0 は切
pub const ATC_PCT: Range = Range::new(0, 100, 10);

/// 数の設定項目の 1 つ(名前・整数の単位・範囲と、`Settings` からの値の読み方)。
/// `Settings::check` と、画面に渡す `settings_spec`(`machine::spec`)の両方が、この表を使う
#[derive(Clone, Copy, Debug)]
pub struct NumberItem {
    /// 項目の名前(`SettingsChange` の項目名と同じ)
    pub field: &'static str,
    /// 整数の単位(例: `0.01 cmH2O`)
    pub unit: &'static str,
    pub range: Range,
    get: fn(&Settings) -> i64,
}

impl NumberItem {
    const fn new(
        field: &'static str,
        unit: &'static str,
        range: Range,
        get: fn(&Settings) -> i64,
    ) -> Self {
        NumberItem {
            field,
            unit,
            range,
            get,
        }
    }

    /// この項目の、設定の値
    pub fn value(&self, settings: &Settings) -> i64 {
        (self.get)(settings)
    }
}

/// 整数の単位の書き方
const UNIT_ML: &str = "mL";
const UNIT_BPM: &str = "/min";
const UNIT_MS: &str = "ms";
const UNIT_CCM: &str = "0.01 cmH2O";
const UNIT_PCT: &str = "%";
const UNIT_MLPM: &str = "mL/min";
const UNIT_DMMHG: &str = "0.1 mmHg";
const UNIT_PERMIL: &str = "0.1 %";
const UNIT_MMHG: &str = "mmHg";

/// 数の設定項目の全部(`Settings::check` が見る順)。呼吸回数の範囲は、モードで変わる(SIMV は 2 から)
pub fn number_items(mode: Mode) -> [NumberItem; 24] {
    let rate = if mode.is_simv() {
        RATE_SIMV_BPM
    } else {
        RATE_BPM
    };
    [
        NumberItem::new("vt_ml", UNIT_ML, VT_ML, |s| s.vt_ml.into()),
        NumberItem::new("rate_bpm", UNIT_BPM, rate, |s| s.rate_bpm.into()),
        NumberItem::new("ti_ms", UNIT_MS, TI_MS, |s| s.ti_ms.into()),
        NumberItem::new("pause_ms", UNIT_MS, PAUSE_MS, |s| s.pause_ms.into()),
        NumberItem::new("peep_ccm", UNIT_CCM, PEEP_CCM, |s| s.peep_ccm.into()),
        NumberItem::new("pinsp_ccm", UNIT_CCM, PINSP_CCM, |s| s.pinsp_ccm.into()),
        NumberItem::new("fio2_pct", UNIT_PCT, FIO2_PCT, |s| s.fio2_pct.into()),
        NumberItem::new("rise_ms", UNIT_MS, RISE_MS, |s| s.rise_ms.into()),
        NumberItem::new("ps_ccm", UNIT_CCM, PS_CCM, |s| s.ps_ccm.into()),
        NumberItem::new("flow_trigger_mlpm", UNIT_MLPM, FLOW_TRIGGER_MLPM, |s| {
            s.flow_trigger_mlpm.into()
        }),
        NumberItem::new(
            "pressure_trigger_ccm",
            UNIT_CCM,
            PRESSURE_TRIGGER_CCM,
            |s| s.pressure_trigger_ccm.into(),
        ),
        NumberItem::new("psv_cycle_pct", UNIT_PCT, PSV_CYCLE_PCT, |s| {
            s.psv_cycle_pct.into()
        }),
        NumberItem::new("apnea_ms", UNIT_MS, APNEA_MS, |s| s.apnea_ms.into()),
        NumberItem::new("aprv_high_ccm", UNIT_CCM, APRV_HIGH_CCM, |s| {
            s.aprv_high_ccm.into()
        }),
        NumberItem::new("aprv_low_ccm", UNIT_CCM, APRV_LOW_CCM, |s| {
            s.aprv_low_ccm.into()
        }),
        NumberItem::new("aprv_high_ms", UNIT_MS, APRV_HIGH_MS, |s| {
            s.aprv_high_ms.into()
        }),
        NumberItem::new("aprv_low_ms", UNIT_MS, APRV_LOW_MS, |s| {
            s.aprv_low_ms.into()
        }),
        NumberItem::new("ipap_ccm", UNIT_CCM, IPAP_CCM, |s| s.ipap_ccm.into()),
        NumberItem::new("epap_ccm", UNIT_CCM, EPAP_CCM, |s| s.epap_ccm.into()),
        NumberItem::new("nppv_rate_bpm", UNIT_BPM, NPPV_RATE_BPM, |s| {
            s.nppv_rate_bpm.into()
        }),
        NumberItem::new("nppv_ti_ms", UNIT_MS, NPPV_TI_MS, |s| s.nppv_ti_ms.into()),
        NumberItem::new("nppv_max_ti_ms", UNIT_MS, NPPV_MAX_TI_MS, |s| {
            s.nppv_max_ti_ms.into()
        }),
        NumberItem::new("nppv_rise_ms", UNIT_MS, NPPV_RISE_MS, |s| {
            s.nppv_rise_ms.into()
        }),
        NumberItem::new("atc_pct", UNIT_PCT, ATC_PCT, |s| s.atc_pct.into()),
    ]
}

/// アラームの上下限の項目の 1 つ(名前・整数の単位・範囲・0 で鳴らないか、と値の読み方)。
/// `AlarmLimits::check` と `settings_spec` の両方が、この表を使う
#[derive(Clone, Copy, Debug)]
pub struct AlarmItem {
    /// 項目の名前(`AlarmLimitsChange` の項目名と同じ)
    pub field: &'static str,
    /// 整数の単位
    pub unit: &'static str,
    pub range: Range,
    /// 0 は「鳴らない」(下限の項目)
    pub zero_off: bool,
    get: fn(&AlarmLimits) -> Option<i64>,
}

impl AlarmItem {
    /// この項目の値。決まっていなければ無い
    pub fn value(&self, limits: &AlarmLimits) -> Option<i64> {
        (self.get)(limits)
    }
}

/// アラームの上下限の項目の全部(`AlarmLimits::check` が見る順)
pub const ALARM_ITEMS: [AlarmItem; 14] = [
    AlarmItem {
        field: "paw_high_ccm",
        unit: UNIT_CCM,
        range: PAW_HIGH_CCM,
        zero_off: false,
        get: |l| l.paw_high_ccm.map(i64::from),
    },
    AlarmItem {
        field: "paw_low_ccm",
        unit: UNIT_CCM,
        range: PAW_LOW_CCM,
        zero_off: true,
        get: |l| l.paw_low_ccm.map(i64::from),
    },
    AlarmItem {
        field: "mv_high_mlpm",
        unit: UNIT_MLPM,
        range: MV_HIGH_MLPM,
        zero_off: false,
        get: |l| l.mv_high_mlpm.map(i64::from),
    },
    AlarmItem {
        field: "mv_low_mlpm",
        unit: UNIT_MLPM,
        range: MV_LOW_MLPM,
        zero_off: true,
        get: |l| l.mv_low_mlpm.map(i64::from),
    },
    AlarmItem {
        field: "vt_high_ml",
        unit: UNIT_ML,
        range: VT_HIGH_ML,
        zero_off: false,
        get: |l| l.vt_high_ml.map(i64::from),
    },
    AlarmItem {
        field: "vt_low_ml",
        unit: UNIT_ML,
        range: VT_LOW_ML,
        zero_off: true,
        get: |l| l.vt_low_ml.map(i64::from),
    },
    AlarmItem {
        field: "rate_high_bpm",
        unit: UNIT_BPM,
        range: RATE_HIGH_BPM,
        zero_off: false,
        get: |l| l.rate_high_bpm.map(i64::from),
    },
    AlarmItem {
        field: "etco2_high_dmmhg",
        unit: UNIT_DMMHG,
        range: ETCO2_HIGH_DMMHG,
        zero_off: false,
        get: |l| l.etco2_high_dmmhg.map(i64::from),
    },
    AlarmItem {
        field: "etco2_low_dmmhg",
        unit: UNIT_DMMHG,
        range: ETCO2_LOW_DMMHG,
        zero_off: true,
        get: |l| l.etco2_low_dmmhg.map(i64::from),
    },
    AlarmItem {
        field: "spo2_low_permil",
        unit: UNIT_PERMIL,
        range: SPO2_LOW_PERMIL,
        zero_off: false,
        get: |l| l.spo2_low_permil.map(i64::from),
    },
    AlarmItem {
        field: "hr_high_bpm",
        unit: UNIT_BPM,
        range: HR_HIGH_BPM,
        zero_off: false,
        get: |l| l.hr_high_bpm.map(i64::from),
    },
    AlarmItem {
        field: "hr_low_bpm",
        unit: UNIT_BPM,
        range: HR_LOW_BPM,
        zero_off: true,
        get: |l| l.hr_low_bpm.map(i64::from),
    },
    AlarmItem {
        field: "abp_high_mmhg",
        unit: UNIT_MMHG,
        range: ABP_HIGH_MMHG,
        zero_off: false,
        get: |l| l.abp_high_mmhg.map(i64::from),
    },
    AlarmItem {
        field: "abp_low_mmhg",
        unit: UNIT_MMHG,
        range: ABP_LOW_MMHG,
        zero_off: true,
        get: |l| l.abp_low_mmhg.map(i64::from),
    },
];

/// 気道内圧の上限が決まるまで(準備の時間の間)に、吸気を打ち切る値(0.01 cmH2O)。
/// 準備の時間に呼吸が無かった症例では、これがそのまま既定になる
pub const PAW_HIGH_PROVISIONAL_CCM: i32 = 4000;
/// 既定: 気道内圧の上限は、準備の時間の最後の呼吸のピーク圧よりこれだけ上(0.01 cmH2O。安全対策マニュアルの目安)
pub const PAW_HIGH_ABOVE_PEAK_CCM: i64 = 1000;
/// 既定: 気道内圧の下限は、準備の時間の最後の呼吸のピーク圧に対する %(安全対策マニュアルの目安「約 70 %」)
pub const PAW_LOW_DEFAULT_PCT: i64 = 70;
/// 気道内圧の下限の既定: 準備の時間に呼吸が無かったときは、PEEP よりこれだけ上(0.01 cmH2O)
pub const PAW_LOW_ABOVE_PEEP_CCM: i32 = 300;
/// 気道内圧の下限の既定の、いちばん低い値(0.01 cmH2O)
pub const PAW_LOW_DEFAULT_MIN_CCM: i64 = 100;
/// 既定: 分時換気量の上限・下限は、症例の始めの値に対する %
pub const MV_HIGH_DEFAULT_PCT: i64 = 140;
pub const MV_LOW_DEFAULT_PCT: i64 = 70;
/// 既定: 1 回換気量の上限・下限は、症例の始めの値に対する %
pub const VT_HIGH_DEFAULT_PCT: i64 = 160;
pub const VT_LOW_DEFAULT_PCT: i64 = 60;
/// 既定: 呼吸回数の上限(/分)
pub const RATE_HIGH_DEFAULT_BPM: u32 = 35;
/// 既定: EtCO2 の上限・下限(0.1 mmHg)
pub const ETCO2_HIGH_DEFAULT_DMMHG: u32 = 550;
pub const ETCO2_LOW_DEFAULT_DMMHG: u32 = 280;
/// 既定: SpO2 の下限(0.1 %)
pub const SPO2_LOW_DEFAULT_PERMIL: u32 = 900;
/// 既定: 心拍数の上限・下限(/分)と、動脈圧(収縮期)の上限・下限(mmHg)。画面が決めていた既定と同じ(2026-12-15 にコアへ移した)
pub const HR_HIGH_DEFAULT_BPM: u32 = 120;
pub const HR_LOW_DEFAULT_BPM: u32 = 50;
pub const ABP_HIGH_DEFAULT_MMHG: u32 = 160;
pub const ABP_LOW_DEFAULT_MMHG: u32 = 90;

/// 吸気時間 + ポーズ が、周期に占めてよい割合の上限(%)
const MAX_INSP_PCT: u64 = 80;
/// 呼気の時間の下限(ms)
const MIN_EXP_MS: u64 = 200;
/// PEEP + 吸気圧 の上限(0.01 cmH2O)
const MAX_TOTAL_PRESSURE_CCM: i32 = 8000;
/// 気道内圧の上限のアラームの既定と、症例に書いた上限は、PEEP よりこれだけ上を越えていること(0.01 cmH2O)。
/// 学習者の操作では見ない(上限より高い PEEP・PS も、上限を PEEP より下げるのも受け付ける)
pub const PAW_HIGH_ABOVE_PEEP_CCM: i32 = 500;
/// APRV の高圧は、低圧よりこれだけ上(0.01 cmH2O)
const APRV_MIN_SPAN_CCM: i32 = 500;
/// NPPV の S・S/T の IPAP は、EPAP よりこれだけ上(0.01 cmH2O)
const NPPV_MIN_SPAN_CCM: i32 = 200;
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
    /// PS(0.01 cmH2O。PEEP からの高さ。PSV・SIMV の自発呼吸)。0 が CPAP
    pub ps_ccm: i32,
    /// トリガーの種類
    pub trigger_type: TriggerType,
    /// 流量トリガー(mL/min)
    pub flow_trigger_mlpm: u32,
    /// 圧トリガー(0.01 cmH2O。PEEP より下)
    pub pressure_trigger_ccm: i32,
    /// PSV の終了基準(最大流量に対する %)
    pub psv_cycle_pct: u32,
    /// 無呼吸時間(ms)
    pub apnea_ms: u32,
    /// APRV の高圧(0.01 cmH2O。絶対の圧)
    pub aprv_high_ccm: i32,
    /// APRV の低圧(0.01 cmH2O。絶対の圧)。低圧相(呼気相)の呼気弁が、これを PEEP として保つ
    pub aprv_low_ccm: i32,
    /// APRV の高圧の時間(ms)
    pub aprv_high_ms: u32,
    /// APRV の低圧の時間(ms)
    pub aprv_low_ms: u32,
    /// NPPV の型
    pub nppv_type: NppvType,
    /// マスクの種類(NPPV)
    pub mask_type: MaskType,
    /// NPPV の IPAP(0.01 cmH2O。絶対の圧)
    pub ipap_ccm: i32,
    /// NPPV の EPAP・CPAP(0.01 cmH2O。絶対の圧)
    pub epap_ccm: i32,
    /// NPPV の S/T の回数(/分)
    pub nppv_rate_bpm: u32,
    /// NPPV の機械の呼吸の吸気時間(ms)
    pub nppv_ti_ms: u32,
    /// NPPV の患者のトリガーの呼吸の最大吸気時間(ms)
    pub nppv_max_ti_ms: u32,
    /// NPPV の立ち上がり(ms)
    pub nppv_rise_ms: u32,
    /// ATC(気管チューブの抵抗の補正)の割合(%。0 は切)。PS の吸気の目標の圧に、チューブの圧の低下 × 割合を足す
    pub atc_pct: u32,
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
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub ps_ccm: Option<i32>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub trigger_type: Option<TriggerType>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub flow_trigger_mlpm: Option<u32>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub pressure_trigger_ccm: Option<i32>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub psv_cycle_pct: Option<u32>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub apnea_ms: Option<u32>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub aprv_high_ccm: Option<i32>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub aprv_low_ccm: Option<i32>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub aprv_high_ms: Option<u32>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub aprv_low_ms: Option<u32>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub nppv_type: Option<NppvType>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub mask_type: Option<MaskType>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub ipap_ccm: Option<i32>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub epap_ccm: Option<i32>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub nppv_rate_bpm: Option<u32>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub nppv_ti_ms: Option<u32>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub nppv_max_ti_ms: Option<u32>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub nppv_rise_ms: Option<u32>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub atc_pct: Option<u32>,
}

impl SettingsChange {
    /// 変える項目が 1 つも無い
    pub fn is_empty(&self) -> bool {
        *self == SettingsChange::default()
    }
}

/// アラームの上下限(docs/models/ventilator.md「アラーム」)。
///
/// 症例に書かなければ、準備の時間の終わりに既定に決まる(`Machine::resolve_default_limits`)。
/// 決まるまでは `None` で、そのアラームは鳴らない(気道内圧の上限だけは、決まるまで 40 cmH2O で吸気を打ち切る)。EtCO2 と SpO2 は、患者のモニターの値で鳴る(テスト肺は鳴らない)
#[derive(Clone, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct AlarmLimits {
    /// 気道内圧の上限(0.01 cmH2O)。達したら、その場で吸気を打ち切る。使うのは `paw_high_or_provisional_ccm`。
    /// 既定は、準備の時間の最後の呼吸のピーク圧 + 10 cmH2O(1 cmH2O に丸め、PEEP + 6 以上・10〜80 に収める)。
    /// 設定・上限の変更では、上限と PEEP・PS の関係を見ない(上限に当たれば吸気を打ち切ってアラームが鳴り、学習者が合わせ直す)
    #[serde(default)]
    pub paw_high_ccm: Option<i32>,
    /// 気道内圧の下限(0.01 cmH2O)。2 呼吸続けてピーク圧が届かないと鳴る。0 は鳴らない。
    /// 既定は、準備の時間の最後の呼吸のピーク圧の 70 %(1 cmH2O に丸め、下は 1)。呼吸が無ければ PEEP + 3
    #[serde(default)]
    pub paw_low_ccm: Option<i32>,
    /// 分時換気量の上限(mL/min)。既定は、症例の始めの値の 1.4 倍(0.1 L/min に丸める)
    #[serde(default)]
    pub mv_high_mlpm: Option<u32>,
    /// 分時換気量の下限(mL/min)。既定は、症例の始めの値の 0.7 倍(0.1 L/min に丸める)。0 は鳴らない
    #[serde(default)]
    pub mv_low_mlpm: Option<u32>,
    /// 1 回換気量の上限(mL)。呼気の量が 3 呼吸続けて越えると鳴る。既定は、症例の始めの値の 1.6 倍(10 mL に丸める)
    #[serde(default)]
    pub vt_high_ml: Option<u32>,
    /// 1 回換気量の下限(mL)。呼気の量が 3 呼吸続けて下回ると鳴る。バックアップ換気から戻る基準にも使う。
    /// 既定は、症例の始めの値(最後の呼吸の呼気の量)の 0.6 倍(10 mL に丸める)。0 は鳴らない
    #[serde(default)]
    pub vt_low_ml: Option<u32>,
    /// 呼吸回数の上限(/分)。既定 35
    #[serde(default)]
    pub rate_high_bpm: Option<u32>,
    /// EtCO2 の上限(0.1 mmHg)。既定 55 mmHg
    #[serde(default)]
    pub etco2_high_dmmhg: Option<u32>,
    /// EtCO2 の下限(0.1 mmHg)。既定 28 mmHg。0 は鳴らない
    #[serde(default)]
    pub etco2_low_dmmhg: Option<u32>,
    /// SpO2 の下限(0.1 %)。既定 90 %。患者のモニターのアラーム
    #[serde(default)]
    pub spo2_low_permil: Option<u32>,
    /// 心拍数の上限(/分)。既定 120。患者のモニターのアラーム
    #[serde(default)]
    pub hr_high_bpm: Option<u32>,
    /// 心拍数の下限(/分)。既定 50。0 は鳴らない
    #[serde(default)]
    pub hr_low_bpm: Option<u32>,
    /// 動脈圧(収縮期)の上限(mmHg)。既定 160。患者のモニターのアラーム
    #[serde(default)]
    pub abp_high_mmhg: Option<u32>,
    /// 動脈圧(収縮期)の下限(mmHg)。既定 90。0 は鳴らない
    #[serde(default)]
    pub abp_low_mmhg: Option<u32>,
}

/// アラームの上下限の変更。書いた項目だけが変わる(まとめて確定する)
#[derive(Clone, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct AlarmLimitsChange {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub paw_high_ccm: Option<i32>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub paw_low_ccm: Option<i32>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub mv_high_mlpm: Option<u32>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub mv_low_mlpm: Option<u32>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub vt_high_ml: Option<u32>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub vt_low_ml: Option<u32>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub rate_high_bpm: Option<u32>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub etco2_high_dmmhg: Option<u32>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub etco2_low_dmmhg: Option<u32>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub spo2_low_permil: Option<u32>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub hr_high_bpm: Option<u32>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub hr_low_bpm: Option<u32>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub abp_high_mmhg: Option<u32>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub abp_low_mmhg: Option<u32>,
}

impl AlarmLimitsChange {
    /// 変える項目が 1 つも無い
    pub fn is_empty(&self) -> bool {
        *self == AlarmLimitsChange::default()
    }
}

impl AlarmLimits {
    /// 吸気を打ち切る気道内圧の上限。決まる前(準備の時間の間)は 40 cmH2O
    pub fn paw_high_or_provisional_ccm(&self) -> i32 {
        self.paw_high_ccm.unwrap_or(PAW_HIGH_PROVISIONAL_CCM)
    }

    /// 変更を当てた後の上下限(自分は変えない)
    pub fn with(&self, change: &AlarmLimitsChange) -> Self {
        AlarmLimits {
            paw_high_ccm: change.paw_high_ccm.or(self.paw_high_ccm),
            paw_low_ccm: change.paw_low_ccm.or(self.paw_low_ccm),
            mv_high_mlpm: change.mv_high_mlpm.or(self.mv_high_mlpm),
            mv_low_mlpm: change.mv_low_mlpm.or(self.mv_low_mlpm),
            vt_high_ml: change.vt_high_ml.or(self.vt_high_ml),
            vt_low_ml: change.vt_low_ml.or(self.vt_low_ml),
            rate_high_bpm: change.rate_high_bpm.or(self.rate_high_bpm),
            etco2_high_dmmhg: change.etco2_high_dmmhg.or(self.etco2_high_dmmhg),
            etco2_low_dmmhg: change.etco2_low_dmmhg.or(self.etco2_low_dmmhg),
            spo2_low_permil: change.spo2_low_permil.or(self.spo2_low_permil),
            hr_high_bpm: change.hr_high_bpm.or(self.hr_high_bpm),
            hr_low_bpm: change.hr_low_bpm.or(self.hr_low_bpm),
            abp_high_mmhg: change.abp_high_mmhg.or(self.abp_high_mmhg),
            abp_low_mmhg: change.abp_low_mmhg.or(self.abp_low_mmhg),
        }
    }

    /// 項目ごとの範囲と刻みと、下限が上限より低いことを見る(決まっていない項目は見ない。下限 0 は「鳴らない」なので比べない)
    pub fn check(&self) -> Result<(), String> {
        for item in &ALARM_ITEMS {
            if let Some(value) = item.value(self) {
                item.range.check(item.field, value)?;
            }
        }
        let pairs: [(&str, Option<i64>, Option<i64>); 6] = [
            (
                "気道内圧",
                self.paw_low_ccm.map(i64::from),
                self.paw_high_ccm.map(i64::from),
            ),
            (
                "分時換気量",
                self.mv_low_mlpm.map(i64::from),
                self.mv_high_mlpm.map(i64::from),
            ),
            (
                "1 回換気量",
                self.vt_low_ml.map(i64::from),
                self.vt_high_ml.map(i64::from),
            ),
            (
                "EtCO2",
                self.etco2_low_dmmhg.map(i64::from),
                self.etco2_high_dmmhg.map(i64::from),
            ),
            (
                "心拍数",
                self.hr_low_bpm.map(i64::from),
                self.hr_high_bpm.map(i64::from),
            ),
            (
                "動脈圧",
                self.abp_low_mmhg.map(i64::from),
                self.abp_high_mmhg.map(i64::from),
            ),
        ];
        for (name, low, high) in pairs {
            if let (Some(low), Some(high)) = (low, high)
                && low > 0
                && low >= high
            {
                return Err(format!("{name}の下限が、上限と同じか上になります"));
            }
        }
        Ok(())
    }

    pub fn hash_into(&self, h: &mut Fnv) {
        h.write_opt(self.paw_high_ccm.map(|v| i64::from(v) as u64));
        h.write_opt(self.paw_low_ccm.map(|v| i64::from(v) as u64));
        h.write_opt(self.mv_high_mlpm.map(u64::from));
        h.write_opt(self.mv_low_mlpm.map(u64::from));
        h.write_opt(self.vt_high_ml.map(u64::from));
        h.write_opt(self.vt_low_ml.map(u64::from));
        h.write_opt(self.rate_high_bpm.map(u64::from));
        h.write_opt(self.etco2_high_dmmhg.map(u64::from));
        h.write_opt(self.etco2_low_dmmhg.map(u64::from));
        h.write_opt(self.spo2_low_permil.map(u64::from));
        h.write_opt(self.hr_high_bpm.map(u64::from));
        h.write_opt(self.hr_low_bpm.map(u64::from));
        h.write_opt(self.abp_high_mmhg.map(u64::from));
        h.write_opt(self.abp_low_mmhg.map(u64::from));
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
            ps_ccm: 800,
            trigger_type: TriggerType::Flow,
            flow_trigger_mlpm: 2000,
            pressure_trigger_ccm: 200,
            psv_cycle_pct: 25,
            apnea_ms: 20_000,
            aprv_high_ccm: 2500,
            aprv_low_ccm: 0,
            aprv_high_ms: 4000,
            aprv_low_ms: 500,
            nppv_type: NppvType::St,
            mask_type: MaskType::Oronasal,
            ipap_ccm: 1000,
            epap_ccm: 400,
            nppv_rate_bpm: 12,
            nppv_ti_ms: 1200,
            nppv_max_ti_ms: 1300,
            nppv_rise_ms: 200,
            atc_pct: 0,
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
            ps_ccm: change.ps_ccm.unwrap_or(self.ps_ccm),
            trigger_type: change.trigger_type.unwrap_or(self.trigger_type),
            flow_trigger_mlpm: change.flow_trigger_mlpm.unwrap_or(self.flow_trigger_mlpm),
            pressure_trigger_ccm: change
                .pressure_trigger_ccm
                .unwrap_or(self.pressure_trigger_ccm),
            psv_cycle_pct: change.psv_cycle_pct.unwrap_or(self.psv_cycle_pct),
            apnea_ms: change.apnea_ms.unwrap_or(self.apnea_ms),
            aprv_high_ccm: change.aprv_high_ccm.unwrap_or(self.aprv_high_ccm),
            aprv_low_ccm: change.aprv_low_ccm.unwrap_or(self.aprv_low_ccm),
            aprv_high_ms: change.aprv_high_ms.unwrap_or(self.aprv_high_ms),
            aprv_low_ms: change.aprv_low_ms.unwrap_or(self.aprv_low_ms),
            nppv_type: change.nppv_type.unwrap_or(self.nppv_type),
            mask_type: change.mask_type.unwrap_or(self.mask_type),
            ipap_ccm: change.ipap_ccm.unwrap_or(self.ipap_ccm),
            epap_ccm: change.epap_ccm.unwrap_or(self.epap_ccm),
            nppv_rate_bpm: change.nppv_rate_bpm.unwrap_or(self.nppv_rate_bpm),
            nppv_ti_ms: change.nppv_ti_ms.unwrap_or(self.nppv_ti_ms),
            nppv_max_ti_ms: change.nppv_max_ti_ms.unwrap_or(self.nppv_max_ti_ms),
            nppv_rise_ms: change.nppv_rise_ms.unwrap_or(self.nppv_rise_ms),
            atc_pct: change.atc_pct.unwrap_or(self.atc_pct),
        }
    }

    /// 呼気相に保つ圧(0.01 cmH2O。絶対の圧)。PEEP の代わりに、APRV は低圧、NPPV は EPAP
    pub fn base_ccm(&self) -> i32 {
        match self.mode {
            Mode::Aprv => self.aprv_low_ccm,
            Mode::Nppv => self.epap_ccm,
            _ => self.peep_ccm,
        }
    }

    /// 無呼吸のバックアップ換気が働くか(PSV/CPAP・SIMV・NPPV の S)。NPPV の CPAP はアラームだけ、S/T は間隔で必ず来る
    pub fn apnea_backup(&self) -> bool {
        self.mode.has_apnea_backup() || (self.mode == Mode::Nppv && self.nppv_type == NppvType::S)
    }

    /// 無呼吸のアラームだけを出すか(NPPV の CPAP)
    pub fn apnea_alarm_only(&self) -> bool {
        self.mode == Mode::Nppv && self.nppv_type == NppvType::Cpap
    }

    /// NPPV の S/T の間隔(ms)= 60 秒 ÷ 回数(1 ms に丸める)
    pub fn nppv_period_ms(&self) -> u32 {
        let period = div_round(MINUTE_MS as i64, i64::from(self.nppv_rate_bpm.max(1)));
        u32::try_from(period).unwrap_or(u32::MAX)
    }

    /// 周期(ms)= 60 秒 ÷ 回数(1 ms に丸める)
    pub fn period_ms(&self) -> u32 {
        let period = div_round(MINUTE_MS as i64, i64::from(self.rate_bpm.max(1)));
        u32::try_from(period).unwrap_or(u32::MAX)
    }

    /// 強制換気の吸気相の長さ(ms)。量規定は吸気時間 + ポーズ、圧規定は吸気時間。PSV には強制換気が無い(吸気時間を返す)
    pub fn insp_ms(&self) -> u32 {
        if self.mode.volume_mandatory() {
            self.ti_ms + self.pause_ms
        } else {
            self.ti_ms
        }
    }

    /// 項目ごとの範囲・刻みと、設定どうしの制約を見る。どれかに当たれば、理由を返す。
    /// アラームの上下限との関係は見ない(気道内圧の上限より高い PEEP・PS も受け付け、圧が上限に当たれば上限のアラームが鳴る。
    /// 症例の最初の設定だけは、作者の誤りを防ぐため `check_paw_high_above_base` でも見る)
    pub fn check(&self) -> Result<(), String> {
        for item in number_items(self.mode) {
            item.range.check(item.field, item.value(self))?;
        }
        self.check_constraints()
    }

    /// 量規定の矩形の流量の、設定の吸気流量(L/min)= 1 回換気量 × 60 ÷ 吸気時間(ポーズを含まない。1 L/min に四捨五入)。
    /// VCV と SIMV(量規定)の強制換気で、流量の形が矩形のときだけ。基礎の課題の気道抵抗の問いも、この値を使う
    pub fn square_flow_lpm(&self) -> Option<i64> {
        let flow_ms = i64::from(self.ti_ms);
        (self.mode.volume_mandatory() && self.flow_shape == FlowShape::Square && flow_ms > 0)
            .then(|| div_round(i64::from(self.vt_ml) * 60, flow_ms))
    }

    /// 症例の最初の設定と、症例に書いた気道内圧の上限(書かなければ準備の時間の 40 cmH2O)の関係を見る。
    /// 上限が PEEP の代わりに保つ圧(APRV は低圧、NPPV は EPAP)+ 5 cmH2O 以下なら、症例の作者の誤りとして返す。
    /// 学習者の操作(設定・上下限の変更)では見ない
    pub fn check_paw_high_above_base(&self, limits: &AlarmLimits) -> Result<(), String> {
        if limits.paw_high_or_provisional_ccm() <= self.base_ccm() + PAW_HIGH_ABOVE_PEEP_CCM {
            return Err("気道内圧の上限のアラームが、PEEP + 5 cmH2O 以下になります".to_string());
        }
        Ok(())
    }

    /// 設定どうしの制約(まとめて確定する設定の全体を見て決める)。使っているモードに当たるものだけを見る
    fn check_constraints(&self) -> Result<(), String> {
        let rate = u64::from(self.rate_bpm);
        // PSV には強制換気が無く、APRV は別の項目(高圧・低圧の時間)なので、吸気時間と回数の制約は見ない
        if self.mode.timed_mandatory() {
            let insp_ms = u64::from(self.insp_ms());
            // 周期 = 60000 ÷ 回数。割り算を避けて、両辺に回数を掛けて比べる
            if insp_ms * rate * 100 > MAX_INSP_PCT * MINUTE_MS {
                return Err(
                    "吸気時間 + 吸気ポーズ が、周期(60 ÷ 回数)の 80 % を越えます".to_string(),
                );
            }
            if (insp_ms + MIN_EXP_MS) * rate > MINUTE_MS {
                return Err("呼気の時間が 0.2 秒より短くなります".to_string());
            }
        }
        if self.mode.pressure_mandatory() && self.peep_ccm + self.pinsp_ccm > MAX_TOTAL_PRESSURE_CCM
        {
            return Err("PEEP + 吸気圧 が 80 cmH2O を越えます".to_string());
        }
        if self.mode.has_support() && self.peep_ccm + self.ps_ccm > MAX_TOTAL_PRESSURE_CCM {
            return Err("PEEP + PS が 80 cmH2O を越えます".to_string());
        }
        // 無呼吸時間 ≤ 周期(= 60000 ÷ 回数)だと、強制換気の合間に毎周期バックアップに入る
        if self.mode.is_simv() && u64::from(self.apnea_ms) * rate <= MINUTE_MS {
            return Err("SIMV で、無呼吸時間が周期(60 ÷ 回数)以下になります".to_string());
        }
        if self.mode == Mode::Aprv && self.aprv_high_ccm < self.aprv_low_ccm + APRV_MIN_SPAN_CCM {
            return Err("APRV で、高圧が低圧 + 5 cmH2O より低くなります".to_string());
        }
        if self.mode == Mode::Nppv && self.nppv_type != NppvType::Cpap {
            if self.ipap_ccm < self.epap_ccm + NPPV_MIN_SPAN_CCM {
                return Err("NPPV で、IPAP が EPAP + 2 cmH2O より低くなります".to_string());
            }
            // S/T の機械の呼吸にも、呼気の時間を取る(APRV と同じく、吸気時間と回数の 80 % の制約は見ない【独自】)
            if self.nppv_type == NppvType::St
                && (u64::from(self.nppv_ti_ms) + MIN_EXP_MS) * u64::from(self.nppv_rate_bpm)
                    > MINUTE_MS
            {
                return Err("NPPV の S/T で、呼気の時間が 0.2 秒より短くなります".to_string());
            }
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
        h.write_u64(i64::from(self.ps_ccm) as u64);
        h.write_u64(self.trigger_type.code());
        h.write_u64(self.flow_trigger_mlpm.into());
        h.write_u64(i64::from(self.pressure_trigger_ccm) as u64);
        h.write_u64(self.psv_cycle_pct.into());
        h.write_u64(self.apnea_ms.into());
        h.write_u64(i64::from(self.aprv_high_ccm) as u64);
        h.write_u64(i64::from(self.aprv_low_ccm) as u64);
        h.write_u64(self.aprv_high_ms.into());
        h.write_u64(self.aprv_low_ms.into());
        h.write_u64(self.nppv_type.code());
        h.write_u64(self.mask_type.code());
        h.write_u64(i64::from(self.ipap_ccm) as u64);
        h.write_u64(i64::from(self.epap_ccm) as u64);
        h.write_u64(self.nppv_rate_bpm.into());
        h.write_u64(self.nppv_ti_ms.into());
        h.write_u64(self.nppv_max_ti_ms.into());
        h.write_u64(self.nppv_rise_ms.into());
        // ATC は入れたときだけ(足す前の状態のハッシュを変えないため)
        if self.atc_pct != 0 {
            h.write_u64(self.atc_pct.into());
        }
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
        assert!(s.check().is_ok());
        assert!(base(Mode::Pcv).check().is_ok());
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
                base(Mode::Vcv).with(&change).check().is_err(),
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
        assert!(base(Mode::Vcv).with(&edge).check().is_ok());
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
        assert!(base(Mode::Vcv).with(&ok).check().is_ok());
        let over = SettingsChange {
            pause_ms: Some(600),
            ..ok.clone()
        };
        assert!(base(Mode::Vcv).with(&over).check().is_err());
        // PCV はポーズを使わないので、同じ値でも通る
        assert!(base(Mode::Pcv).with(&over).check().is_ok());
        let over_pcv = SettingsChange {
            ti_ms: Some(2500),
            ..over
        };
        assert!(base(Mode::Pcv).with(&over_pcv).check().is_err());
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
                if s.check().is_ok() {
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
        assert!(s.check_constraints().is_err());
    }

    /// PEEP + 吸気圧 が 80 cmH2O を越える(PCV のときだけ見る)
    #[test]
    fn total_pressure_above_80() {
        let change = SettingsChange {
            peep_ccm: Some(3000),
            pinsp_ccm: Some(5100),
            ..Default::default()
        };
        assert!(base(Mode::Pcv).with(&change).check().is_err());
        assert!(base(Mode::Vcv).with(&change).check().is_ok());
        let at_limit = SettingsChange {
            pinsp_ccm: Some(5000),
            ..change
        };
        assert!(base(Mode::Pcv).with(&at_limit).check().is_ok());
    }

    /// 気道内圧の上限のアラームとの関係は、設定の検査では見ない(PEEP 40 も通る)。
    /// 症例の最初の設定の検査(`check_paw_high_above_base`)だけが、上限 ≤ PEEP + 5 を返す
    #[test]
    fn pressure_limit_too_close_to_peep() {
        let high_peep = base(Mode::Vcv).with(&SettingsChange {
            peep_ccm: Some(4000),
            ..Default::default()
        });
        assert!(high_peep.check().is_ok());
        // 上限が決まる前(40)に PEEP 35 は、症例の検査で当たる。34 は通る
        let at = |peep_ccm: i32| {
            base(Mode::Vcv).with(&SettingsChange {
                peep_ccm: Some(peep_ccm),
                ..Default::default()
            })
        };
        assert!(at(3500).check_paw_high_above_base(&limits()).is_err());
        assert!(at(3400).check_paw_high_above_base(&limits()).is_ok());
        // APRV は低圧と比べる(上限 10 は、低圧 0 なら通り、PEEP 5 なら当たる)
        let written = AlarmLimits {
            paw_high_ccm: Some(1000),
            ..AlarmLimits::default()
        };
        let aprv = base(Mode::Aprv);
        assert_eq!(aprv.aprv_low_ccm, 0);
        assert!(aprv.check_paw_high_above_base(&written).is_ok());
        assert!(at(500).check_paw_high_above_base(&written).is_err());
        let with_paw_high = |paw_high_ccm: i32| AlarmLimits {
            paw_high_ccm: Some(paw_high_ccm),
            ..AlarmLimits::default()
        };
        assert!(with_paw_high(900).check().is_err());
        assert!(with_paw_high(4050).check().is_err());
        let with_vt_low = |vt_low_ml: u32| AlarmLimits {
            vt_low_ml: Some(vt_low_ml),
            ..AlarmLimits::default()
        };
        assert!(with_vt_low(250).check().is_ok());
        assert!(with_vt_low(255).check().is_err());
        assert!(with_vt_low(2010).check().is_err());
    }

    /// 下限は上限より低くなければならない(同じも断る)。下限 0(鳴らない)は比べない。片方だけ決まっていれば見ない
    #[test]
    fn low_limit_must_be_below_high_limit() {
        let mv = |low: u32, high: u32| AlarmLimits {
            mv_low_mlpm: Some(low),
            mv_high_mlpm: Some(high),
            ..AlarmLimits::default()
        };
        assert!(mv(7900, 8000).check().is_ok());
        assert!(mv(8000, 8000).check().is_err());
        assert_eq!(
            mv(9000, 8000).check(),
            Err("分時換気量の下限が、上限と同じか上になります".to_string())
        );
        assert!(mv(0, 8000).check().is_ok());
        let paw = AlarmLimits {
            paw_low_ccm: Some(3000),
            paw_high_ccm: Some(2500),
            ..AlarmLimits::default()
        };
        assert!(paw.check().is_err());
        let vt = AlarmLimits {
            vt_low_ml: Some(700),
            vt_high_ml: Some(600),
            ..AlarmLimits::default()
        };
        assert!(vt.check().is_err());
        let etco2 = AlarmLimits {
            etco2_low_dmmhg: Some(500),
            etco2_high_dmmhg: Some(450),
            ..AlarmLimits::default()
        };
        assert!(etco2.check().is_err());
        let only_low = AlarmLimits {
            mv_low_mlpm: Some(9000),
            ..AlarmLimits::default()
        };
        assert!(only_low.check().is_ok());
    }

    /// 仕様書の既定(PS 8・流量トリガー 2.0 L/min・圧トリガー 2.0・終了基準 25 %・無呼吸時間 20 秒)
    #[test]
    fn nominal_support_and_trigger_values() {
        let s = base(Mode::Psv);
        assert_eq!((s.ps_ccm, s.psv_cycle_pct, s.apnea_ms), (800, 25, 20_000));
        assert_eq!(s.trigger_type, TriggerType::Flow);
        assert_eq!((s.flow_trigger_mlpm, s.pressure_trigger_ccm), (2000, 200));
        for mode in [Mode::Psv, Mode::SimvVc, Mode::SimvPc] {
            assert!(base(mode).check().is_ok());
        }
    }

    /// 足した項目の範囲と刻み
    #[test]
    fn range_and_step_of_support_and_trigger_items() {
        let bad = [
            SettingsChange {
                ps_ccm: Some(-100),
                ..Default::default()
            },
            SettingsChange {
                ps_ccm: Some(4100),
                ..Default::default()
            },
            SettingsChange {
                ps_ccm: Some(850),
                ..Default::default()
            },
            SettingsChange {
                flow_trigger_mlpm: Some(500),
                ..Default::default()
            },
            SettingsChange {
                flow_trigger_mlpm: Some(2200),
                ..Default::default()
            },
            SettingsChange {
                flow_trigger_mlpm: Some(15_500),
                ..Default::default()
            },
            SettingsChange {
                pressure_trigger_ccm: Some(0),
                ..Default::default()
            },
            SettingsChange {
                pressure_trigger_ccm: Some(1050),
                ..Default::default()
            },
            SettingsChange {
                psv_cycle_pct: Some(5),
                ..Default::default()
            },
            SettingsChange {
                psv_cycle_pct: Some(72),
                ..Default::default()
            },
            SettingsChange {
                apnea_ms: Some(5000),
                ..Default::default()
            },
            SettingsChange {
                apnea_ms: Some(22_000),
                ..Default::default()
            },
        ];
        for change in bad {
            assert!(
                base(Mode::Psv).with(&change).check().is_err(),
                "{change:?} が通ってしまった"
            );
        }
        let edge = SettingsChange {
            ps_ccm: Some(0),
            trigger_type: Some(TriggerType::Pressure),
            flow_trigger_mlpm: Some(15_000),
            pressure_trigger_ccm: Some(1000),
            psv_cycle_pct: Some(70),
            apnea_ms: Some(60_000),
            ..Default::default()
        };
        assert!(base(Mode::Psv).with(&edge).check().is_ok());
    }

    /// 回数の範囲は、SIMV だけ 2 から。ほかのモードは 4 から
    #[test]
    fn simv_rate_range() {
        let slow = SettingsChange {
            rate_bpm: Some(2),
            apnea_ms: Some(35_000),
            ..Default::default()
        };
        assert!(base(Mode::SimvVc).with(&slow).check().is_ok());
        assert!(base(Mode::SimvPc).with(&slow).check().is_ok());
        assert!(base(Mode::Vcv).with(&slow).check().is_err());
        assert!(base(Mode::Psv).with(&slow).check().is_err());
        let too_slow = SettingsChange {
            rate_bpm: Some(1),
            apnea_ms: Some(60_000),
            ..Default::default()
        };
        assert!(base(Mode::SimvVc).with(&too_slow).check().is_err());
    }

    /// SIMV で、無呼吸時間が周期以下ならエラー(回数 4 = 周期 15 秒。15 秒はエラー、20 秒は通る)
    #[test]
    fn simv_apnea_time_must_exceed_period() {
        let at_period = SettingsChange {
            rate_bpm: Some(4),
            apnea_ms: Some(15_000),
            ..Default::default()
        };
        assert!(base(Mode::SimvVc).with(&at_period).check().is_err());
        assert!(base(Mode::SimvPc).with(&at_period).check().is_err());
        // SIMV でなければ、同じ値でも通る
        assert!(base(Mode::Vcv).with(&at_period).check().is_ok());
        assert!(base(Mode::Psv).with(&at_period).check().is_ok());
        let above = SettingsChange {
            apnea_ms: Some(20_000),
            ..at_period
        };
        assert!(base(Mode::SimvVc).with(&above).check().is_ok());
    }

    /// PSV は強制換気が無いので、吸気時間と回数の制約を見ない。PEEP + PS は 80 まで
    #[test]
    fn psv_constraints() {
        let long = SettingsChange {
            rate_bpm: Some(20),
            ti_ms: Some(2500),
            ..Default::default()
        };
        assert!(base(Mode::Psv).with(&long).check().is_ok());
        assert!(base(Mode::SimvPc).with(&long).check().is_err());
        let over = SettingsChange {
            peep_ccm: Some(4000),
            ps_ccm: Some(4000),
            pinsp_ccm: Some(500),
            ..Default::default()
        };
        assert!(base(Mode::Psv).with(&over).check().is_ok());
        let over = SettingsChange {
            peep_ccm: Some(4000),
            ps_ccm: Some(4000),
            pinsp_ccm: Some(4100),
            ..Default::default()
        };
        // PSV は吸気圧を使わないので通る。圧規定の SIMV は PEEP + 吸気圧で当たる
        assert!(base(Mode::Psv).with(&over).check().is_ok());
        assert!(base(Mode::SimvPc).with(&over).check().is_err());
    }
}
