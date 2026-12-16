//! アラームの一覧(docs/models/ventilator.md「アラーム」)。
//!
//! | 項目               | 優先度 | 鳴り始め                                           | 止む                                   |
//! | ------------------ | ------ | -------------------------------------------------- | -------------------------------------- |
//! | 気道内圧の上限     | 高     | 吸気を上限で打ち切った                             | 打ち切らずに終わった吸気               |
//! | 気道内圧の下限     | 高     | 2 呼吸続けて、ピーク圧が下限に届かない             | 届いた呼吸                             |
//! | 分時換気量(高・低) | 高     | 呼吸の終わりの分時換気量が、上限を越えた・下限未満 | 範囲に戻った呼吸の終わり               |
//! | 1 回換気量(高・低) | 中     | 3 呼吸続けて、呼気の量が上限を越えた・下限未満     | 範囲に戻った呼吸                       |
//! | 呼吸回数(高)       | 中     | 呼吸の終わりの呼吸回数が、上限を越えた             | 範囲に戻った呼吸の終わり               |
//! | 無呼吸             | 高     | バックアップ換気に入った                           | バックアップ換気から戻った             |
//! | EtCO2(高・低)      | 中     | EtCO2(0.1 mmHg)が上限を越えた・下限未満          | 範囲に戻った(10 刻みごと)              |
//! | SpO2(低)           | 高     | SpO2(0.1 %)が下限未満(患者のモニターのアラーム)  | 下限以上に戻った(10 刻みごと)           |
//! | 心拍数(高・低)     | 中     | 心拍数(/分)が上限を越えた・下限未満(モニター)    | 範囲に戻った(10 刻みごと)              |
//! | 動脈圧(高・低)     | 中     | 収縮期の動脈圧(mmHg)が上限を越えた・下限未満      | 範囲に戻った(10 刻みごと)              |
//!
//! 上下限を変えたときは、鳴っているアラームを、最後に見た値と新しい上下限で見直す(範囲に入っていれば止む)。
//! 分時換気量と呼吸回数は、変えた刻みに鳴り始めることもある(続けての数を数えないため)。
//!
//! 判定は、整数の測定値(1 呼吸の測定値・分時換気量と呼吸回数)と整数の上下限だけで決める。
//! 消音(120 秒)は、鳴っているかどうかを変えない(画面の音だけを止める。回数と時間は数え続ける)。

use serde::Serialize;

use super::measure::{BreathMeasure, Trend};
use super::settings::AlarmLimits;
use crate::hash::Fnv;

/// アラームの種類の数
pub const ALARM_KINDS: usize = 19;
/// 2026-12-16 より前からある種類の数(状態のハッシュは、後から足した種類を、鳴っているときだけ入れる)
pub const LEGACY_ALARM_KINDS: usize = 15;
/// 気道内圧の下限のアラームが鳴るまでの、続けての呼吸の数
const PAW_LOW_BREATHS: u32 = 2;
/// 1 回換気量のアラームが鳴るまでの、続けての呼吸の数
const VT_BREATHS: u32 = 3;
/// 消音の長さ(ms)
pub const SILENCE_MS: u64 = 120_000;

/// アラームの種類。並びは、優先度の高い順(同じ優先度の中は、仕様書の表の順)
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum AlarmKind {
    /// 気道内圧の上限(吸気を打ち切った)
    PawHigh,
    /// 気道内圧の下限(2 呼吸続けて、ピーク圧が届かない)
    PawLow,
    /// 分時換気量の上限
    MvHigh,
    /// 分時換気量の下限
    MvLow,
    /// 無呼吸(バックアップ換気に入っている間)
    Apnea,
    /// SpO2 の下限(患者のモニター。テスト肺は鳴らない)
    Spo2Low,
    /// 1 回換気量の上限(3 呼吸続けて)
    VtHigh,
    /// 1 回換気量の下限(呼気の量が 3 呼吸続けて下回った)
    VtLow,
    /// 呼吸回数の上限
    RateHigh,
    /// EtCO2 の上限(テスト肺は鳴らない)
    Etco2High,
    /// EtCO2 の下限(テスト肺は鳴らない。呼吸を検出しないときの EtCO2 は 0 なので、回路外れ・無呼吸でも鳴る)
    Etco2Low,
    /// 心拍数の上限(患者のモニター。テスト肺は鳴らない)
    HrHigh,
    /// 心拍数の下限
    HrLow,
    /// 動脈圧(収縮期)の上限(患者のモニター)
    AbpHigh,
    /// 動脈圧(収縮期)の下限
    AbpLow,
    /// PRVC の調整圧の上限(調整圧が上限に張り付き、1 回換気量が目標の 9 割に届かない)
    RegulationLimited,
    /// 酸素の供給圧の低下(配管の外れ。2026-12-16)
    O2SupplyLow,
    /// 電源断(内部のバッテリーで動いている)
    PowerBattery,
    /// バッテリーの残りが少ない(2 分を切った)
    BatteryLow,
}

/// 患者のモニターの値(アラームの判定に使う。無い値は鳴らさない)
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct MonitorValues {
    /// EtCO2(0.1 mmHg)
    pub etco2_dmmhg: Option<i32>,
    /// SpO2(0.1 %)
    pub spo2_permil: Option<i32>,
    /// 心拍数(/分)
    pub hr_bpm: Option<i32>,
    /// 動脈圧の収縮期(mmHg)
    pub sbp_mmhg: Option<i32>,
}

/// 優先度。画面は、色と形と文で分ける
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum Priority {
    High,
    Medium,
    Low,
}

impl AlarmKind {
    /// 全部の種類(優先度の高い順)
    pub const ALL: [AlarmKind; ALARM_KINDS] = [
        AlarmKind::PawHigh,
        AlarmKind::PawLow,
        AlarmKind::MvHigh,
        AlarmKind::MvLow,
        AlarmKind::Apnea,
        AlarmKind::Spo2Low,
        AlarmKind::VtHigh,
        AlarmKind::VtLow,
        AlarmKind::RateHigh,
        AlarmKind::Etco2High,
        AlarmKind::Etco2Low,
        AlarmKind::HrHigh,
        AlarmKind::HrLow,
        AlarmKind::AbpHigh,
        AlarmKind::AbpLow,
        AlarmKind::RegulationLimited,
        AlarmKind::O2SupplyLow,
        AlarmKind::PowerBattery,
        AlarmKind::BatteryLow,
    ];

    /// `ALL` の中の番号
    pub fn index(self) -> usize {
        match self {
            AlarmKind::PawHigh => 0,
            AlarmKind::PawLow => 1,
            AlarmKind::MvHigh => 2,
            AlarmKind::MvLow => 3,
            AlarmKind::Apnea => 4,
            AlarmKind::Spo2Low => 5,
            AlarmKind::VtHigh => 6,
            AlarmKind::VtLow => 7,
            AlarmKind::RateHigh => 8,
            AlarmKind::Etco2High => 9,
            AlarmKind::Etco2Low => 10,
            AlarmKind::HrHigh => 11,
            AlarmKind::HrLow => 12,
            AlarmKind::AbpHigh => 13,
            AlarmKind::AbpLow => 14,
            AlarmKind::RegulationLimited => 15,
            AlarmKind::O2SupplyLow => 16,
            AlarmKind::PowerBattery => 17,
            AlarmKind::BatteryLow => 18,
        }
    }

    pub fn priority(self) -> Priority {
        match self {
            AlarmKind::PawHigh
            | AlarmKind::PawLow
            | AlarmKind::MvHigh
            | AlarmKind::MvLow
            | AlarmKind::Apnea
            | AlarmKind::Spo2Low
            | AlarmKind::O2SupplyLow
            | AlarmKind::BatteryLow => Priority::High,
            AlarmKind::VtHigh
            | AlarmKind::VtLow
            | AlarmKind::RateHigh
            | AlarmKind::Etco2High
            | AlarmKind::Etco2Low
            | AlarmKind::HrHigh
            | AlarmKind::HrLow
            | AlarmKind::AbpHigh
            | AlarmKind::AbpLow
            | AlarmKind::RegulationLimited
            | AlarmKind::PowerBattery => Priority::Medium,
        }
    }
}

/// 鳴り始めた(`Some(true)`)・止んだ(`Some(false)`)の、種類ごとの知らせ
pub type AlarmChanges = [Option<bool>; ALARM_KINDS];

/// 鳴っているアラームと、続けての数
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct Alarms {
    active: [bool; ALARM_KINDS],
    /// 続けて外れた呼吸の数(気道内圧の下限・1 回換気量)
    run: [u32; ALARM_KINDS],
    /// 最後に終わった吸気を、上限で打ち切ったか
    last_cut: bool,
    /// 最後に終わった呼吸のピーク圧(0.01 cmH2O)と呼気の量(mL)
    last_breath: Option<(i32, i32)>,
    /// 最後の呼吸の終わりの、分時換気量(mL/min)と呼吸回数(/分)
    last_trend: Option<(u32, u32)>,
    /// 最後に見た EtCO2(0.1 mmHg)と SpO2(0.1 %)
    last_etco2_dmmhg: Option<i32>,
    last_spo2_permil: Option<i32>,
    /// 最後に見た心拍数(/分)と収縮期の動脈圧(mmHg)
    last_hr_bpm: Option<i32>,
    last_sbp_mmhg: Option<i32>,
}

impl Alarms {
    pub fn is_active(&self, kind: AlarmKind) -> bool {
        self.active[kind.index()]
    }

    /// 鳴っているアラーム(優先度の高い順)
    pub fn active(&self) -> Vec<AlarmKind> {
        AlarmKind::ALL
            .into_iter()
            .filter(|kind| self.is_active(*kind))
            .collect()
    }

    fn set(&mut self, kind: AlarmKind, active: bool, changes: &mut AlarmChanges) {
        let index = kind.index();
        if self.active[index] != active {
            self.active[index] = active;
            changes[index] = Some(active);
        }
    }

    /// 続けての数で鳴るアラーム。`outside` は、この呼吸が範囲を外れたか
    fn run(&mut self, kind: AlarmKind, outside: bool, breaths: u32, changes: &mut AlarmChanges) {
        let index = kind.index();
        if outside {
            self.run[index] = (self.run[index] + 1).min(breaths);
            if self.run[index] >= breaths {
                self.set(kind, true, changes);
            }
        } else {
            self.run[index] = 0;
            self.set(kind, false, changes);
        }
    }

    /// 吸気が終わった。`cut` は、気道内圧の上限で打ち切ったか
    pub fn insp_ended(&mut self, cut: bool, changes: &mut AlarmChanges) {
        self.last_cut = cut;
        self.set(AlarmKind::PawHigh, cut, changes);
    }

    /// 電源とガスの供給のアラーム(酸素の供給圧・電源断・バッテリーの残り)を、いまの供給の状態に合わせる
    pub fn supply(
        &mut self,
        o2_low: bool,
        on_battery: bool,
        battery_low: bool,
        changes: &mut AlarmChanges,
    ) {
        self.set(AlarmKind::O2SupplyLow, o2_low, changes);
        self.set(AlarmKind::PowerBattery, on_battery, changes);
        self.set(AlarmKind::BatteryLow, battery_low, changes);
    }

    /// PRVC の調整圧の上限: 鳴る(`true`)・止む(`false`)
    pub fn regulation(&mut self, limited: bool, changes: &mut AlarmChanges) {
        self.set(AlarmKind::RegulationLimited, limited, changes);
    }

    /// 無呼吸: バックアップ換気に入った(`true`)・戻った(`false`)
    pub fn backup(&mut self, entered: bool, changes: &mut AlarmChanges) {
        self.set(AlarmKind::Apnea, entered, changes);
    }

    /// 呼吸が終わった。`trend` は、この呼吸を入れた分時換気量と呼吸回数
    pub fn breath_ended(
        &mut self,
        measure: &BreathMeasure,
        trend: Option<Trend>,
        limits: &AlarmLimits,
        changes: &mut AlarmChanges,
    ) {
        self.last_breath = Some((measure.peak_ccm, measure.vte_ml));
        self.last_trend = trend.map(|trend| (trend.minute_volume_mlpm, trend.rate_total_bpm));
        let outside = Outside::of(self, limits);
        self.run(AlarmKind::PawLow, outside.paw_low, PAW_LOW_BREATHS, changes);
        self.run(AlarmKind::VtHigh, outside.vt_high, VT_BREATHS, changes);
        self.run(AlarmKind::VtLow, outside.vt_low, VT_BREATHS, changes);
        self.set(AlarmKind::MvHigh, outside.mv_high, changes);
        self.set(AlarmKind::MvLow, outside.mv_low, changes);
        self.set(AlarmKind::RateHigh, outside.rate_high, changes);
    }

    /// 患者のモニターの値(EtCO2・SpO2・心拍数・動脈圧)を見る。値が無ければ(テスト肺・まだ呼吸が無い)鳴らさない
    pub fn monitor(
        &mut self,
        values: MonitorValues,
        limits: &AlarmLimits,
        changes: &mut AlarmChanges,
    ) {
        self.last_etco2_dmmhg = values.etco2_dmmhg;
        self.last_spo2_permil = values.spo2_permil;
        self.last_hr_bpm = values.hr_bpm;
        self.last_sbp_mmhg = values.sbp_mmhg;
        self.evaluate_monitor(limits, changes);
    }

    fn evaluate_monitor(&mut self, limits: &AlarmLimits, changes: &mut AlarmChanges) {
        let outside = Outside::of(self, limits);
        self.set(AlarmKind::Etco2High, outside.etco2_high, changes);
        self.set(AlarmKind::Etco2Low, outside.etco2_low, changes);
        self.set(AlarmKind::Spo2Low, outside.spo2_low, changes);
        self.set(AlarmKind::HrHigh, outside.hr_high, changes);
        self.set(AlarmKind::HrLow, outside.hr_low, changes);
        self.set(AlarmKind::AbpHigh, outside.abp_high, changes);
        self.set(AlarmKind::AbpLow, outside.abp_low, changes);
    }

    /// 上下限を変えた。最後に見た値を、新しい上下限で見直す。
    /// 続けての数で鳴るアラームは、範囲に入っていれば止める(鳴り始めるのは、次の呼吸から数え直して)。
    /// 分時換気量と呼吸回数は、その場で鳴り始めることも、止むこともある
    pub fn limits_changed(&mut self, limits: &AlarmLimits, changes: &mut AlarmChanges) {
        let outside = Outside::of(self, limits);
        if self.last_cut && self.last_breath_peak_below(limits.paw_high_or_provisional_ccm()) {
            // 打ち切ったときの圧より上限を上げた: 次の吸気を待たずに止める
            self.last_cut = false;
            self.set(AlarmKind::PawHigh, false, changes);
        }
        for (kind, still_outside) in [
            (AlarmKind::PawLow, outside.paw_low),
            (AlarmKind::VtHigh, outside.vt_high),
            (AlarmKind::VtLow, outside.vt_low),
        ] {
            if !still_outside {
                self.run[kind.index()] = 0;
                self.set(kind, false, changes);
            }
        }
        if self.last_trend.is_some() {
            self.set(AlarmKind::MvHigh, outside.mv_high, changes);
            self.set(AlarmKind::MvLow, outside.mv_low, changes);
            self.set(AlarmKind::RateHigh, outside.rate_high, changes);
        }
        self.evaluate_monitor(limits, changes);
    }

    /// 最後に終わった呼吸のピーク圧が、`limit_ccm` より低いか。まだ呼吸が終わっていなければ(打ち切った吸気の途中)、
    /// 上限を上げたことだけでは止めない
    fn last_breath_peak_below(&self, limit_ccm: i32) -> bool {
        self.last_breath
            .is_some_and(|(peak_ccm, _)| peak_ccm < limit_ccm)
    }

    pub fn hash_into(&self, h: &mut Fnv) {
        for index in 0..ALARM_KINDS {
            if index >= LEGACY_ALARM_KINDS && !self.active[index] && self.run[index] == 0 {
                continue;
            }
            h.write_bool(self.active[index]);
            h.write_u64(self.run[index].into());
        }
        h.write_bool(self.last_cut);
        h.write_bool(self.last_breath.is_some());
        if let Some((peak_ccm, vte_ml)) = self.last_breath {
            h.write_u64(i64::from(peak_ccm) as u64);
            h.write_u64(i64::from(vte_ml) as u64);
        }
        h.write_bool(self.last_trend.is_some());
        if let Some((mv_mlpm, rate_bpm)) = self.last_trend {
            h.write_u64(mv_mlpm.into());
            h.write_u64(rate_bpm.into());
        }
        h.write_opt(self.last_etco2_dmmhg.map(|v| i64::from(v) as u64));
        h.write_opt(self.last_spo2_permil.map(|v| i64::from(v) as u64));
        h.write_opt(self.last_hr_bpm.map(|v| i64::from(v) as u64));
        h.write_opt(self.last_sbp_mmhg.map(|v| i64::from(v) as u64));
    }
}

/// 最後に見た値が、上下限を外れているか。決まっていない上下限(準備の時間の間)と、0 の下限は、外れない
struct Outside {
    paw_low: bool,
    vt_high: bool,
    vt_low: bool,
    mv_high: bool,
    mv_low: bool,
    rate_high: bool,
    etco2_high: bool,
    etco2_low: bool,
    spo2_low: bool,
    hr_high: bool,
    hr_low: bool,
    abp_high: bool,
    abp_low: bool,
}

impl Outside {
    fn of(alarms: &Alarms, limits: &AlarmLimits) -> Self {
        // 下限の 0 は「鳴らさない」(回路が外れると、呼気の量は負にもなる)
        let below =
            |value: i64, limit: Option<i64>| limit.is_some_and(|limit| limit > 0 && value < limit);
        let above = |value: i64, limit: Option<i64>| limit.is_some_and(|limit| value > limit);
        let (peak_ccm, vte_ml) = match alarms.last_breath {
            Some((peak_ccm, vte_ml)) => (Some(i64::from(peak_ccm)), Some(i64::from(vte_ml))),
            None => (None, None),
        };
        let (mv_mlpm, rate_bpm) = match alarms.last_trend {
            Some((mv_mlpm, rate_bpm)) => (Some(i64::from(mv_mlpm)), Some(i64::from(rate_bpm))),
            None => (None, None),
        };
        Outside {
            paw_low: peak_ccm.is_some_and(|peak| below(peak, limits.paw_low_ccm.map(i64::from))),
            vt_high: vte_ml.is_some_and(|vte| above(vte, limits.vt_high_ml.map(i64::from))),
            vt_low: vte_ml.is_some_and(|vte| below(vte, limits.vt_low_ml.map(i64::from))),
            mv_high: mv_mlpm.is_some_and(|mv| above(mv, limits.mv_high_mlpm.map(i64::from))),
            mv_low: mv_mlpm.is_some_and(|mv| below(mv, limits.mv_low_mlpm.map(i64::from))),
            rate_high: rate_bpm
                .is_some_and(|rate| above(rate, limits.rate_high_bpm.map(i64::from))),
            etco2_high: alarms
                .last_etco2_dmmhg
                .is_some_and(|value| above(value.into(), limits.etco2_high_dmmhg.map(i64::from))),
            etco2_low: alarms
                .last_etco2_dmmhg
                .is_some_and(|value| below(value.into(), limits.etco2_low_dmmhg.map(i64::from))),
            spo2_low: alarms
                .last_spo2_permil
                .is_some_and(|value| below(value.into(), limits.spo2_low_permil.map(i64::from))),
            hr_high: alarms
                .last_hr_bpm
                .is_some_and(|value| above(value.into(), limits.hr_high_bpm.map(i64::from))),
            hr_low: alarms
                .last_hr_bpm
                .is_some_and(|value| below(value.into(), limits.hr_low_bpm.map(i64::from))),
            abp_high: alarms
                .last_sbp_mmhg
                .is_some_and(|value| above(value.into(), limits.abp_high_mmhg.map(i64::from))),
            abp_low: alarms
                .last_sbp_mmhg
                .is_some_and(|value| below(value.into(), limits.abp_low_mmhg.map(i64::from))),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn measure(peak_ccm: i32, vte_ml: i32) -> BreathMeasure {
        BreathMeasure {
            peak_ccm,
            mean_ccm: 900,
            peep_ccm: 500,
            vti_ml: vte_ml,
            vte_ml,
            insp_ms: 1000,
            exp_ms: 4000,
            ie_ratio_x100: 400,
            cdyn_ulpc: None,
            pplat_ccm: None,
            leak_ml: 0,
            leak_pct: None,
            exp_tau_ms: None,
            exp_end_flow_pct: None,
            total_leak_mlpm: None,
            patient_leak_mlpm: None,
        }
    }

    fn trend(minute_volume_mlpm: u32, rate_total_bpm: u32) -> Option<Trend> {
        Some(Trend {
            minute_volume_mlpm,
            rate_total_bpm,
            rate_spont_bpm: 0,
            rsbi: None,
        })
    }

    fn limits() -> AlarmLimits {
        AlarmLimits {
            paw_low_ccm: Some(800),
            mv_high_mlpm: Some(8000),
            mv_low_mlpm: Some(4000),
            vt_high_ml: Some(700),
            vt_low_ml: Some(280),
            rate_high_bpm: Some(35),
            ..AlarmLimits::default()
        }
    }

    /// 1 呼吸を足して、鳴り始めた・止んだ種類を返す
    fn breath(
        alarms: &mut Alarms,
        peak_ccm: i32,
        vte_ml: i32,
        mv_mlpm: u32,
        rate_bpm: u32,
        limits: &AlarmLimits,
    ) -> Vec<(AlarmKind, bool)> {
        let mut changes = AlarmChanges::default();
        alarms.breath_ended(
            &measure(peak_ccm, vte_ml),
            trend(mv_mlpm, rate_bpm),
            limits,
            &mut changes,
        );
        listed(&changes)
    }

    fn listed(changes: &AlarmChanges) -> Vec<(AlarmKind, bool)> {
        AlarmKind::ALL
            .into_iter()
            .filter_map(|kind| changes[kind.index()].map(|on| (kind, on)))
            .collect()
    }

    /// 並びと番号・優先度
    #[test]
    fn kinds_are_ordered_by_priority() {
        for (index, kind) in AlarmKind::ALL.into_iter().enumerate() {
            assert_eq!(kind.index(), index);
        }
        assert_eq!(AlarmKind::PawHigh.priority(), Priority::High);
        assert_eq!(AlarmKind::Apnea.priority(), Priority::High);
        assert_eq!(AlarmKind::Spo2Low.priority(), Priority::High);
        assert_eq!(AlarmKind::VtLow.priority(), Priority::Medium);
        assert_eq!(AlarmKind::RateHigh.priority(), Priority::Medium);
        assert_eq!(AlarmKind::Etco2Low.priority(), Priority::Medium);
        let first_medium = AlarmKind::ALL
            .into_iter()
            .position(|kind| kind.priority() == Priority::Medium);
        assert_eq!(first_medium, Some(6));
    }

    /// 1 回換気量の下限: 3 呼吸続けて下回ると鳴り、下限以上の呼吸で止む。間に下限以上の呼吸が入れば、数え直す
    #[test]
    fn vt_low_needs_three_breaths_in_a_row() {
        let limits = limits();
        let mut alarms = Alarms::default();
        let low = |alarms: &mut Alarms| breath(alarms, 2000, 279, 5000, 12, &limits);
        let good = |alarms: &mut Alarms| breath(alarms, 2000, 280, 5000, 12, &limits);
        assert_eq!(low(&mut alarms), vec![]);
        assert_eq!(low(&mut alarms), vec![]);
        assert_eq!(good(&mut alarms), vec![]);
        assert_eq!(low(&mut alarms), vec![]);
        assert_eq!(low(&mut alarms), vec![]);
        assert_eq!(low(&mut alarms), vec![(AlarmKind::VtLow, true)]);
        assert!(alarms.is_active(AlarmKind::VtLow));
        assert_eq!(low(&mut alarms), vec![]);
        assert_eq!(good(&mut alarms), vec![(AlarmKind::VtLow, false)]);
        assert!(alarms.active().is_empty());
    }

    /// 1 回換気量の上限: 3 呼吸続けて越えると鳴る(ちょうど上限は越えていない)
    #[test]
    fn vt_high_needs_three_breaths_in_a_row() {
        let limits = limits();
        let mut alarms = Alarms::default();
        for _ in 0..5 {
            assert_eq!(breath(&mut alarms, 2000, 700, 5000, 12, &limits), vec![]);
        }
        assert_eq!(breath(&mut alarms, 2000, 701, 5000, 12, &limits), vec![]);
        assert_eq!(breath(&mut alarms, 2000, 701, 5000, 12, &limits), vec![]);
        assert_eq!(
            breath(&mut alarms, 2000, 701, 5000, 12, &limits),
            vec![(AlarmKind::VtHigh, true)]
        );
        assert_eq!(
            breath(&mut alarms, 2000, 500, 5000, 12, &limits),
            vec![(AlarmKind::VtHigh, false)]
        );
    }

    /// 気道内圧の下限: 2 呼吸続けてピーク圧が届かないと鳴り、届いた呼吸で止む
    #[test]
    fn paw_low_needs_two_breaths_in_a_row() {
        let limits = limits();
        let mut alarms = Alarms::default();
        assert_eq!(breath(&mut alarms, 799, 400, 5000, 12, &limits), vec![]);
        assert_eq!(breath(&mut alarms, 800, 400, 5000, 12, &limits), vec![]);
        assert_eq!(breath(&mut alarms, 799, 400, 5000, 12, &limits), vec![]);
        assert_eq!(
            breath(&mut alarms, 100, 400, 5000, 12, &limits),
            vec![(AlarmKind::PawLow, true)]
        );
        assert_eq!(
            breath(&mut alarms, 800, 400, 5000, 12, &limits),
            vec![(AlarmKind::PawLow, false)]
        );
    }

    /// 分時換気量と呼吸回数: 呼吸の終わりの値が外れたら、その場で鳴る。ちょうど上下限は鳴らない
    #[test]
    fn minute_volume_and_rate_follow_the_trend() {
        let limits = limits();
        let mut alarms = Alarms::default();
        assert_eq!(breath(&mut alarms, 2000, 400, 8000, 35, &limits), vec![]);
        assert_eq!(breath(&mut alarms, 2000, 400, 4000, 35, &limits), vec![]);
        assert_eq!(
            breath(&mut alarms, 2000, 400, 8001, 36, &limits),
            vec![(AlarmKind::MvHigh, true), (AlarmKind::RateHigh, true)]
        );
        assert_eq!(
            breath(&mut alarms, 2000, 400, 3999, 20, &limits),
            vec![
                (AlarmKind::MvHigh, false),
                (AlarmKind::MvLow, true),
                (AlarmKind::RateHigh, false)
            ]
        );
        assert_eq!(alarms.active(), vec![AlarmKind::MvLow]);
        assert_eq!(
            breath(&mut alarms, 2000, 400, 5000, 20, &limits),
            vec![(AlarmKind::MvLow, false)]
        );
    }

    /// 気道内圧の上限: 打ち切った吸気で鳴り、打ち切らなかった吸気で止む。無呼吸は、バックアップ換気の出入りで
    #[test]
    fn paw_high_and_apnea() {
        let mut alarms = Alarms::default();
        let mut changes = AlarmChanges::default();
        alarms.insp_ended(false, &mut changes);
        assert_eq!(listed(&changes), vec![]);
        alarms.insp_ended(true, &mut changes);
        alarms.backup(true, &mut changes);
        assert_eq!(
            listed(&changes),
            vec![(AlarmKind::PawHigh, true), (AlarmKind::Apnea, true)]
        );
        assert_eq!(alarms.active(), vec![AlarmKind::PawHigh, AlarmKind::Apnea]);
        let mut changes = AlarmChanges::default();
        alarms.insp_ended(true, &mut changes);
        assert_eq!(listed(&changes), vec![]);
        alarms.insp_ended(false, &mut changes);
        alarms.backup(false, &mut changes);
        assert_eq!(
            listed(&changes),
            vec![(AlarmKind::PawHigh, false), (AlarmKind::Apnea, false)]
        );
    }

    /// 上下限を変えると、最後に見た値で見直す: 範囲に入れば止む。続けての数で鳴るものは、変えただけでは鳴り始めない
    #[test]
    fn changing_limits_re_evaluates() {
        let mut limits = limits();
        let mut alarms = Alarms::default();
        for _ in 0..3 {
            breath(&mut alarms, 700, 250, 3000, 12, &limits);
        }
        assert_eq!(
            alarms.active(),
            vec![AlarmKind::PawLow, AlarmKind::MvLow, AlarmKind::VtLow]
        );
        limits.vt_low_ml = Some(250);
        limits.mv_low_mlpm = Some(3000);
        limits.paw_low_ccm = Some(600);
        let mut changes = AlarmChanges::default();
        alarms.limits_changed(&limits, &mut changes);
        assert_eq!(
            listed(&changes),
            vec![
                (AlarmKind::PawLow, false),
                (AlarmKind::MvLow, false),
                (AlarmKind::VtLow, false)
            ]
        );
        // 上限を下げた: 分時換気量と回数は、その場で鳴り始める。1 回換気量は、次の呼吸から数える
        limits.mv_high_mlpm = Some(2900);
        limits.rate_high_bpm = Some(11);
        limits.vt_high_ml = Some(200);
        let mut changes = AlarmChanges::default();
        alarms.limits_changed(&limits, &mut changes);
        assert_eq!(
            listed(&changes),
            vec![(AlarmKind::MvHigh, true), (AlarmKind::RateHigh, true)]
        );
        for expected in [vec![], vec![], vec![(AlarmKind::VtHigh, true)]] {
            assert_eq!(breath(&mut alarms, 700, 250, 3000, 12, &limits), expected);
        }
    }

    /// 打ち切りのアラームは、上限を打ち切ったときの圧より上げると止む
    #[test]
    fn raising_the_pressure_limit_stops_the_alarm() {
        let mut limits = limits();
        limits.paw_high_ccm = Some(3000);
        let mut alarms = Alarms::default();
        let mut changes = AlarmChanges::default();
        alarms.insp_ended(true, &mut changes);
        alarms.breath_ended(&measure(3004, 300), trend(5000, 12), &limits, &mut changes);
        assert!(alarms.is_active(AlarmKind::PawHigh));
        // 上限を上げても、ピーク圧に届かなければ止まない
        limits.paw_high_ccm = Some(3000);
        let mut changes = AlarmChanges::default();
        alarms.limits_changed(&limits, &mut changes);
        assert_eq!(listed(&changes), vec![]);
        limits.paw_high_ccm = Some(4000);
        alarms.limits_changed(&limits, &mut changes);
        assert_eq!(listed(&changes), vec![(AlarmKind::PawHigh, false)]);
    }

    /// 心拍数・動脈圧(収縮期): 上下限を外れたら鳴り(境の値は鳴らない)、戻ったら止む。下限の 0 は鳴らない
    #[test]
    fn monitor_hr_and_abp_alarms() {
        let mut limits = AlarmLimits {
            hr_high_bpm: Some(120),
            hr_low_bpm: Some(50),
            abp_high_mmhg: Some(160),
            abp_low_mmhg: Some(90),
            ..AlarmLimits::default()
        };
        let mut alarms = Alarms::default();
        let see = |alarms: &mut Alarms, hr: i32, sbp: i32, limits: &AlarmLimits| {
            let mut changes = AlarmChanges::default();
            let values = MonitorValues {
                hr_bpm: Some(hr),
                sbp_mmhg: Some(sbp),
                ..MonitorValues::default()
            };
            alarms.monitor(values, limits, &mut changes);
            listed(&changes)
        };
        assert_eq!(see(&mut alarms, 120, 90, &limits), vec![]);
        assert_eq!(
            see(&mut alarms, 121, 89, &limits),
            vec![(AlarmKind::HrHigh, true), (AlarmKind::AbpLow, true)]
        );
        assert_eq!(
            see(&mut alarms, 49, 161, &limits),
            vec![
                (AlarmKind::HrHigh, false),
                (AlarmKind::HrLow, true),
                (AlarmKind::AbpHigh, true),
                (AlarmKind::AbpLow, false)
            ]
        );
        assert_eq!(AlarmKind::HrLow.priority(), Priority::Medium);
        limits.hr_low_bpm = Some(0);
        let mut changes = AlarmChanges::default();
        alarms.limits_changed(&limits, &mut changes);
        assert_eq!(listed(&changes), vec![(AlarmKind::HrLow, false)]);
    }

    /// EtCO2・SpO2: 上下限を外れたら鳴り、戻ったら止む。値が無ければ鳴らない。上下限を変えると見直す
    #[test]
    fn monitor_alarms() {
        let mut limits = AlarmLimits {
            etco2_high_dmmhg: Some(550),
            etco2_low_dmmhg: Some(280),
            spo2_low_permil: Some(900),
            ..AlarmLimits::default()
        };
        let mut alarms = Alarms::default();
        let see =
            |alarms: &mut Alarms, etco2: Option<i32>, spo2: Option<i32>, limits: &AlarmLimits| {
                let mut changes = AlarmChanges::default();
                let values = MonitorValues {
                    etco2_dmmhg: etco2,
                    spo2_permil: spo2,
                    ..MonitorValues::default()
                };
                alarms.monitor(values, limits, &mut changes);
                listed(&changes)
            };
        assert_eq!(see(&mut alarms, None, None, &limits), vec![]);
        assert_eq!(see(&mut alarms, Some(550), Some(900), &limits), vec![]);
        assert_eq!(
            see(&mut alarms, Some(551), Some(899), &limits),
            vec![(AlarmKind::Spo2Low, true), (AlarmKind::Etco2High, true)]
        );
        assert_eq!(
            see(&mut alarms, Some(0), Some(950), &limits),
            vec![
                (AlarmKind::Spo2Low, false),
                (AlarmKind::Etco2High, false),
                (AlarmKind::Etco2Low, true)
            ]
        );
        limits.etco2_low_dmmhg = Some(0);
        let mut changes = AlarmChanges::default();
        alarms.limits_changed(&limits, &mut changes);
        assert_eq!(listed(&changes), vec![(AlarmKind::Etco2Low, false)]);
    }

    /// 決まっていない上下限(準備の時間の間)・0 の下限では鳴らない
    #[test]
    fn unset_limits_never_alarm() {
        let mut alarms = Alarms::default();
        let unset = AlarmLimits::default();
        for _ in 0..4 {
            assert_eq!(breath(&mut alarms, 0, 0, 0, 99, &unset), vec![]);
        }
        let zero = AlarmLimits {
            paw_low_ccm: Some(0),
            mv_low_mlpm: Some(0),
            vt_low_ml: Some(0),
            ..AlarmLimits::default()
        };
        for _ in 0..4 {
            assert_eq!(breath(&mut alarms, -5, -30, 0, 12, &zero), vec![]);
        }
    }
}
