//! コアの症例の型と `scenarios/schema/ventilator.schema.json` が食い違わないこと。
//!
//! - `tests/fixtures/*.json` のすべてが、コアで読め、スキーマにも合う(テストの中で作る症例は `common::sim_linked` が確かめる)。
//! - 同じ書き換えをしたとき、コアとスキーマの合否がそろう(項目の名前・必須・範囲・一方だけの組み合わせ)。
//!   ほかの値で決まる範囲(区画の取り分の合計・Deff ≤ 内径・設定どうしの制約など)と、コアが読まない中身(`rubric`)は除く。

mod common;

use common::schema::{schema, schema_errors};
use common::*;
use serde_json::{Value, json};
use sim_ventilator::Sim;

fn core_ok(scenario: &Value) -> bool {
    Sim::new(&scenario.to_string(), 1).is_ok()
}

#[test]
fn every_fixture_matches_the_schema() {
    let dir = format!("{}/tests/fixtures", env!("CARGO_MANIFEST_DIR"));
    let mut names: Vec<String> = std::fs::read_dir(&dir)
        .expect("fixtures")
        .filter_map(|entry| entry.ok())
        .map(|entry| entry.file_name().to_string_lossy().into_owned())
        .filter(|name| name.ends_with(".json"))
        .collect();
    names.sort();
    assert!(names.len() >= 8, "{names:?}");
    for name in names {
        let scenario = fixture(name.trim_end_matches(".json"));
        let errors = schema_errors(&scenario);
        assert!(errors.is_empty(), "{name}: {errors:#?}");
        assert!(core_ok(&scenario), "{name}");
    }
}

/// 書き換え。`None` は項目を消す
fn mutated(base: &str, pointer: &str, value: Option<Value>) -> Value {
    let mut scenario = fixture(base);
    match value {
        // 配列の要素は、その場で差し替える
        Some(value) => match scenario.pointer_mut(pointer) {
            Some(slot)
                if pointer
                    .rsplit('/')
                    .next()
                    .is_some_and(|k| k.parse::<usize>().is_ok()) =>
            {
                *slot = value;
            }
            _ => set(&mut scenario, pointer, value),
        },
        None => {
            let (parent, key) = pointer.rsplit_once('/').expect("ポインタ");
            let node = if parent.is_empty() {
                &mut scenario
            } else {
                scenario.pointer_mut(parent).expect("親")
            };
            node.as_object_mut().expect("オブジェクト").remove(key);
        }
    }
    scenario
}

/// 同じ書き換えで、コアとスキーマの合否がそろう
#[test]
fn core_and_schema_agree() {
    let cases: Vec<(&str, &str, Option<Value>, bool)> = vec![
        // 名前(知らない項目)
        ("example-case", "/unknown", Some(json!(1)), false),
        ("example-case", "/lung/hysteresis", Some(json!(true)), false),
        ("example-case", "/debrief/note", Some(json!("x")), false),
        (
            "example-case",
            "/debrief/findings/extra",
            Some(json!(1)),
            false,
        ),
        (
            "example-case",
            "/history/blood_gases/0/lactate",
            Some(json!(1)),
            false,
        ),
        (
            "example-case",
            "/machine/settings/bipap_ccm",
            Some(json!(800)),
            false,
        ),
        (
            "example-case",
            "/events/0/change/side_pct",
            Some(json!(1)),
            false,
        ),
        (
            "example-drill",
            "/questions/1/dead_space_ml",
            Some(json!(150)),
            false,
        ),
        (
            "example-drill",
            "/questions/0/condition/site",
            Some(json!("y_piece")),
            false,
        ),
        // 必須
        ("example-case", "/debrief", None, false),
        ("example-case", "/debrief/exam_note", None, false),
        ("example-case", "/debrief/findings", None, false),
        ("example-case", "/exam_topics", None, false),
        ("example-case", "/rubric", None, false),
        ("example-case", "/machine/settings/mode", None, false),
        ("example-case", "/lung", None, false),
        ("example-case", "/history", None, false),
        ("example-case", "/tube", None, false),
        ("example-case", "/patient/sex", None, false),
        ("example-case", "/events/0/trigger/at_ms", None, false),
        ("example-drill", "/rubric", None, true),
        ("example-drill", "/questions", None, true),
        // 種類ごとの決まり
        ("example-case", "/questions", Some(json!([])), true),
        (
            "example-case",
            "/questions",
            Some(json!([{ "type": "action", "text": "x", "condition": { "type": "xray_taken" } }])),
            false,
        ),
        (
            "example-drill",
            "/debrief/findings",
            Some(json!({ "location": "lung", "problems": ["none"], "asynchrony": ["none"] })),
            false,
        ),
        ("example-case", "/mask", Some(json!({})), false),
        (
            "example-drill",
            "/questions/1/quantity",
            Some(json!("alveolar_ventilation")),
            false,
        ),
        (
            "example-drill",
            "/questions/1",
            Some(
                json!({ "type": "calc", "text": "x", "quantity": "o2_cylinder_time", "cylinder_volume_dl": 34 }),
            ),
            false,
        ),
        (
            "example-drill",
            "/questions/2/choices",
            Some(json!([{ "id": "a", "text": "A" }])),
            false,
        ),
        // 範囲と一覧
        (
            "example-case",
            "/patient/height_cm",
            Some(json!(129)),
            false,
        ),
        ("example-case", "/patient/height_cm", Some(json!(210)), true),
        (
            "example-case",
            "/machine/settings/vt_ml",
            Some(json!(505)),
            false,
        ),
        (
            "example-case",
            "/machine/settings/peep_ccm",
            Some(json!(550)),
            false,
        ),
        (
            "example-case",
            "/machine/settings/fio2_pct",
            Some(json!(101)),
            false,
        ),
        (
            "example-case",
            "/machine/alarm_limits",
            Some(json!({ "paw_high_ccm": 950 })),
            false,
        ),
        (
            "example-case",
            "/history/blood_gases/0/at_min",
            Some(json!(0)),
            false,
        ),
        (
            "example-case",
            "/history/chest_xrays",
            Some(json!([])),
            false,
        ),
        (
            "example-case",
            "/events/0/change/gpx_ul_per_s_cmh2o",
            Some(json!(50001)),
            false,
        ),
        (
            "example-case",
            "/events/0/change/side",
            Some(json!("center")),
            false,
        ),
        (
            "example-case",
            "/debrief/findings/problems",
            Some(json!(["tension_pneumothorax", "hypoxemia", "auto_peep"])),
            false,
        ),
        (
            "example-case",
            "/debrief/findings/problems",
            Some(json!(["tension_pneumothorax", "hypoxemia"])),
            true,
        ),
        (
            "example-case",
            "/debrief/findings/asynchrony",
            Some(json!([])),
            false,
        ),
        (
            "example-case",
            "/debrief/references/0/url",
            Some(json!("http://example.org/")),
            false,
        ),
        ("example-case", "/exam_topics", Some(json!([])), false),
        (
            "example-case",
            "/exam_topics",
            Some(json!(["a", "a"])),
            false,
        ),
        (
            "example-case",
            "/debrief/figures",
            Some(json!({ "anything": [1, "x"] })),
            true,
        ),
        (
            "example-drill",
            "/questions/1/quantity",
            Some(json!("rsbi")),
            true,
        ),
        (
            "example-drill",
            "/questions/0/condition",
            Some(
                json!({ "type": "setting_in_range", "field": "peep_ccm", "min": 800, "max": 1000 }),
            ),
            true,
        ),
        (
            "example-drill",
            "/questions/0/condition",
            Some(json!({ "type": "found", "site": "cuff_pilot" })),
            true,
        ),
        (
            "example-drill",
            "/questions/0/condition",
            Some(json!({ "type": "all_of", "conditions": [] })),
            false,
        ),
        (
            "example-drill",
            "/questions/2/answer",
            Some(json!(["resistance", "elastic"])),
            true,
        ),
        (
            "example-drill",
            "/questions/2/answer",
            Some(json!([])),
            false,
        ),
    ];
    for (base, pointer, value, expected) in cases {
        let scenario = mutated(base, pointer, value.clone());
        let errors = schema_errors(&scenario);
        let core = core_ok(&scenario);
        assert_eq!(
            (core, errors.is_empty()),
            (expected, expected),
            "{base} {pointer} = {value:?}: コア {core}・スキーマ {errors:?}"
        );
    }
}

/// コアが読まない採点の基準は、スキーマだけが形を決める(知らない目標・形の誤りはスキーマで落ちる。
/// `required_actions` の書き方の `pattern` は、この素朴な検査器では見ない)
#[test]
fn rubric_shape_is_fixed_by_the_schema() {
    for (pointer, value) in [
        ("/rubric/targets/unknown_max", json!(1)),
        ("/rubric/targets/spo2_permil", json!([880])),
        ("/rubric/required_actions", json!("suction")),
        ("/rubric/time_limit_ms", json!(100)),
        ("/rubric/version", json!(0)),
    ] {
        let scenario = mutated("example-case", pointer, Some(value));
        assert!(!schema_errors(&scenario).is_empty(), "{pointer}");
        assert!(core_ok(&scenario), "{pointer}: コアは中身を読まない");
    }
}

/// スキーマの最上位の項目は、すべてコアの症例の項目(コアが知らない名前をスキーマに書いていない)
#[test]
fn schema_top_level_names_are_core_fields() {
    let properties = schema()["properties"].as_object().expect("properties");
    for name in properties.keys() {
        // 値を壊した症例で、その名前が「知らない項目」と言われないこと(serde の deny_unknown_fields の文言)
        let scenario = mutated(
            "example-case",
            &format!("/{name}"),
            Some(json!({ "__probe__": 1 })),
        );
        let message = match Sim::new(&scenario.to_string(), 1) {
            Ok(_) => String::new(),
            Err(error) => error.to_string(),
        };
        assert!(
            !message.contains(&format!("unknown field `{name}`")),
            "{name}: {message}"
        );
    }
    let required: Vec<&str> = schema()["required"]
        .as_array()
        .expect("required")
        .iter()
        .filter_map(Value::as_str)
        .collect();
    for name in required {
        assert!(
            !core_ok(&mutated("example-case", &format!("/{name}"), None)),
            "{name}"
        );
    }
}
