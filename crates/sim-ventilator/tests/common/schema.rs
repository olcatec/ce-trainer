//! `scenarios/schema/ventilator.schema.json` での、素朴な検査(新しい依存を足さないための、テスト用の小さな検査器)。
//!
//! 使う語だけを見る: `$ref`(`#/definitions/…`)・`type`・`const`・`enum`・`minimum`・`maximum`・`multipleOf`・
//! `minLength`・`minItems`・`maxItems`・`uniqueItems`・`items`・`required`・`properties`・`additionalProperties: false`・
//! `allOf`・`anyOf`・`oneOf`(ちょうど 1 つ)・`not`・`if`/`then`/`else`。`pattern` は「^ + 文字そのまま」の前方一致
//! (`^https://`)だけを見て、正規表現のもの(id の形・採点の操作の書き方)は見ない(build-scenarios が検査する)。
//! 知らない語がスキーマにあれば止まる(見ていない語で黙って通さないため)。

use std::sync::OnceLock;

use serde_json::Value;

/// 読んだスキーマ(テストの間で 1 回だけ読む)
pub fn schema() -> &'static Value {
    static SCHEMA: OnceLock<Value> = OnceLock::new();
    SCHEMA.get_or_init(|| {
        let path = format!(
            "{}/../../scenarios/schema/ventilator.schema.json",
            env!("CARGO_MANIFEST_DIR")
        );
        let text = std::fs::read_to_string(&path).unwrap_or_else(|e| panic!("{path}: {e}"));
        serde_json::from_str(&text).unwrap_or_else(|e| panic!("{path}: {e}"))
    })
}

/// 見ないで読み飛ばす語(注釈と、入れ物)
const IGNORED: [&str; 6] = [
    "$schema",
    "$id",
    "title",
    "description",
    "definitions",
    "examples",
];

struct Checker<'a> {
    root: &'a Value,
}

impl Checker<'_> {
    fn valid(&self, schema: &Value, value: &Value) -> bool {
        let mut errors = Vec::new();
        self.check(schema, value, "", &mut errors);
        errors.is_empty()
    }

    fn check(&self, schema: &Value, value: &Value, path: &str, errors: &mut Vec<String>) {
        let Some(schema) = schema.as_object() else {
            panic!("{path}: スキーマがオブジェクトではない");
        };
        if let Some(reference) = schema.get("$ref").and_then(Value::as_str) {
            let name = reference
                .strip_prefix("#/definitions/")
                .unwrap_or_else(|| panic!("{path}: 知らない $ref {reference}"));
            let target = &self.root["definitions"][name];
            assert!(!target.is_null(), "{path}: 無い定義 {name}");
            self.check(target, value, path, errors);
            return;
        }
        for (key, rule) in schema {
            match key.as_str() {
                "type" => {
                    let ok = match rule.as_str() {
                        Some("object") => value.is_object(),
                        Some("array") => value.is_array(),
                        Some("string") => value.is_string(),
                        Some("integer") => value.is_i64() || value.is_u64(),
                        Some("number") => value.is_number(),
                        Some("boolean") => value.is_boolean(),
                        other => panic!("{path}: 知らない type {other:?}"),
                    };
                    if !ok {
                        push(errors, path, format!("型が {rule} ではない({value})"));
                    }
                }
                "const" => {
                    if value != rule {
                        push(errors, path, format!("{rule} ではない({value})"));
                    }
                }
                "enum" => {
                    if !rule.as_array().is_some_and(|list| list.contains(value)) {
                        push(errors, path, format!("一覧に無い値 {value}"));
                    }
                }
                "minimum" | "maximum" | "multipleOf" => {
                    let (Some(limit), Some(number)) = (rule.as_i64(), value.as_i64()) else {
                        continue;
                    };
                    let ok = match key.as_str() {
                        "minimum" => number >= limit,
                        "maximum" => number <= limit,
                        _ => number % limit == 0,
                    };
                    if !ok {
                        push(
                            errors,
                            path,
                            format!("{key} {limit} を満たさない({number})"),
                        );
                    }
                }
                "maxLength" => {
                    // 文字列の長さ(文字の数)の上限。患者の経過の文(2026-12-15)
                    let (Some(text), Some(limit)) = (value.as_str(), rule.as_u64()) else {
                        continue;
                    };
                    let count = text.chars().count() as u64;
                    if count > limit {
                        push(
                            errors,
                            path,
                            format!("{key} {limit} を満たさない({count} 文字)"),
                        );
                    }
                }
                "pattern" => {
                    let pattern = rule.as_str().unwrap_or_default();
                    let literal = pattern
                        .strip_prefix('^')
                        .filter(|rest| !rest.chars().any(|c| "[](){}*+?|$\\.".contains(c)));
                    if let (Some(prefix), Some(text)) = (literal, value.as_str())
                        && !text.starts_with(prefix)
                    {
                        push(errors, path, format!("{pattern} で始まらない"));
                    }
                }
                "minLength" => {
                    if let (Some(min), Some(text)) = (rule.as_u64(), value.as_str())
                        && (text.chars().count() as u64) < min
                    {
                        push(errors, path, format!("文字数が {min} 未満"));
                    }
                }
                "minItems" | "maxItems" => {
                    if let (Some(limit), Some(list)) = (rule.as_u64(), value.as_array()) {
                        let n = list.len() as u64;
                        if (key == "minItems" && n < limit) || (key == "maxItems" && n > limit) {
                            push(errors, path, format!("{key} {limit} を満たさない({n} 個)"));
                        }
                    }
                }
                "uniqueItems" => {
                    if let Some(list) = value.as_array()
                        && rule == &Value::Bool(true)
                        && list.iter().enumerate().any(|(i, a)| list[..i].contains(a))
                    {
                        push(errors, path, "重なりがある".to_string());
                    }
                }
                "items" => {
                    if let Some(list) = value.as_array() {
                        for (i, item) in list.iter().enumerate() {
                            self.check(rule, item, &format!("{path}/{i}"), errors);
                        }
                    }
                }
                "required" => {
                    if let Some(object) = value.as_object() {
                        for name in rule.as_array().into_iter().flatten() {
                            let name = name.as_str().unwrap_or_default();
                            if !object.contains_key(name) {
                                errors.push(format!("{path}: 必須の {name} が無い"));
                            }
                        }
                    }
                }
                "properties" => {
                    if let (Some(object), Some(properties)) = (value.as_object(), rule.as_object())
                    {
                        for (name, sub) in properties {
                            if let Some(item) = object.get(name) {
                                self.check(sub, item, &format!("{path}/{name}"), errors);
                            }
                        }
                    }
                }
                "additionalProperties" => {
                    assert_eq!(
                        rule,
                        &Value::Bool(false),
                        "{path}: additionalProperties は false だけ"
                    );
                    if let Some(object) = value.as_object() {
                        let known = schema.get("properties").and_then(Value::as_object);
                        for name in object.keys() {
                            if !known.is_some_and(|known| known.contains_key(name)) {
                                errors.push(format!("{path}: 知らない項目 {name}"));
                            }
                        }
                    }
                }
                "allOf" => {
                    for sub in rule.as_array().into_iter().flatten() {
                        self.check(sub, value, path, errors);
                    }
                }
                "anyOf" => {
                    if !rule
                        .as_array()
                        .into_iter()
                        .flatten()
                        .any(|sub| self.valid(sub, value))
                    {
                        errors.push(format!("{path}: anyOf のどれにも合わない"));
                    }
                }
                "oneOf" => {
                    let passed = rule
                        .as_array()
                        .into_iter()
                        .flatten()
                        .filter(|sub| self.valid(sub, value))
                        .count();
                    if passed != 1 {
                        // どれにも合わないときは、いちばん近い候補の理由を出す
                        let mut best: Option<Vec<String>> = None;
                        for sub in rule.as_array().into_iter().flatten() {
                            let mut sub_errors = Vec::new();
                            self.check(sub, value, path, &mut sub_errors);
                            if best.as_ref().is_none_or(|b| sub_errors.len() < b.len()) {
                                best = Some(sub_errors);
                            }
                        }
                        errors.push(format!(
                            "{path}: oneOf に合うのが {passed} 個({:?})",
                            best.unwrap_or_default()
                        ));
                    }
                }
                "not" => {
                    if self.valid(rule, value) {
                        errors.push(format!("{path}: not の形に合ってしまう"));
                    }
                }
                "if" => {
                    let branch = if self.valid(rule, value) {
                        "then"
                    } else {
                        "else"
                    };
                    if let Some(sub) = schema.get(branch) {
                        self.check(sub, value, path, errors);
                    }
                }
                "then" | "else" => {}
                other if IGNORED.contains(&other) => {}
                other => panic!("{path}: 検査器が知らない語 {other}"),
            }
        }
    }
}

fn push(errors: &mut Vec<String>, path: &str, message: String) {
    errors.push(format!("{path}: {message}"));
}

/// スキーマに合わない所の一覧(合えば空)
pub fn schema_errors(scenario: &Value) -> Vec<String> {
    let root = schema();
    let checker = Checker { root };
    let mut errors = Vec::new();
    checker.check(root, scenario, "", &mut errors);
    errors
}

/// スキーマに合うこと
pub fn assert_schema(scenario: &Value) {
    let errors = schema_errors(scenario);
    assert!(
        errors.is_empty(),
        "スキーマに合わない({}): {errors:#?}",
        scenario["id"]
    );
}
