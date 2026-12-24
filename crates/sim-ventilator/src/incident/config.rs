//! 途中の出来事の、症例(JSON)での形と検査(docs/models/ventilator.md「途中の出来事」)。
//!
//! ```json
//! "events": [
//!   { "id": "e1", "trigger": { "type": "time", "at_ms": 60000, "jitter_ms": 10000 },
//!     "ramp_ms": 0,
//!     "change": { "type": "secretions", "deff_dmm": 55, "resistance_pct": 150 } }
//! ]
//! ```
//!
//! - `trigger`: いつ起きるか。始めから(`initial`)・時刻(`time`。seed で ± にずらせる)・
//!   ほかの出来事が始まってから(`after_event`)・ほかの出来事に対応してから(`after_resolved`)・
//!   ピーク圧が決めた値に達したら(`peak_at_least`)。
//! - `ramp_ms`: 進むのにかかる時間。0 はすぐ。書かなければ、種類ごとの既定(気管支攣縮は 60 秒、ほかは 0)。
//! - `change`: 中身。診断の名前は、コアに渡さない(ここにあるのは、力学のどこを変えるかだけ)。
//!
//! 同じ所を変える出来事が重なったとき: 倍率は掛け合わせ、狭まり(`Deff`)は小さい方、抵抗(`Rhme`・`Rexv`)は大きい方、
//! リークの係数は足す(指数は先に書いた方)。患者の状態の変化は、後に書いた方が前の値から引き継ぐ。

use serde::Deserialize;

use crate::error::SimError;
use crate::scenario::{
    Humidifier, LeakConfig, PatientKind, Scenario, Side, Site, check_leak, fail, in_range,
};

/// 気管支攣縮が進むのにかかる時間の既定(ms)
pub const BRONCHOSPASM_RAMP_MS: u32 = 60_000;
/// 片肺挿管で、閉じる側の気道抵抗に掛ける倍率(%)。「非常に大きくする」
pub const MAINSTEM_RESISTANCE_PCT: u32 = 100_000;
/// 痰の揺れの周波数(0.1 Hz)
pub const SPUTUM_FREQ_DHZ: u32 = 120;
/// カフ圧がこれ未満(0.01 cmH2O)なら、点検で「漏れている」とみなす(指標の「見つけた」用。カフ漏れの出来事の
/// `cuff_ccm` はこれ未満に限る)
pub const LOW_CUFF_CCM: u32 = 2000;

/// 1 つの出来事
#[derive(Clone, Debug, PartialEq, Eq, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct EventConfig {
    /// 症例の中の名前(ほかの出来事の `trigger` から指す)。画面には渡さない
    pub id: String,
    pub trigger: TriggerConfig,
    /// 進むのにかかる時間(ms)。書かなければ、種類ごとの既定
    #[serde(default)]
    pub ramp_ms: Option<u32>,
    pub change: Change,
}

impl EventConfig {
    /// 進むのにかかる時間(ms)
    pub fn ramp_ms(&self) -> u32 {
        self.ramp_ms.unwrap_or(match self.change {
            Change::Bronchospasm { .. } => BRONCHOSPASM_RAMP_MS,
            _ => 0,
        })
    }
}

/// いつ起きるか
#[derive(Clone, Debug, PartialEq, Eq, Deserialize)]
#[serde(tag = "type", rename_all = "snake_case", deny_unknown_fields)]
pub enum TriggerConfig {
    /// 始めから(準備の時間の前から。開始の状態に、もう入っている。進み切った状態で始まる)
    Initial {},
    /// 時刻(刻み 0 からの ms)。`jitter_ms` を書くと、seed で ± その幅の中にずらす
    Time {
        at_ms: u32,
        #[serde(default)]
        jitter_ms: u32,
    },
    /// ほかの出来事が始まってから `delay_ms` 後。始めからの出来事(`initial`)を指すときは、刻み 0 から `delay_ms` 後
    /// (始めからの出来事は準備の時間の前に起きるので、そこから数えると準備の時間の中で起きてしまうため)
    AfterEvent { event: String, delay_ms: u32 },
    /// ほかの出来事に対応して(直して・吸引して・報告して)から `delay_ms` 後
    AfterResolved { event: String, delay_ms: u32 },
    /// 最後に終わった呼吸のピーク圧(0.01 cmH2O)が、この値以上になったら
    PeakAtLeast { peak_ccm: i32 },
}

/// 痰の「吸引の後」の値
#[derive(Clone, Copy, Debug, PartialEq, Eq, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct AfterSuction {
    /// 吸引の後の内腔の径(0.1 mm)。書かなければ、症例のチューブの値(`tube.deff_dmm`)に戻る
    #[serde(default)]
    pub deff_dmm: Option<u32>,
    /// 吸引の後の気道抵抗の倍率(%)
    #[serde(default = "pct_100")]
    pub resistance_pct: u32,
}

impl Default for AfterSuction {
    fn default() -> Self {
        AfterSuction {
            deff_dmm: None,
            resistance_pct: 100,
        }
    }
}

fn pct_100() -> u32 {
    100
}
fn sputum_wobble_mlpm() -> u32 {
    2000
}
fn leak_n_centi() -> u32 {
    50
}
fn leaking_cuff_ccm() -> u32 {
    800
}
fn mainstem_advance_mm() -> u32 {
    50
}
fn circuit_leak_site() -> Site {
    Site::InspLimb
}
fn water_site() -> Site {
    Site::ExpLimb
}

/// 出来事の中身(力学のどこを変えるか)
#[derive(Clone, Debug, PartialEq, Eq, Deserialize)]
#[serde(tag = "type", rename_all = "snake_case", deny_unknown_fields)]
pub enum Change {
    /// 気管支攣縮: 気道抵抗(吸気・呼気とも)を `resistance_pct` % まで上げ、流量の頭打ちの `q0`・`g` を下げる
    Bronchospasm {
        /// 気道抵抗の倍率(%。300 = 3 倍)
        resistance_pct: u32,
        /// 流量の頭打ち `q0` の倍率(%。50 = 半分)。流量の頭打ちのある症例だけ
        #[serde(default)]
        q0_pct: Option<u32>,
        /// 流量の頭打ち `g` の倍率(%)
        #[serde(default)]
        g_pct: Option<u32>,
    },
    /// 痰(分泌物): チューブの内腔を狭め(`K1`・`K2` が `(D / Deff)^5` 倍)、気道抵抗を上げ、流量に細かい揺れを足す。
    /// 気管吸引で、`after_suction` の値に戻る
    Secretions {
        /// 狭まった内腔の径 `Deff`(0.1 mm)
        deff_dmm: u32,
        /// 気道抵抗の倍率(%)
        #[serde(default = "pct_100")]
        resistance_pct: u32,
        /// 揺れの振幅 `A`(mL/min。既定 2 L/min)
        #[serde(default = "sputum_wobble_mlpm")]
        wobble_mlpm: u32,
        #[serde(default)]
        after_suction: AfterSuction,
    },
    /// 片肺挿管: チューブが `advance_mm` だけ深く入り、左の区画への気道が閉じる。チューブを引き戻す(`fix tube_depth`)と戻る
    MainstemIntubation {
        #[serde(default = "mainstem_advance_mm")]
        advance_mm: u32,
    },
    /// 緊張性気胸: その側の肺から胸腔へ、一方向に空気が漏れる。`dVpx/dt = gpx · max(0, Palv − Ppl)`
    TensionPneumothorax {
        side: Side,
        /// 漏れの係数 `gpx`(経肺圧 1 cmH2O あたりの µL/s)
        gpx_ul_per_s_cmh2o: u32,
    },
    /// カフ漏れ: 気管からのリーク。カフに空気を足す(`fix cuff_pilot`)と止まる
    CuffLeak {
        /// 係数 `k`(0.01 L/min)
        k_clpm: u32,
        #[serde(default = "leak_n_centi")]
        n_centi: u32,
        /// 漏れている間のカフ圧(0.01 cmH2O。点検で読める値)
        #[serde(default = "leaking_cuff_ccm")]
        cuff_ccm: u32,
    },
    /// 回路のリーク: Y ピースの圧で漏れる。`site` の接続を直すと止まる
    CircuitLeak {
        k_clpm: u32,
        #[serde(default = "leak_n_centi")]
        n_centi: u32,
        /// ゆるんでいる箇所(吸気の枝・呼気の枝・加湿器・Y ピース)
        #[serde(default = "circuit_leak_site")]
        site: Site,
    },
    /// 回路外れ(Y ピースとチューブの接続)。つなぎ直す(`fix y_piece`)と戻る
    Disconnection {},
    /// マスクのずれ(NPPV): マスクの縁の意図しないリークの係数を上げる。マスクを直す(`fix mask`)と止まる
    MaskLeak {
        /// 係数 `k`(0.01 L/min)
        k_clpm: u32,
        #[serde(default = "leak_n_centi")]
        n_centi: u32,
    },
    /// 回路の水: 流量の源 `q_w = A · sin(2π · f · t + φ)`。`site` の水を抜くと止まる
    CircuitWater {
        /// 振幅 `A`(mL/min。3〜4 L/min)。seed で ± 10 % ゆらぐ
        amplitude_mlpm: u32,
        /// 周波数 `f`(0.1 Hz。4〜8 Hz = 40〜80)
        freq_dhz: u32,
        /// 水のたまっている箇所(吸気の枝・呼気の枝・ウォータートラップ)
        #[serde(default = "water_site")]
        site: Site,
    },
    /// 人工鼻の目詰まり: `Rhme` をこの値(0.01 cmH2O/(L/s))まで上げる。人工鼻を換える(`fix humidifier`)と戻る。
    /// `with_heated` は、加温加湿器の回路に人工鼻を付けてしまった(併用。人工鼻が水を吸って詰まる。2026-12-16)。
    /// その症例は加温加湿器(`tube.humidifier.type` が heated)で、人工鼻の抵抗は 0 から上がる。直すと人工鼻を外す
    HmeClog {
        rhme_cres: u32,
        #[serde(default)]
        with_heated: bool,
    },
    /// 呼気の側のフィルターの目詰まり: `Rexv` をこの値(0.01 cmH2O/(L/s))まで上げる。換える(`fix exp_filter`)と戻る
    FilterClog { rexv_cres: u32 },
    /// 吸気・呼気の誤接続: 加温加湿器が呼気の枝に付いている(2026-12-16)。乾いた気体で痰が乾き、チューブの内腔が
    /// `deff_dmm`(0.1 mm)まで狭くなる。つなぎ直す(`fix humidifier`)と、加湿が戻って内腔も戻る。加温加湿器の症例だけ
    Misconnection { deff_dmm: u32 },
    /// 酸素の配管の外れ(供給圧の低下。2026-12-16): 送る酸素濃度が 21 % になり、酸素の供給圧のアラームが鳴る。
    /// つなぎ直す(`fix gas_supply`)と戻る
    GasSupplyLoss {},
    /// 停電(2026-12-16): 非常用でない(白い)コンセントにつないでいて、呼吸器が内部のバッテリーで動く。`battery_s` 秒で
    /// バッテリーが切れて送気が止まる。非常用(赤)のコンセントにつなぎ直す(`fix gas_supply`)と戻る
    PowerFailure { battery_s: u32 },
    /// 患者の状態の変化。書いた項目だけが、その値へ変わる
    PatientChange {
        /// 鎮静の深さ `σ`(%)
        #[serde(default)]
        sigma_pct: Option<u32>,
        /// 駆動の上乗せ `D0`(%)
        #[serde(default)]
        d0_pct: Option<i32>,
        /// 駆動が 1 のときの強さ `Pmus1`(0.01 cmH2O)
        #[serde(default)]
        pmus1_ccm: Option<u32>,
        /// 肺の圧–量曲線の `b` の倍率(%。肺のコンプライアンスが、この割合になる)
        #[serde(default)]
        lung_b_pct: Option<u32>,
        /// 胸壁のコンプライアンスの倍率(%)
        #[serde(default)]
        chest_compliance_pct: Option<u32>,
        /// CO2 の産生の倍率(%。症例の値に対する割合。酸素の消費も同じ割合で変わる)
        #[serde(default)]
        vco2_pct: Option<u32>,
    },
}

impl Change {
    /// 種類の名前(解説用。プレイ中の画面には渡さない)
    pub fn name(&self) -> &'static str {
        match self {
            Change::Bronchospasm { .. } => "bronchospasm",
            Change::Secretions { .. } => "secretions",
            Change::MainstemIntubation { .. } => "mainstem_intubation",
            Change::TensionPneumothorax { .. } => "tension_pneumothorax",
            Change::CuffLeak { .. } => "cuff_leak",
            Change::CircuitLeak { .. } => "circuit_leak",
            Change::Disconnection {} => "disconnection",
            Change::MaskLeak { .. } => "mask_leak",
            Change::CircuitWater { .. } => "circuit_water",
            Change::HmeClog { .. } => "hme_clog",
            Change::FilterClog { .. } => "filter_clog",
            Change::Misconnection { .. } => "misconnection",
            Change::GasSupplyLoss {} => "gas_supply_loss",
            Change::PowerFailure { .. } => "power_failure",
            Change::PatientChange { .. } => "patient_change",
        }
    }

    /// 直すと止まる箇所(`fix` の箇所)。直せない出来事(痰は吸引・気管支攣縮・気胸・患者の変化)は無い
    pub fn fix_site(&self) -> Option<Site> {
        match *self {
            Change::MainstemIntubation { .. } => Some(Site::TubeDepth),
            Change::CuffLeak { .. } => Some(Site::CuffPilot),
            Change::CircuitLeak { site, .. } | Change::CircuitWater { site, .. } => Some(site),
            Change::Disconnection {} => Some(Site::YPiece),
            Change::MaskLeak { .. } => Some(Site::Mask),
            Change::HmeClog { .. } => Some(Site::Humidifier),
            Change::FilterClog { .. } => Some(Site::ExpFilter),
            Change::Misconnection { .. } => Some(Site::Humidifier),
            Change::GasSupplyLoss {} | Change::PowerFailure { .. } => Some(Site::GasSupply),
            Change::Bronchospasm { .. }
            | Change::Secretions { .. }
            | Change::TensionPneumothorax { .. }
            | Change::PatientChange { .. } => None,
        }
    }

    /// 患者の側の出来事(テスト肺には書けない)
    fn on_patient(&self) -> bool {
        !matches!(
            self,
            Change::CircuitLeak { .. }
                | Change::Disconnection {}
                | Change::CircuitWater { .. }
                | Change::FilterClog { .. }
        )
    }
}

/// 出来事の検査: 名前の重なり・指している出来事があるか・範囲・症例との組み合わせ
pub fn check(scenario: &Scenario) -> Result<(), SimError> {
    let events = &scenario.events;
    let test_lung = scenario.patient.kind == PatientKind::TestLung;
    for (index, event) in events.iter().enumerate() {
        let own = format!("events[{index}]");
        if event.id.is_empty() {
            return fail(format!("{own}.id が空です"));
        }
        if events[..index].iter().any(|other| other.id == event.id) {
            return fail(format!("{own}.id「{}」が重なっています", event.id));
        }
        check_trigger(&own, event, &events[..index])?;
        in_range(
            &format!("{own}.ramp_ms"),
            event.ramp_ms().into(),
            0,
            3_600_000,
        )?;
        if test_lung && event.change.on_patient() {
            return fail(format!(
                "{own}: テスト肺には、患者の側の出来事({})を書けません",
                event.change.name()
            ));
        }
        check_change(&own, &event.change, scenario)?;
    }
    Ok(())
}

fn check_trigger(own: &str, event: &EventConfig, earlier: &[EventConfig]) -> Result<(), SimError> {
    match &event.trigger {
        TriggerConfig::Initial {} => {
            if event.ramp_ms.is_some_and(|ramp_ms| ramp_ms > 0) {
                return fail(format!(
                    "{own}: 始めからの出来事(initial)に ramp_ms は書けません"
                ));
            }
            Ok(())
        }
        TriggerConfig::Time { at_ms, jitter_ms } => {
            in_range(
                &format!("{own}.trigger.at_ms"),
                (*at_ms).into(),
                0,
                7_200_000,
            )?;
            in_range(
                &format!("{own}.trigger.jitter_ms"),
                (*jitter_ms).into(),
                0,
                600_000,
            )
        }
        TriggerConfig::AfterEvent {
            event: id,
            delay_ms,
        }
        | TriggerConfig::AfterResolved {
            event: id,
            delay_ms,
        } => {
            in_range(
                &format!("{own}.trigger.delay_ms"),
                (*delay_ms).into(),
                0,
                7_200_000,
            )?;
            // 指す出来事は、先に書いたものだけ(自分・後ろを指すと、いつまでも起きない組み合わせを書ける)
            let Some(target) = earlier.iter().find(|other| other.id == *id) else {
                return fail(format!(
                    "{own}.trigger.event「{id}」が、これより前の events にありません"
                ));
            };
            let resolvable = matches!(target.change, Change::Secretions { .. })
                || target.change.fix_site().is_some();
            if matches!(event.trigger, TriggerConfig::AfterResolved { .. }) && !resolvable {
                return fail(format!(
                    "{own}.trigger: 出来事「{id}」({})には対応する操作が無いので、after_resolved は起きません",
                    target.change.name()
                ));
            }
            Ok(())
        }
        TriggerConfig::PeakAtLeast { peak_ccm } => in_range(
            &format!("{own}.trigger.peak_ccm"),
            (*peak_ccm).into(),
            500,
            8000,
        ),
    }
}

fn check_change(own: &str, change: &Change, scenario: &Scenario) -> Result<(), SimError> {
    let name = |field: &str| format!("{own}.change.{field}");
    let two_compartments = scenario.compartment_count() == 2;
    let masked = scenario.mask.is_some();
    // NPPV(マスク)には、チューブ・カフ・人工鼻・呼気の枝と呼気弁が無い
    let tube_only = matches!(
        change,
        Change::Secretions { .. }
            | Change::MainstemIntubation { .. }
            | Change::CuffLeak { .. }
            | Change::HmeClog { .. }
            | Change::FilterClog { .. }
    );
    if masked && tube_only {
        return fail(format!(
            "{own}: NPPV(mask の症例)には、この出来事({})を書けません",
            change.name()
        ));
    }
    if masked
        && matches!(
            change,
            Change::CircuitLeak {
                site: Site::ExpLimb,
                ..
            } | Change::CircuitWater {
                site: Site::ExpLimb,
                ..
            }
        )
    {
        return fail(format!("{own}: NPPV の回路に呼気の枝はありません"));
    }
    match *change {
        Change::Bronchospasm {
            resistance_pct,
            q0_pct,
            g_pct,
        } => {
            in_range(&name("resistance_pct"), resistance_pct.into(), 100, 2000)?;
            let limited = scenario
                .airway
                .as_ref()
                .is_some_and(|airway| airway.flow_limit.is_some());
            for (field, value) in [("q0_pct", q0_pct), ("g_pct", g_pct)] {
                let Some(value) = value else { continue };
                if !limited {
                    return fail(format!(
                        "{}: 流量の頭打ち(airway.flow_limit)の無い症例には書けません",
                        name(field)
                    ));
                }
                in_range(&name(field), value.into(), 5, 100)?;
            }
        }
        Change::GasSupplyLoss {} => {}
        Change::PowerFailure { battery_s } => {
            in_range(&name("battery_s"), battery_s.into(), 60, 3600)?;
        }
        Change::Misconnection { deff_dmm } => {
            let Some(tube) = scenario.tube.as_ref() else {
                return fail(format!("{own}: 誤接続は、気管チューブの症例だけに書けます"));
            };
            if !matches!(tube.humidifier, Humidifier::Heated) {
                return fail(format!(
                    "{own}: 誤接続(加温加湿器が呼気の枝)は、加温加湿器(tube.humidifier.type が heated)の症例だけに書けます"
                ));
            }
            in_range(&name("deff_dmm"), deff_dmm.into(), 20, tube.id_dmm.into())?;
        }
        Change::Secretions {
            deff_dmm,
            resistance_pct,
            wobble_mlpm,
            after_suction,
        } => {
            let id_dmm = scenario.tube.as_ref().map_or(0, |tube| tube.id_dmm);
            in_range(&name("deff_dmm"), deff_dmm.into(), 20, id_dmm.into())?;
            in_range(&name("resistance_pct"), resistance_pct.into(), 100, 1000)?;
            in_range(&name("wobble_mlpm"), wobble_mlpm.into(), 0, 6000)?;
            if let Some(after_dmm) = after_suction.deff_dmm {
                in_range(
                    &name("after_suction.deff_dmm"),
                    after_dmm.into(),
                    deff_dmm.into(),
                    id_dmm.into(),
                )?;
            }
            in_range(
                &name("after_suction.resistance_pct"),
                after_suction.resistance_pct.into(),
                100,
                resistance_pct.into(),
            )?;
        }
        Change::MainstemIntubation { advance_mm } => {
            if !two_compartments {
                return fail(format!(
                    "{own}: 片肺挿管は、2 区画の症例(lung.compartments が 2 つ)だけに書けます"
                ));
            }
            in_range(&name("advance_mm"), advance_mm.into(), 10, 100)?;
        }
        Change::TensionPneumothorax {
            gpx_ul_per_s_cmh2o, ..
        } => {
            if !two_compartments {
                return fail(format!(
                    "{own}: 気胸は、2 区画の症例(lung.compartments が 2 つ)だけに書けます"
                ));
            }
            in_range(
                &name("gpx_ul_per_s_cmh2o"),
                gpx_ul_per_s_cmh2o.into(),
                1,
                50_000,
            )?;
        }
        Change::CuffLeak {
            k_clpm,
            n_centi,
            cuff_ccm,
        } => {
            check_leak(&name("cuff_leak"), LeakConfig { k_clpm, n_centi })?;
            // 漏れている間のカフ圧は、点検で「漏れている」と読める値(`LOW_CUFF_CCM` 未満)にする
            in_range(
                &name("cuff_ccm"),
                cuff_ccm.into(),
                0,
                i64::from(LOW_CUFF_CCM) - 1,
            )?;
        }
        Change::CircuitLeak {
            k_clpm,
            n_centi,
            site,
        } => {
            check_leak(&name("circuit_leak"), LeakConfig { k_clpm, n_centi })?;
            // ウォータートラップ(締め忘れ・パッキンの付け忘れ。2026-12-16)は 2 本の回路だけ
            if !matches!(
                site,
                Site::InspLimb | Site::ExpLimb | Site::Humidifier | Site::YPiece | Site::WaterTrap
            ) || (masked && site == Site::WaterTrap)
            {
                return fail(format!(
                    "{} は insp_limb・exp_limb・humidifier・y_piece・water_trap(マスクの回路は除く)のどれかにしてください",
                    name("site")
                ));
            }
        }
        Change::Disconnection {} => {}
        Change::MaskLeak { k_clpm, n_centi } => {
            if !masked {
                return fail(format!(
                    "{own}: マスクのずれは、NPPV(mask の症例)だけに書けます"
                ));
            }
            check_leak(&name("mask_leak"), LeakConfig { k_clpm, n_centi })?;
        }
        Change::CircuitWater {
            amplitude_mlpm,
            freq_dhz,
            site,
        } => {
            // 4 L/min より大きいと、回路のコンプライアンスが小さい症例で圧トリガーも踏む
            in_range(&name("amplitude_mlpm"), amplitude_mlpm.into(), 3000, 4000)?;
            in_range(&name("freq_dhz"), freq_dhz.into(), 40, 80)?;
            if !matches!(site, Site::InspLimb | Site::ExpLimb | Site::WaterTrap) {
                return fail(format!(
                    "{} は insp_limb・exp_limb・water_trap のどれかにしてください",
                    name("site")
                ));
            }
        }
        Change::HmeClog {
            rhme_cres,
            with_heated: true,
        } => {
            if !matches!(
                scenario.tube.as_ref().map(|tube| tube.humidifier),
                Some(Humidifier::Heated)
            ) {
                return fail(format!(
                    "{own}: 加温加湿器との併用(with_heated)は、加温加湿器(tube.humidifier.type が heated)の症例だけに書けます"
                ));
            }
            in_range(&name("rhme_cres"), rhme_cres.into(), 100, 5000)?;
        }
        Change::HmeClog { rhme_cres, .. } => {
            let base_cres = match scenario.tube.as_ref().map(|tube| tube.humidifier) {
                Some(Humidifier::Hme { rhme_cres }) => rhme_cres,
                _ => {
                    return fail(format!(
                        "{own}: 人工鼻の目詰まりは、人工鼻(tube.humidifier.type が hme)の症例だけに書けます"
                    ));
                }
            };
            in_range(&name("rhme_cres"), rhme_cres.into(), base_cres.into(), 5000)?;
        }
        Change::FilterClog { rexv_cres } => {
            in_range(
                &name("rexv_cres"),
                rexv_cres.into(),
                scenario.circuit.rexv_cres.into(),
                5000,
            )?;
        }
        Change::PatientChange {
            sigma_pct,
            d0_pct,
            pmus1_ccm,
            lung_b_pct,
            chest_compliance_pct,
            vco2_pct,
        } => {
            let effort = sigma_pct.is_some() || d0_pct.is_some() || pmus1_ccm.is_some();
            if effort && scenario.effort.is_none() {
                return fail(format!(
                    "{own}: sigma_pct・d0_pct・pmus1_ccm は、吸気努力(effort)のある症例だけに書けます"
                ));
            }
            if vco2_pct.is_some() && scenario.test_lung().is_some() {
                return fail(format!("{own}: vco2_pct は、テスト肺には書けません"));
            }
            if !effort
                && lung_b_pct.is_none()
                && chest_compliance_pct.is_none()
                && vco2_pct.is_none()
            {
                return fail(format!("{own}: 変える項目がありません"));
            }
            if let Some(value) = sigma_pct {
                in_range(&name("sigma_pct"), value.into(), 0, 100)?;
            }
            if let Some(value) = d0_pct {
                in_range(&name("d0_pct"), value.into(), -100, 200)?;
            }
            if let Some(value) = pmus1_ccm {
                in_range(&name("pmus1_ccm"), value.into(), 0, 4000)?;
            }
            if let Some(value) = lung_b_pct {
                in_range(&name("lung_b_pct"), value.into(), 20, 300)?;
            }
            if let Some(value) = chest_compliance_pct {
                in_range(&name("chest_compliance_pct"), value.into(), 20, 300)?;
            }
            if let Some(value) = vco2_pct {
                in_range(&name("vco2_pct"), value.into(), 50, 250)?;
            }
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use crate::scenario::Scenario;

    fn scenario(compartments: &str, events: &str) -> Result<Scenario, crate::error::SimError> {
        Scenario::from_json(&format!(
            r#"{{
              "id": "t", "version": 1, "sim": "ventilator", "kind": "drill",
              "debrief": {{ "diagnosis": "t", "explanation": "t", "exam_note": "t" }}, "exam_topics": ["t"],
              "patient": {{ "sex": "male", "height_cm": 170 }},
              "history": {{ "blood_gases": [
                {{ "at_min": -60, "ph_milli": 7400, "paco2_dmmhg": 400, "pao2_dmmhg": 900, "hco3_dmmol": 240, "fio2_pct": 21 }},
                {{ "at_min": -10, "ph_milli": 7400, "paco2_dmmhg": 400, "pao2_dmmhg": 1800, "hco3_dmmol": 240, "fio2_pct": 40 }}
              ], "chest_xrays": [{{ "at_min": -30 }}] }},
              "lung": {{ "b_ml": 4000, "c_ccm": 800, "d_ccm": 700, "pl0_ccm": 300, "compartments": {compartments} }},
              "chest_wall": {{ "compliance_ulpc": 200000 }},
              "airway": {{ "rin_cres": 100, "rex_cres": 100 }},
              "tube": {{ "id_dmm": 80, "humidifier": {{ "type": "heated" }} }},
              "events": {events},
              "machine": {{ "settings": {{ "mode": "VCV" }} }}
            }}"#
        ))
    }

    const ONE: &str = r#"[{ "w_pct": 100 }]"#;
    const TWO: &str = r#"[{ "w_pct": 55 }, { "w_pct": 45 }]"#;

    /// 出来事の検査: 形・名前の重なり・指す出来事・範囲・症例との組み合わせ
    #[test]
    fn event_checks() {
        let ok = |compartments: &str, events: &str| {
            scenario(compartments, events).unwrap_or_else(|e| panic!("{events}: {e}"));
        };
        let broken = |compartments: &str, events: &str| {
            assert!(scenario(compartments, events).is_err(), "{events}");
        };
        ok(
            TWO,
            r#"[
              { "id": "a", "trigger": { "type": "time", "at_ms": 1000, "jitter_ms": 500 }, "change": { "type": "secretions", "deff_dmm": 60 } },
              { "id": "b", "trigger": { "type": "after_resolved", "event": "a", "delay_ms": 0 }, "change": { "type": "mainstem_intubation" } },
              { "id": "c", "trigger": { "type": "after_event", "event": "b", "delay_ms": 10 }, "change": { "type": "tension_pneumothorax", "side": "left", "gpx_ul_per_s_cmh2o": 1000 } },
              { "id": "d", "trigger": { "type": "peak_at_least", "peak_ccm": 3000 }, "change": { "type": "disconnection" } },
              { "id": "e", "trigger": { "type": "initial" }, "change": { "type": "circuit_water", "amplitude_mlpm": 3000, "freq_dhz": 40 } }
            ]"#,
        );
        // 知らない項目(出来事・きっかけ・中身・回路外れの空の中身)
        broken(
            ONE,
            r#"[{ "id": "a", "trigger": { "type": "initial" }, "change": { "type": "disconnection" }, "x": 1 }]"#,
        );
        broken(
            ONE,
            r#"[{ "id": "a", "trigger": { "type": "initial", "at_ms": 1 }, "change": { "type": "disconnection" } }]"#,
        );
        broken(
            ONE,
            r#"[{ "id": "a", "trigger": { "type": "initial" }, "change": { "type": "disconnection", "site": "y_piece" } }]"#,
        );
        broken(
            ONE,
            r#"[{ "id": "a", "trigger": { "type": "initial" }, "change": { "type": "pneumonia" } }]"#,
        );
        // 名前の重なり・空の名前
        broken(
            ONE,
            r#"[{ "id": "a", "trigger": { "type": "initial" }, "change": { "type": "disconnection" } },
                       { "id": "a", "trigger": { "type": "initial" }, "change": { "type": "disconnection" } }]"#,
        );
        broken(
            ONE,
            r#"[{ "id": "", "trigger": { "type": "initial" }, "change": { "type": "disconnection" } }]"#,
        );
        // 起きない出来事: 無い名前・後ろの出来事・自分・対応の無い出来事の after_resolved
        broken(
            ONE,
            r#"[{ "id": "a", "trigger": { "type": "after_event", "event": "z", "delay_ms": 0 }, "change": { "type": "disconnection" } }]"#,
        );
        broken(
            ONE,
            r#"[{ "id": "a", "trigger": { "type": "after_event", "event": "a", "delay_ms": 0 }, "change": { "type": "disconnection" } }]"#,
        );
        broken(
            ONE,
            r#"[{ "id": "a", "trigger": { "type": "after_event", "event": "b", "delay_ms": 0 }, "change": { "type": "disconnection" } },
                       { "id": "b", "trigger": { "type": "initial" }, "change": { "type": "disconnection" } }]"#,
        );
        broken(
            ONE,
            r#"[{ "id": "a", "trigger": { "type": "initial" }, "change": { "type": "bronchospasm", "resistance_pct": 300 } },
                       { "id": "b", "trigger": { "type": "after_resolved", "event": "a", "delay_ms": 0 }, "change": { "type": "disconnection" } }]"#,
        );
        // 区画の無い症例の片肺挿管・気胸
        broken(
            ONE,
            r#"[{ "id": "a", "trigger": { "type": "initial" }, "change": { "type": "mainstem_intubation" } }]"#,
        );
        broken(
            ONE,
            r#"[{ "id": "a", "trigger": { "type": "initial" }, "change": { "type": "tension_pneumothorax", "side": "right", "gpx_ul_per_s_cmh2o": 10 } }]"#,
        );
        // 範囲・箇所・組み合わせ
        broken(
            ONE,
            r#"[{ "id": "a", "trigger": { "type": "initial" }, "change": { "type": "secretions", "deff_dmm": 90 } }]"#,
        );
        broken(
            ONE,
            r#"[{ "id": "a", "trigger": { "type": "initial" }, "change": { "type": "circuit_water", "amplitude_mlpm": 5000, "freq_dhz": 40 } }]"#,
        );
        broken(
            ONE,
            r#"[{ "id": "a", "trigger": { "type": "initial" }, "change": { "type": "circuit_water", "amplitude_mlpm": 3000, "freq_dhz": 40, "site": "y_piece" } }]"#,
        );
        broken(
            ONE,
            r#"[{ "id": "a", "trigger": { "type": "initial" }, "change": { "type": "circuit_leak", "k_clpm": 100, "site": "cuff_pilot" } }]"#,
        );
        broken(
            ONE,
            r#"[{ "id": "a", "trigger": { "type": "initial" }, "change": { "type": "hme_clog", "rhme_cres": 1000 } }]"#,
        );
        broken(
            ONE,
            r#"[{ "id": "a", "trigger": { "type": "initial" }, "change": { "type": "bronchospasm", "resistance_pct": 300, "q0_pct": 50 } }]"#,
        );
        broken(
            ONE,
            r#"[{ "id": "a", "trigger": { "type": "initial" }, "change": { "type": "patient_change", "sigma_pct": 50 } }]"#,
        );
        broken(
            ONE,
            r#"[{ "id": "a", "trigger": { "type": "initial" }, "change": { "type": "patient_change" } }]"#,
        );
        broken(
            ONE,
            r#"[{ "id": "a", "trigger": { "type": "initial" }, "ramp_ms": 1000, "change": { "type": "disconnection" } }]"#,
        );
        broken(
            ONE,
            r#"[{ "id": "a", "trigger": { "type": "time", "at_ms": 7200001 }, "change": { "type": "disconnection" } }]"#,
        );
        broken(
            ONE,
            r#"[{ "id": "a", "trigger": { "type": "peak_at_least", "peak_ccm": 100 }, "change": { "type": "disconnection" } }]"#,
        );
        // カフ漏れのカフ圧は、点検で「漏れている」と読める値(20 cmH2O 未満)だけ
        ok(
            ONE,
            r#"[{ "id": "a", "trigger": { "type": "initial" }, "change": { "type": "cuff_leak", "k_clpm": 150, "cuff_ccm": 1999 } }]"#,
        );
        broken(
            ONE,
            r#"[{ "id": "a", "trigger": { "type": "initial" }, "change": { "type": "cuff_leak", "k_clpm": 150, "cuff_ccm": 2000 } }]"#,
        );
    }
}
