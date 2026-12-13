//! 検査の記録(docs/models/ventilator.md「検査の記録」): 血液ガスと胸部レントゲン。
//!
//! - 症例に書く前の結果(`history.blood_gases[]`・`history.chest_xrays[]`)と、プレイ中に採った・撮った結果を、
//!   時刻の順に持つ。時刻は分(`at_min`。開始が 0、前の結果は負)。
//! - 血液ガスは 2〜4 件、レントゲンは 1〜4 件を、患者の症例に必ず書く(2026-12-13 オーナー決定)。テスト肺には書かない。
//! - 血液ガスを採る(`draw_abg`)と、その刻みの値を 2 分後に記録へ足す。レントゲンを撮る(`xray`)と、操作の後の最初の
//!   吸気の終わり(10 秒待っても無ければ、その刻み)の胸部の状態を写し、操作から 5 分後に足す。待ち枠はそれぞれ 1 つで、
//!   機器の外の操作(吸引・診察など)とは別。結果を待つ間は、同じ検査をもう 1 回はできない。
//! - P/F 比と BE はコアが出す(前の結果も)。前の結果の SaO2 は、書かなければ PaO2 から解離曲線で出す。

use serde::{Deserialize, Serialize};

use crate::chest_view::{ChestView, Opacity};
use crate::error::SimError;
use crate::gas::{acid_base, oxygen};
use crate::hash::Fnv;
use crate::machine::settings::{Mode, Settings};
use crate::scenario::{PatientKind, Scenario, fail, in_range};
use crate::units::round_i64;

/// 血液ガスの結果が出るまで(ms)
pub const ABG_MS: u64 = 120_000;
/// レントゲンの結果が出るまで(ms)
pub const XRAY_MS: u64 = 300_000;
/// レントゲンを撮る操作の後、吸気の終わりを待つ長さ(ms)。過ぎたら、その刻みの状態を写す
pub const XRAY_WAIT_MS: u64 = 10_000;
/// 症例に書く血液ガスの数
const BLOOD_GASES: std::ops::RangeInclusive<usize> = 2..=4;
/// 症例に書くレントゲンの数
const CHEST_XRAYS: std::ops::RangeInclusive<usize> = 1..=4;

/// 症例の前の結果
#[derive(Clone, Debug, Default, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct HistoryConfig {
    #[serde(default)]
    pub blood_gases: Vec<BloodGasConfig>,
    #[serde(default)]
    pub chest_xrays: Vec<XrayConfig>,
}

/// 前の結果の、その時の設定(人工呼吸器につながっていなければ `mode` を書かない)
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct RecordSettings {
    #[serde(default)]
    pub mode: Option<Mode>,
    /// 1 回換気量(mL。量規定)
    #[serde(default)]
    pub vt_ml: Option<u32>,
    /// 吸気圧(0.01 cmH2O。PEEP からの高さ。圧規定)
    #[serde(default)]
    pub pinsp_ccm: Option<i32>,
    /// PS(0.01 cmH2O)
    #[serde(default)]
    pub ps_ccm: Option<i32>,
    #[serde(default)]
    pub rate_bpm: Option<u32>,
    /// PEEP(0.01 cmH2O)
    #[serde(default)]
    pub peep_ccm: Option<i32>,
    /// APRV の高圧・低圧(0.01 cmH2O。絶対の圧)
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub aprv_high_ccm: Option<i32>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub aprv_low_ccm: Option<i32>,
    /// NPPV の IPAP・EPAP(0.01 cmH2O。絶対の圧。CPAP は EPAP だけ)
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub ipap_ccm: Option<i32>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub epap_ccm: Option<i32>,
}

impl RecordSettings {
    /// 確定した設定から、記録に並べる主な設定(モードごとに要る項目だけ)
    pub fn from_settings(settings: &Settings) -> Self {
        let mode = settings.mode;
        let volume = mode.volume_mandatory();
        let pressure = mode.pressure_mandatory();
        let aprv = mode == Mode::Aprv;
        let nppv = mode == Mode::Nppv;
        let bilevel = nppv && settings.nppv_type != crate::machine::settings::NppvType::Cpap;
        let st = nppv && settings.nppv_type == crate::machine::settings::NppvType::St;
        RecordSettings {
            mode: Some(mode),
            vt_ml: volume.then_some(settings.vt_ml),
            pinsp_ccm: pressure.then_some(settings.pinsp_ccm),
            ps_ccm: mode.has_support().then_some(settings.ps_ccm),
            rate_bpm: if st {
                Some(settings.nppv_rate_bpm)
            } else {
                (volume || pressure).then_some(settings.rate_bpm)
            },
            // APRV は PEEP の代わりに高圧・低圧、NPPV は IPAP・EPAP
            peep_ccm: (!aprv && !nppv).then_some(settings.peep_ccm),
            aprv_high_ccm: aprv.then_some(settings.aprv_high_ccm),
            aprv_low_ccm: aprv.then_some(settings.aprv_low_ccm),
            ipap_ccm: bilevel.then_some(settings.ipap_ccm),
            epap_ccm: nppv.then_some(settings.epap_ccm),
        }
    }

    fn hash_into(&self, h: &mut Fnv) {
        h.write_opt(self.mode.map(Mode::code));
        h.write_opt(self.vt_ml.map(u64::from));
        h.write_opt(self.pinsp_ccm.map(|v| i64::from(v) as u64));
        h.write_opt(self.ps_ccm.map(|v| i64::from(v) as u64));
        h.write_opt(self.rate_bpm.map(u64::from));
        h.write_opt(self.peep_ccm.map(|v| i64::from(v) as u64));
        h.write_opt(self.aprv_high_ccm.map(|v| i64::from(v) as u64));
        h.write_opt(self.aprv_low_ccm.map(|v| i64::from(v) as u64));
        h.write_opt(self.ipap_ccm.map(|v| i64::from(v) as u64));
        h.write_opt(self.epap_ccm.map(|v| i64::from(v) as u64));
    }
}

/// 症例に書く血液ガスの 1 件
#[derive(Clone, Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct BloodGasConfig {
    /// 時刻(分。負)
    pub at_min: i32,
    pub ph_milli: u32,
    pub paco2_dmmhg: u32,
    pub pao2_dmmhg: u32,
    pub hco3_dmmol: u32,
    /// SaO2(0.1 %)。書かなければ PaO2 から解離曲線で出す
    #[serde(default)]
    pub sao2_permil: Option<u32>,
    /// その時の酸素濃度(%)。室内気は 21
    pub fio2_pct: u32,
    #[serde(default)]
    pub settings: RecordSettings,
    /// この結果が開始時点の状態を表す(テストで、コアの開始時の値と照らす)
    #[serde(default)]
    pub reflects_start: bool,
}

/// 区画ごとの上書き(症例の前のレントゲン)
#[derive(Clone, Copy, Debug, Default, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct ZoneOverride {
    #[serde(default)]
    pub aeration_permil: Option<i64>,
    #[serde(default)]
    pub aerated_permil: Option<i64>,
    #[serde(default)]
    pub pneumothorax_ml: Option<i64>,
}

/// 症例に書くレントゲンの 1 件。書かなかった項目は、開始時点の胸部の状態
#[derive(Clone, Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct XrayConfig {
    /// 時刻(分。負)
    pub at_min: i32,
    /// チューブの先端から気管分岐部までの距離(mm。負は分岐部を越えて右の主気管支)
    #[serde(default)]
    pub tube_tip_to_carina_mm: Option<i32>,
    /// 口角での深さ(mm)
    #[serde(default)]
    pub tube_depth_mm: Option<i32>,
    #[serde(default)]
    pub opacity: Option<Opacity>,
    /// シャントの割合(‰。陰影の強さ)
    #[serde(default)]
    pub shunt_permil: Option<i64>,
    /// 区画ごとの上書き(区画の数と同じ長さ)
    #[serde(default)]
    pub zones: Vec<ZoneOverride>,
}

/// 記録の由来
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum Source {
    /// 症例に書かれた前の結果
    History,
    /// プレイ中に採った・撮った結果
    Play,
}

/// 血液ガスの 1 件
#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
pub struct BloodGasRecord {
    /// 時刻(分。開始が 0、前の結果は負。プレイ中は採った刻みの分(切り捨て))
    pub at_min: i32,
    /// 採った刻み(プレイ中の結果だけ)
    pub tick: Option<u64>,
    pub source: Source,
    pub ph_milli: i32,
    pub paco2_dmmhg: i32,
    pub pao2_dmmhg: i32,
    pub hco3_dmmol: i32,
    pub be_dmmol: i32,
    pub sao2_permil: i32,
    pub fio2_pct: u32,
    /// P/F 比(PaO2 ÷ 酸素濃度。mmHg)
    pub pf_ratio: i32,
    pub settings: RecordSettings,
}

impl BloodGasRecord {
    fn hash_into(&self, h: &mut Fnv) {
        h.write_u64(i64::from(self.at_min) as u64);
        h.write_opt(self.tick);
        h.write_bool(self.source == Source::History);
        for value in [
            self.ph_milli,
            self.paco2_dmmhg,
            self.pao2_dmmhg,
            self.hco3_dmmol,
            self.be_dmmol,
            self.sao2_permil,
            self.pf_ratio,
        ] {
            h.write_u64(i64::from(value) as u64);
        }
        h.write_u64(self.fio2_pct.into());
        self.settings.hash_into(h);
    }
}

/// P/F 比(mmHg)
pub fn pf_ratio(pao2_dmmhg: i32, fio2_pct: u32) -> i32 {
    let fio2 = i64::from(fio2_pct.max(1));
    i32::try_from(crate::units::div_round(i64::from(pao2_dmmhg) * 10, fio2)).unwrap_or(i32::MAX)
}

/// pH・HCO3 から BE(0.1 mmol/L)
pub fn base_excess_dmmol(ph_milli: i32, hco3_dmmol: i32) -> i32 {
    let be =
        acid_base::base_excess_mmol(f64::from(hco3_dmmol) / 10.0, f64::from(ph_milli) / 1000.0);
    i32::try_from(round_i64(be * 10.0)).unwrap_or(0)
}

/// レントゲンの 1 件
#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
pub struct XrayRecord {
    pub at_min: i32,
    /// 撮った刻み(プレイ中の結果だけ)
    pub tick: Option<u64>,
    pub source: Source,
    /// 写した胸部の状態(`chest_record` で読む)
    pub chest: ChestView,
}

/// 画面の一覧に出す、レントゲンの 1 件(中身は `chest_record(番号)`)
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
pub struct XraySummary {
    pub index: usize,
    pub at_min: i32,
    pub tick: Option<u64>,
    pub source: Source,
}

/// 待っている血液ガス
#[derive(Clone, Debug, PartialEq, Eq)]
struct PendingAbg {
    done_clock: u64,
    record: BloodGasRecord,
}

/// 待っているレントゲン
#[derive(Clone, Debug, PartialEq, Eq)]
struct PendingXray {
    start_clock: u64,
    done_clock: u64,
    chest: Option<ChestView>,
}

/// 結果が出た検査
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Completed {
    BloodGas { index: usize },
    Xray { index: usize },
}

/// 検査の指標
#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
pub struct ExamMetrics {
    /// 血液ガスを採った刻み
    pub abg_ticks: Vec<u64>,
    /// レントゲンを撮った(操作した)刻み
    pub xray_ticks: Vec<u64>,
    /// 血液ガスを採るごとの、その前に設定を最後に変えてからの時間(ms)。設定を変えていなければ無い
    pub abg_since_settings_ms: Vec<Option<u64>>,
}

/// 検査の記録の全体
#[derive(Clone, Debug, Default)]
pub struct Records {
    pub blood_gases: Vec<BloodGasRecord>,
    pub xrays: Vec<XrayRecord>,
    abg_pending: Option<PendingAbg>,
    xray_pending: Option<PendingXray>,
    abg_ticks: Vec<u64>,
    xray_ticks: Vec<u64>,
    abg_since_settings_ms: Vec<Option<u64>>,
}

impl Records {
    /// 症例の前の血液ガスを入れる(レントゲンは、開始時点の写しができてから `add_history_xrays`)
    pub fn from_scenario(scenario: &Scenario) -> Self {
        let mut records = Records::default();
        let Some(history) = &scenario.history else {
            return records;
        };
        for gas in &history.blood_gases {
            let ph_milli = to_i32(gas.ph_milli);
            let hco3_dmmol = to_i32(gas.hco3_dmmol);
            let pao2_dmmhg = to_i32(gas.pao2_dmmhg);
            let sao2_permil = gas.sao2_permil.map_or_else(
                || {
                    let s = oxygen::saturation(f64::from(pao2_dmmhg) / 10.0);
                    i32::try_from(round_i64(s * 1000.0)).unwrap_or(0)
                },
                to_i32,
            );
            records.blood_gases.push(BloodGasRecord {
                at_min: gas.at_min,
                tick: None,
                source: Source::History,
                ph_milli,
                paco2_dmmhg: to_i32(gas.paco2_dmmhg),
                pao2_dmmhg,
                hco3_dmmol,
                be_dmmol: base_excess_dmmol(ph_milli, hco3_dmmol),
                sao2_permil,
                fio2_pct: gas.fio2_pct,
                pf_ratio: pf_ratio(pao2_dmmhg, gas.fio2_pct),
                settings: gas.settings,
            });
        }
        records
    }

    /// 症例の前のレントゲンを、開始時点の写し `start` に上書きを当てて入れる
    pub fn add_history_xrays(&mut self, scenario: &Scenario, start: &ChestView) {
        let Some(history) = &scenario.history else {
            return;
        };
        for xray in &history.chest_xrays {
            let mut chest = start.clone();
            if let Some(tube) = &mut chest.tube {
                if let Some(tip) = xray.tube_tip_to_carina_mm {
                    tube.tip_to_carina_mm = tip;
                    tube.right_mainstem = tip < 0;
                }
                if let Some(depth) = xray.tube_depth_mm {
                    tube.depth_mm = depth;
                }
            }
            if let Some(opacity) = xray.opacity {
                chest.opacity = opacity;
            }
            if let Some(shunt) = xray.shunt_permil {
                chest.shunt_permil = shunt;
            }
            for (zone, over) in chest.zones.iter_mut().zip(&xray.zones) {
                if let Some(value) = over.aeration_permil {
                    zone.aeration_permil = value;
                    zone.hyperinflated = value >= crate::chest_view::HYPERINFLATED_PERMIL;
                }
                if let Some(value) = over.aerated_permil {
                    zone.aerated_permil = value;
                }
                if let Some(value) = over.pneumothorax_ml {
                    zone.pneumothorax_ml = value;
                }
            }
            self.xrays.push(XrayRecord {
                at_min: xray.at_min,
                tick: None,
                source: Source::History,
                chest,
            });
        }
    }

    /// 血液ガスを採る。`record` は採った刻みの値。結果を待っている間はエラー
    pub fn draw_abg(
        &mut self,
        clock: u64,
        tick: u64,
        record: BloodGasRecord,
        last_settings_tick: Option<u64>,
    ) -> Result<(), SimError> {
        if self.abg_pending.is_some() {
            return Err(SimError::Command(
                "血液ガスの結果を待っている間は、もう 1 回は採れません".to_string(),
            ));
        }
        self.abg_pending = Some(PendingAbg {
            done_clock: clock + ABG_MS,
            record,
        });
        self.abg_ticks.push(tick);
        self.abg_since_settings_ms
            .push(last_settings_tick.map(|at| tick.saturating_sub(at)));
        Ok(())
    }

    /// レントゲンを撮る。結果を待っている間はエラー
    pub fn xray(&mut self, clock: u64, tick: u64) -> Result<(), SimError> {
        if self.xray_pending.is_some() {
            return Err(SimError::Command(
                "レントゲンの結果を待っている間は、もう 1 回は撮れません".to_string(),
            ));
        }
        self.xray_pending = Some(PendingXray {
            start_clock: clock,
            done_clock: clock + XRAY_MS,
            chest: None,
        });
        self.xray_ticks.push(tick);
        Ok(())
    }

    /// レントゲンの写しが要るか(撮った後で、まだ写していない)。`insp_ended` はこの刻みに吸気が終わったか
    pub fn wants_snapshot(&self, clock: u64, insp_ended: bool) -> bool {
        self.xray_pending.as_ref().is_some_and(|pending| {
            pending.chest.is_none() && (insp_ended || clock >= pending.start_clock + XRAY_WAIT_MS)
        })
    }

    pub fn store_snapshot(&mut self, chest: ChestView) {
        if let Some(pending) = &mut self.xray_pending {
            pending.chest = Some(chest);
        }
    }

    /// 結果が出た検査を記録に足す(`clock` は進めた後の刻み、`tick` は外に見せる刻み)
    pub fn complete(&mut self, clock: u64, tick: u64) -> Vec<Completed> {
        let mut done = Vec::new();
        if self
            .abg_pending
            .as_ref()
            .is_some_and(|pending| clock >= pending.done_clock)
            && let Some(pending) = self.abg_pending.take()
        {
            self.blood_gases.push(pending.record);
            done.push(Completed::BloodGas {
                index: self.blood_gases.len() - 1,
            });
        }
        if self
            .xray_pending
            .as_ref()
            .is_some_and(|pending| clock >= pending.done_clock && pending.chest.is_some())
            && let Some(pending) = self.xray_pending.take()
            && let Some(chest) = pending.chest
        {
            let shot_tick = self.xray_ticks.last().copied().unwrap_or(tick);
            self.xrays.push(XrayRecord {
                at_min: minutes(shot_tick),
                tick: Some(shot_tick),
                source: Source::Play,
                chest,
            });
            done.push(Completed::Xray {
                index: self.xrays.len() - 1,
            });
        }
        done
    }

    /// 結果が出る刻み(通しの刻み)。待っていなければ無い
    pub fn abg_done_clock(&self) -> Option<u64> {
        self.abg_pending.as_ref().map(|pending| pending.done_clock)
    }

    pub fn xray_done_clock(&self) -> Option<u64> {
        self.xray_pending.as_ref().map(|pending| pending.done_clock)
    }

    pub fn xray_summaries(&self) -> Vec<XraySummary> {
        self.xrays
            .iter()
            .enumerate()
            .map(|(index, record)| XraySummary {
                index,
                at_min: record.at_min,
                tick: record.tick,
                source: record.source,
            })
            .collect()
    }

    /// 血液ガスを採った刻み
    pub fn abg_ticks(&self) -> &[u64] {
        &self.abg_ticks
    }

    /// レントゲンを撮った(操作した)刻み
    pub fn xray_ticks(&self) -> &[u64] {
        &self.xray_ticks
    }

    pub fn metrics(&self) -> ExamMetrics {
        ExamMetrics {
            abg_ticks: self.abg_ticks.clone(),
            xray_ticks: self.xray_ticks.clone(),
            abg_since_settings_ms: self.abg_since_settings_ms.clone(),
        }
    }

    pub fn hash_into(&self, h: &mut Fnv) {
        h.write_u64(self.blood_gases.len() as u64);
        for record in &self.blood_gases {
            record.hash_into(h);
        }
        h.write_u64(self.xrays.len() as u64);
        for record in &self.xrays {
            h.write_u64(i64::from(record.at_min) as u64);
            h.write_opt(record.tick);
            record.chest.hash_into(h);
        }
        h.write_bool(self.abg_pending.is_some());
        if let Some(pending) = &self.abg_pending {
            h.write_u64(pending.done_clock);
            pending.record.hash_into(h);
        }
        h.write_bool(self.xray_pending.is_some());
        if let Some(pending) = &self.xray_pending {
            h.write_u64(pending.start_clock);
            h.write_u64(pending.done_clock);
            h.write_bool(pending.chest.is_some());
            if let Some(chest) = &pending.chest {
                chest.hash_into(h);
            }
        }
        for ticks in [&self.abg_ticks, &self.xray_ticks] {
            h.write_u64(ticks.len() as u64);
            for &tick in ticks {
                h.write_u64(tick);
            }
        }
        for since in &self.abg_since_settings_ms {
            h.write_opt(*since);
        }
    }
}

/// 外に見せる刻みを、記録の時刻(分。切り捨て)にする
pub fn minutes(tick: u64) -> i32 {
    i32::try_from(tick / 60_000).unwrap_or(i32::MAX)
}

fn to_i32(value: u32) -> i32 {
    i32::try_from(value).unwrap_or(i32::MAX)
}

/// 症例の前の結果の検査: 患者は血液ガス 2〜4 件・レントゲン 1〜4 件。時刻は負で、順に並ぶ。値の範囲
pub fn check(scenario: &Scenario) -> Result<(), SimError> {
    if scenario.patient.kind == PatientKind::TestLung {
        return Ok(());
    }
    let Some(history) = &scenario.history else {
        return fail("history(blood_gases 2〜4 件・chest_xrays 1〜4 件)が要ります".to_string());
    };
    if !BLOOD_GASES.contains(&history.blood_gases.len()) {
        return fail(format!(
            "history.blood_gases は 2〜4 件にしてください(指定は {} 件)",
            history.blood_gases.len()
        ));
    }
    if !CHEST_XRAYS.contains(&history.chest_xrays.len()) {
        return fail(format!(
            "history.chest_xrays は 1〜4 件にしてください(指定は {} 件)",
            history.chest_xrays.len()
        ));
    }
    let times = |list: &mut dyn Iterator<Item = i32>, name: &str| -> Result<(), SimError> {
        let mut previous = i32::MIN;
        for at_min in list {
            in_range(&format!("{name}[].at_min"), at_min.into(), -10_080, -1)?;
            if at_min < previous {
                return fail(format!("{name} は時刻(at_min)の順に書いてください"));
            }
            previous = at_min;
        }
        Ok(())
    };
    times(
        &mut history.blood_gases.iter().map(|gas| gas.at_min),
        "history.blood_gases",
    )?;
    times(
        &mut history.chest_xrays.iter().map(|xray| xray.at_min),
        "history.chest_xrays",
    )?;
    for gas in &history.blood_gases {
        let own = "history.blood_gases[]";
        in_range(&format!("{own}.ph_milli"), gas.ph_milli.into(), 6500, 7900)?;
        in_range(
            &format!("{own}.paco2_dmmhg"),
            gas.paco2_dmmhg.into(),
            100,
            1500,
        )?;
        in_range(
            &format!("{own}.pao2_dmmhg"),
            gas.pao2_dmmhg.into(),
            100,
            7000,
        )?;
        in_range(&format!("{own}.hco3_dmmol"), gas.hco3_dmmol.into(), 30, 600)?;
        in_range(&format!("{own}.fio2_pct"), gas.fio2_pct.into(), 21, 100)?;
        if let Some(sao2) = gas.sao2_permil {
            in_range(&format!("{own}.sao2_permil"), sao2.into(), 0, 1000)?;
        }
    }
    let zones = scenario.compartment_count();
    for xray in &history.chest_xrays {
        if !xray.zones.is_empty() && xray.zones.len() != zones {
            return fail(format!(
                "history.chest_xrays[].zones は区画の数({zones})と同じ長さにしてください"
            ));
        }
    }
    Ok(())
}
