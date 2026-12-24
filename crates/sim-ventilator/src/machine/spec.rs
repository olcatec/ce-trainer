//! 画面に渡す設定とアラームの上下限の決まり(`settings_spec`)。設定のパネルが、項目・範囲・刻み・単位をここから作る。
//!
//! 値は `machine::settings` の表(`number_items`・`ALARM_ITEMS`)と、選ぶ項目の `ALL` から作る(二重に書かない)。
//! モードごとの項目は、そのモードで実際に効く設定だけ(docs/models/ventilator.md「設定項目」「モード」)。
//! 状態は持たず、ハッシュにも入らない。

use serde::Serialize;

use super::settings::{
    ALARM_ITEMS, FlowShape, MaskType, Mode, NppvType, TriggerType, number_items,
};

/// 設定とアラームの上下限の決まりの全体
#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
pub struct SettingsSpec {
    /// モードごとの項目(`Mode::ALL` の並び)
    pub modes: Vec<ModeSpec>,
    /// アラームの上下限の項目(どのモードでも同じ)
    pub alarm_limits: Vec<FieldSpec>,
}

/// 1 つのモードで出す設定の項目と、その並び
#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
pub struct ModeSpec {
    pub mode: Mode,
    pub fields: Vec<FieldSpec>,
}

/// 1 つの項目。数の項目は範囲と刻み(整数の単位で)、選ぶ項目は選択肢(操作の JSON に書く値)
#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum FieldSpec {
    Number {
        /// 項目の名前(`set_settings`・`set_alarm_limits` の項目名)
        field: &'static str,
        /// 整数の単位(例: `0.01 cmH2O`)
        unit: &'static str,
        min: i64,
        max: i64,
        step: i64,
        /// 0 は「鳴らない」(アラームの下限だけ)
        #[serde(skip_serializing_if = "std::ops::Not::not")]
        zero_off: bool,
    },
    Choice {
        field: &'static str,
        options: Vec<String>,
    },
}

impl FieldSpec {
    pub fn field(&self) -> &'static str {
        match self {
            FieldSpec::Number { field, .. } | FieldSpec::Choice { field, .. } => field,
        }
    }
}

const VT: &str = "vt_ml";
const RATE: &str = "rate_bpm";
const TI: &str = "ti_ms";
const PAUSE: &str = "pause_ms";
const SHAPE: &str = "flow_shape";
const PEEP: &str = "peep_ccm";
const PINSP: &str = "pinsp_ccm";
const PS: &str = "ps_ccm";
const FIO2: &str = "fio2_pct";
const RISE: &str = "rise_ms";
const TRIGGER: &str = "trigger_type";
const FLOW_TRIGGER: &str = "flow_trigger_mlpm";
const PRESSURE_TRIGGER: &str = "pressure_trigger_ccm";
const CYCLE: &str = "psv_cycle_pct";
const APNEA: &str = "apnea_ms";
const ATC: &str = "atc_pct";

/// モードごとに出す項目の並び。そのモードで効く設定だけ。
/// トリガーの値は、流量・圧の両方を出す(効くのは `trigger_type` で選んだ方。画面が選んだ方だけを出す)。
/// 立ち上がり `rise_ms` は、PCV・SIMV の圧規定・PS・APRV の高圧相・無呼吸のバックアップ換気に効く(VCV は流量で決まるので出さない)。
/// NPPV は自前の立ち上がり `nppv_rise_ms` を出す(S の無呼吸のバックアップ換気だけは `rise_ms` を使うが、画面には出さない)。
/// NPPV と APRV には PEEP の項目が無い(呼気相の圧は EPAP・低圧)。
/// ATC(チューブの抵抗の補正)は、離脱(PSV・CPAP での自発呼吸トライアル)で使うので PSV だけに出す(2026-12-16)
pub fn mode_fields(mode: Mode) -> &'static [&'static str] {
    match mode {
        Mode::Vcv => &[
            VT,
            RATE,
            TI,
            PAUSE,
            SHAPE,
            PEEP,
            FIO2,
            TRIGGER,
            FLOW_TRIGGER,
            PRESSURE_TRIGGER,
        ],
        Mode::Pcv => &[
            PINSP,
            RATE,
            TI,
            RISE,
            PEEP,
            FIO2,
            TRIGGER,
            FLOW_TRIGGER,
            PRESSURE_TRIGGER,
        ],
        Mode::Prvc => &[
            VT,
            RATE,
            TI,
            RISE,
            PEEP,
            FIO2,
            TRIGGER,
            FLOW_TRIGGER,
            PRESSURE_TRIGGER,
        ],
        Mode::Psv => &[
            PS,
            PEEP,
            FIO2,
            RISE,
            CYCLE,
            ATC,
            TRIGGER,
            FLOW_TRIGGER,
            PRESSURE_TRIGGER,
            APNEA,
        ],
        Mode::SimvVc => &[
            VT,
            RATE,
            TI,
            PAUSE,
            SHAPE,
            PS,
            PEEP,
            FIO2,
            RISE,
            CYCLE,
            TRIGGER,
            FLOW_TRIGGER,
            PRESSURE_TRIGGER,
            APNEA,
        ],
        Mode::SimvPc => &[
            PINSP,
            RATE,
            TI,
            PS,
            PEEP,
            FIO2,
            RISE,
            CYCLE,
            TRIGGER,
            FLOW_TRIGGER,
            PRESSURE_TRIGGER,
            APNEA,
        ],
        Mode::Aprv => &[
            "aprv_high_ccm",
            "aprv_low_ccm",
            "aprv_high_ms",
            "aprv_low_ms",
            RISE,
            FIO2,
        ],
        Mode::Nppv => &[
            "nppv_type",
            "mask_type",
            "ipap_ccm",
            "epap_ccm",
            "nppv_rate_bpm",
            "nppv_ti_ms",
            "nppv_max_ti_ms",
            "nppv_rise_ms",
            CYCLE,
            APNEA,
            FIO2,
        ],
    }
}

/// 選ぶ項目の選択肢(操作の JSON に書く値)。選ぶ項目でなければ無い
fn choice_options(field: &str) -> Option<Vec<String>> {
    fn names<T: Serialize>(all: &[T]) -> Vec<String> {
        all.iter()
            .filter_map(|value| match serde_json::to_value(value) {
                Ok(serde_json::Value::String(name)) => Some(name),
                _ => None,
            })
            .collect()
    }
    Some(match field {
        "flow_shape" => names(&FlowShape::ALL),
        "trigger_type" => names(&TriggerType::ALL),
        "nppv_type" => names(&NppvType::ALL),
        "mask_type" => names(&MaskType::ALL),
        _ => return None,
    })
}

/// 1 つのモードの項目
fn mode_spec(mode: Mode) -> ModeSpec {
    let numbers = number_items(mode);
    let fields = mode_fields(mode)
        .iter()
        .filter_map(|&field| {
            if let Some(options) = choice_options(field) {
                return Some(FieldSpec::Choice { field, options });
            }
            numbers
                .iter()
                .find(|item| item.field == field)
                .map(|item| FieldSpec::Number {
                    field: item.field,
                    unit: item.unit,
                    min: item.range.min,
                    max: item.range.max,
                    step: item.range.step,
                    zero_off: false,
                })
        })
        .collect();
    ModeSpec { mode, fields }
}

/// 設定とアラームの上下限の決まり(画面の設定のパネル用)
pub fn settings_spec() -> SettingsSpec {
    SettingsSpec {
        modes: Mode::ALL.iter().map(|&mode| mode_spec(mode)).collect(),
        alarm_limits: ALARM_ITEMS
            .iter()
            .map(|item| FieldSpec::Number {
                field: item.field,
                unit: item.unit,
                min: item.range.min,
                max: item.range.max,
                step: item.range.step,
                zero_off: item.zero_off,
            })
            .collect(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// モードの項目の名前は、どれも表にある(数の表か選ぶ項目)。重なりも無い
    #[test]
    fn every_mode_field_resolves() {
        for mode in Mode::ALL {
            let spec = mode_spec(mode);
            let names: Vec<&str> = spec.fields.iter().map(FieldSpec::field).collect();
            assert_eq!(names, mode_fields(mode), "{mode:?}");
            let mut unique = names.clone();
            unique.sort_unstable();
            unique.dedup();
            assert_eq!(unique.len(), names.len(), "{mode:?}");
        }
    }

    /// SIMV だけ、呼吸回数の下限が 2
    #[test]
    fn simv_rate_range() {
        let rate_min = |mode: Mode| {
            mode_spec(mode).fields.iter().find_map(|f| match f {
                FieldSpec::Number {
                    field: "rate_bpm",
                    min,
                    ..
                } => Some(*min),
                _ => None,
            })
        };
        assert_eq!(rate_min(Mode::Vcv), Some(4));
        assert_eq!(rate_min(Mode::SimvVc), Some(2));
        assert_eq!(rate_min(Mode::SimvPc), Some(2));
        assert_eq!(rate_min(Mode::Psv), None);
    }

    /// JSON の形
    #[test]
    fn json_shape() {
        let json = serde_json::to_value(settings_spec()).expect("JSON");
        assert_eq!(json["modes"][0]["mode"], "VCV");
        assert_eq!(
            json["modes"][0]["fields"][0],
            serde_json::json!({ "kind": "number", "field": "vt_ml", "unit": "mL", "min": 100, "max": 2000, "step": 10 })
        );
        assert_eq!(
            json["modes"][0]["fields"][4],
            serde_json::json!({ "kind": "choice", "field": "flow_shape", "options": ["square", "decelerating"] })
        );
        assert_eq!(json["alarm_limits"][1]["zero_off"], true);
        assert!(json["alarm_limits"][0].get("zero_off").is_none());
    }
}
