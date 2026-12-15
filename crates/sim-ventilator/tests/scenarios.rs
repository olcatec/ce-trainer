//! 症例のフォルダの検査(docs/models/ventilator.md「実装で決めたこと」の「症例のテスト」)。
//!
//! `scenarios/ventilator/*.yaml` を全部読み、次を確かめる。
//!
//! - スキーマ(`scenarios/schema/ventilator.schema.json`)に合い、コアで読める(`Sim::new`)。`id` がファイル名と同じ。
//! - 基礎の課題(`kind: drill`)は問いが 1 個以上。
//! - `reflects_start: true` の血液ガスの記録が、コアの開始時の値と合う(PaCO2 ± 3 mmHg・pH ± 0.03・PaO2 ± 10 %)。
//! - リプレイ `replays/<id>.yaml`(あれば)の各 run を流し、期待に合う。症例の無いリプレイのファイルは失敗。
//! - 所見の問 3(同調の問題)の正解が、`name: untreated`(何もしない)の run でコアが数えた非同調と合う
//!   (`check_asynchrony_answer`)。正解に書いた種類は「ある」、書かない種類は「目立たない」こと。run の seed と +1・+2 の 3 つで確かめる。
//! - 同じ直す箇所の出来事を 2 つ以上書かない(`same_site_violations`)。
//! - rubric の目標(`RUBRIC_TARGETS` の対応で指標と照らす)を、`model` の run は全部満たし、`untreated` の run は
//!   1 つ以上満たさない(`check_rubric`)。PaCO2・pH・SpO2 は終えたときの先読みの値。
//! - 最初の版の範囲(オーナー決定 2026-12-13。本物の `scenarios/ventilator/` だけ): 出来事 `tension_pneumothorax`・
//!   `mainstem_intubation`・`secretions` を使わない、テスト肺(`patient.kind: test_lung`)にしない、リプレイの操作に
//!   `examine`・`suction`・`report`・`occlude_y`・`set_circuit` を含めない(どれもコアには残す)。
//!
//! リプレイのファイルの形:
//!
//! ```yaml
//! runs:
//!   - name: PEEP を上げると酸素化がよくなる
//!     seed: 1
//!     end_ms: 600000
//!     commands:
//!       - { at_ms: 120000, command: { type: set_settings, peep_ccm: 1000 } }
//!     expect:
//!       metrics.gas.last_pao2_dmmhg: [800, null]   # [下限, 上限](両端を含む。片側は null)
//!       metrics.sync.ineffective_efforts: 0        # 値そのもの
//!       view.etco2_dmmhg: [350, 450]
//! ```
//!
//! - `command` はコアの操作の JSON と同じ形。`at_ms` の順に、その刻みで送る。
//! - run の最後(`end_ms`)に `view` を取り、まだ終えていなければ `finish` を送ってから `metrics` を取る
//!   (終えた後だけの指標も読める)。途中で終わった(正しい報告など)ら、その後の刻みは進まない。
//! - パスはドットでたどる。配列は番号(`metrics.incidents.reports.0.correct`)。
//!
//! 検査は「フォルダを渡して検査する関数」(`check_dir`)にして、仮のフォルダ(`tests/fixtures/scenario-dir/`)でも確かめる。

mod common;

use std::collections::BTreeMap;
use std::path::{Path, PathBuf};

use common::schema::schema_errors;
use serde::Deserialize;
use serde_json::Value;
use sim_ventilator::{Command, Sim};

/// 最初の版の症例では使わない出来事(コアには残す)
const FIRST_RELEASE_EXCLUDED_EVENTS: [&str; 3] =
    ["tension_pneumothorax", "mainstem_intubation", "secretions"];
/// 最初の版の症例のリプレイでは使わない操作(コアには残す)
const FIRST_RELEASE_EXCLUDED_COMMANDS: [&str; 5] =
    ["examine", "suction", "report", "occlude_y", "set_circuit"];

/// 最初の版の範囲の外のもの(出来事・テスト肺)を、症例から探す
fn first_release_violations(file: &str, scenario: &Value) -> Vec<String> {
    let mut violations = Vec::new();
    if scenario.pointer("/patient/kind") == Some(&Value::from("test_lung")) {
        violations.push(format!(
            "{file}: 最初の版ではテスト肺(patient.kind: test_lung)の症例を使いません"
        ));
    }
    let events = scenario["events"]
        .as_array()
        .map(Vec::as_slice)
        .unwrap_or(&[]);
    for event in events {
        let kind = event.pointer("/change/type").and_then(Value::as_str);
        if let Some(kind) = kind.filter(|kind| FIRST_RELEASE_EXCLUDED_EVENTS.contains(kind)) {
            violations.push(format!(
                "{file}: 最初の版では出来事 {kind} を使いません(events の {})",
                event["id"].as_str().unwrap_or("?")
            ));
        }
    }
    violations
}

/// 直す箇所(`fix` の箇所)。コアの `Change::fix_site` と同じ対応。直せない出来事は無い
fn fix_site(event: &Value) -> Option<String> {
    let change = &event["change"];
    let site = match change["type"].as_str()? {
        "mainstem_intubation" => "tube_depth",
        "cuff_leak" => "cuff_pilot",
        "circuit_leak" | "circuit_water" => change["site"].as_str()?,
        "disconnection" => "y_piece",
        "mask_leak" => "mask",
        "hme_clog" => "humidifier",
        "filter_clog" => "exp_filter",
        _ => return None,
    };
    Some(site.to_string())
}

/// 同じ箇所の出来事を 2 つ以上書いた症例を探す。`fix` はその時点で起きている出来事だけを止めるので、
/// 早く直すと後の出来事が残り、正しい操作が採点で落ちる(vt-022 の照らし合わせの指摘)。
/// 段々悪くなる形は、1 つの出来事の `ramp_ms` で書く
fn same_site_violations(file: &str, scenario: &Value) -> Vec<String> {
    let events = scenario["events"]
        .as_array()
        .map(Vec::as_slice)
        .unwrap_or(&[]);
    let mut seen: BTreeMap<String, &str> = BTreeMap::new();
    let mut violations = Vec::new();
    for event in events {
        let Some(site) = fix_site(event) else {
            continue;
        };
        let id = event["id"].as_str().unwrap_or("?");
        if let Some(first) = seen.get(&site) {
            violations.push(format!(
                "{file}: 直す箇所 {site} の出来事が 2 つあります({first} と {id})。1 つの出来事の ramp_ms で書きます"
            ));
        } else {
            seen.insert(site, id);
        }
    }
    violations
}

/// リプレイのファイル
#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
struct ReplayFile {
    runs: Vec<Run>,
}

#[derive(Clone, Debug, Deserialize)]
#[serde(deny_unknown_fields)]
struct Run {
    name: String,
    seed: u64,
    end_ms: u64,
    #[serde(default)]
    commands: Vec<TimedCommand>,
    #[serde(default)]
    expect: BTreeMap<String, Value>,
}

#[derive(Clone, Debug, Deserialize)]
#[serde(deny_unknown_fields)]
struct TimedCommand {
    at_ms: u64,
    /// コアの操作の JSON と同じ形
    command: Value,
}

/// フォルダの中の `*.yaml`(名前の順)
fn yaml_files(dir: &Path) -> Result<Vec<PathBuf>, String> {
    if !dir.is_dir() {
        return Ok(Vec::new());
    }
    let entries = std::fs::read_dir(dir).map_err(|e| format!("{}: {e}", dir.display()))?;
    let mut files: Vec<PathBuf> = entries
        .filter_map(|entry| entry.ok().map(|entry| entry.path()))
        .filter(|path| path.is_file() && path.extension().is_some_and(|ext| ext == "yaml"))
        .collect();
    files.sort();
    Ok(files)
}

fn stem(path: &Path) -> String {
    path.file_stem()
        .map(|s| s.to_string_lossy().into_owned())
        .unwrap_or_default()
}

fn read_text(path: &Path) -> Result<String, String> {
    std::fs::read_to_string(path).map_err(|e| format!("{}: {e}", path.display()))
}

/// `tick` まで進める。終えた後は刻みが進まないので、そこで止める
fn advance(sim: &mut Sim, tick: u64) -> Result<(), String> {
    while sim.tick() < tick {
        let chunk = u32::try_from(tick - sim.tick()).unwrap_or(u32::MAX);
        let before = sim.tick();
        sim.step(chunk).map_err(|e| e.to_string())?;
        sim.take_samples();
        if sim.tick() == before {
            break;
        }
    }
    Ok(())
}

/// ドットでたどる(`metrics.gas.last_paco2_dmmhg`)。無ければ無い
fn lookup<'a>(view: &'a Value, metrics: &'a Value, path: &str) -> Option<&'a Value> {
    let mut parts = path.split('.');
    let mut node = match parts.next() {
        Some("view") => view,
        Some("metrics") => metrics,
        _ => return None,
    };
    for part in parts {
        node = match node {
            Value::Array(items) => items.get(part.parse::<usize>().ok()?)?,
            Value::Object(object) => object.get(part)?,
            _ => return None,
        };
    }
    Some(node)
}

/// 期待に合うか。`[下限, 上限]`(数の値だけ。片側は null)か、値そのもの
fn matches(actual: &Value, expected: &Value) -> bool {
    if let (Some(value), Some([low, high])) = (
        actual.as_f64(),
        expected.as_array().map(Vec::as_slice).and_then(|s| {
            <&[Value; 2]>::try_from(s)
                .ok()
                .filter(|[l, h]| (l.is_number() || l.is_null()) && (h.is_number() || h.is_null()))
        }),
    ) {
        return low.as_f64().is_none_or(|low| value >= low)
            && high.as_f64().is_none_or(|high| value <= high);
    }
    match (actual.as_f64(), expected.as_f64()) {
        (Some(a), Some(e)) => a == e,
        _ => actual == expected,
    }
}

/// 1 つの run を流し、`view`(finish の前)と `metrics`(finish の後)を返す
fn play(scenario_json: &str, run: &Run) -> Result<(Value, Value), String> {
    play_with(scenario_json, run, true)
}

/// `finish` が false なら終えずに `metrics` を取る(終えたときの先読みを省く。非同調の数えだけ見るとき)
fn play_with(scenario_json: &str, run: &Run, finish: bool) -> Result<(Value, Value), String> {
    let mut sim = Sim::new(scenario_json, run.seed).map_err(|e| e.to_string())?;
    let mut previous = 0;
    for timed in &run.commands {
        if timed.at_ms < previous || timed.at_ms > run.end_ms {
            return Err(format!(
                "操作の at_ms {} が順になっていないか、end_ms より後です",
                timed.at_ms
            ));
        }
        previous = timed.at_ms;
        advance(&mut sim, timed.at_ms)?;
        sim.apply_json(&timed.command.to_string())
            .map_err(|e| format!("{} ms の操作 {}: {e}", timed.at_ms, timed.command))?;
    }
    advance(&mut sim, run.end_ms)?;
    let view = serde_json::to_value(sim.view()).map_err(|e| e.to_string())?;
    if finish && !sim.view().finished {
        sim.apply(Command::Finish {}).map_err(|e| e.to_string())?;
    }
    let metrics = serde_json::to_value(sim.metrics()).map_err(|e| e.to_string())?;
    Ok((view, metrics))
}

/// `reflects_start: true` の記録を、コアの開始時の値と照らす
fn check_reflects_start(id: &str, scenario: &Value, sim: &Sim, failures: &mut Vec<String>) {
    let records = scenario
        .pointer("/history/blood_gases")
        .and_then(Value::as_array)
        .map(Vec::as_slice)
        .unwrap_or(&[]);
    for record in records
        .iter()
        .filter(|record| record["reflects_start"] == Value::Bool(true))
    {
        let at = record["at_min"].as_i64().unwrap_or(0);
        let Some(start) = sim.debug_gas_reading() else {
            failures.push(format!(
                "{id} / reflects_start(at_min {at}): ガス交換がありません"
            ));
            continue;
        };
        let value = |key: &str| record[key].as_f64().unwrap_or(f64::NAN);
        let checks = [
            (
                "PaCO2",
                value("paco2_dmmhg") / 10.0,
                start.paco2_mmhg,
                3.0,
                "± 3 mmHg",
            ),
            ("pH", value("ph_milli") / 1000.0, start.ph, 0.03, "± 0.03"),
            (
                "PaO2",
                value("pao2_dmmhg") / 10.0,
                start.pao2_mmhg,
                start.pao2_mmhg * 0.1,
                "± 10 %",
            ),
        ];
        for (name, recorded, core, tolerance, text) in checks {
            // NaN(値が無い)も外れにする
            if (recorded - core).abs() <= tolerance {
                continue;
            }
            failures.push(format!(
                "{id} / reflects_start(at_min {at}) / {name}: 実際(コアの開始時){core:.3}、期待(記録){recorded}({text})"
            ));
        }
    }
}

/// 1 つの症例を検査する。読めた症例の JSON を返す(リプレイに使う)
fn check_scenario(path: &Path, first_release: bool, failures: &mut Vec<String>) -> Option<String> {
    let name = stem(path);
    let file = format!("{name}.yaml");
    let scenario: Value = match read_text(path)
        .and_then(|text| serde_saphyr::from_str(&text).map_err(|e| e.to_string()))
    {
        Ok(scenario) => scenario,
        Err(e) => {
            failures.push(format!("{file}: YAML が読めません: {e}"));
            return None;
        }
    };
    let id = scenario["id"].as_str().unwrap_or("").to_string();
    if id != name {
        failures.push(format!("{file}: id({id})がファイル名と違います"));
    }
    let errors = schema_errors(&scenario);
    if !errors.is_empty() {
        failures.push(format!(
            "{file}: スキーマに合いません: {}",
            errors.join(" / ")
        ));
    }
    if scenario["kind"] == "drill"
        && scenario["questions"]
            .as_array()
            .is_none_or(|questions| questions.is_empty())
    {
        failures.push(format!("{file}: 基礎の課題(kind: drill)に問いがありません"));
    }
    if first_release {
        failures.extend(first_release_violations(&file, &scenario));
    }
    failures.extend(same_site_violations(&file, &scenario));
    let json = scenario.to_string();
    let sim = match Sim::new(&json, 1) {
        Ok(sim) => sim,
        Err(e) => {
            failures.push(format!("{file}: コアで読めません: {e}"));
            return None;
        }
    };
    check_reflects_start(&name, &scenario, &sim, failures);
    Some(json)
}

/// 問 3 で「ある」とみなす数: 3 回以上、かつ (機械の呼吸 + 無効な吸気努力) の 5 % 以上
const ASYNC_PRESENT_MIN: u64 = 3;
const ASYNC_PRESENT_PERMIL: u64 = 50;
/// 正解に書かない種類が「目立つ」とみなす数: 5 回以上、かつ同じ分母の 20 % 以上
/// (2026-12-16: 呼吸ごとのゆらぎで偶然起きる程度の非同調は問わない。採点の非同調指数の目標を 20 % に緩めたのに合わせた)
const ASYNC_PROMINENT_MIN: u64 = 5;
const ASYNC_PROMINENT_PERMIL: u64 = 200;
/// 問 3 の検査で流す seed の数(何もしない run の seed から +0, +1, +2)
const ASYNC_EXTRA_SEEDS: u64 = 3;
/// 問 3 の種類と、指標 `metrics.sync` の項目
const ASYNC_KINDS: [(&str, &str); 6] = [
    ("ineffective_effort", "ineffective_efforts"),
    ("double_trigger", "double_triggers"),
    ("auto_trigger", "auto_triggers"),
    ("early_cycle", "early_cycles"),
    ("late_cycle", "late_cycles"),
    ("flow_starvation", "flow_starvations"),
];

/// 何もしない run の非同調の数えと、症例の問 3 の正解を照らす
fn check_asynchrony_answer(
    id: &str,
    scenario: &Value,
    metrics: &Value,
    failures: &mut Vec<String>,
) {
    let Some(answer) = scenario
        .pointer("/debrief/findings/asynchrony")
        .and_then(Value::as_array)
    else {
        return;
    };
    let answer: Vec<&str> = answer.iter().filter_map(Value::as_str).collect();
    let sync = &metrics["sync"];
    let count = |key: &str| sync[key].as_u64().unwrap_or(0);
    let denominator = count("machine_breaths") + count("ineffective_efforts");
    let over = |n: u64, min: u64, permil: u64| n >= min && n * 1000 >= denominator * permil;
    for (kind, key) in ASYNC_KINDS {
        let n = count(key);
        if answer.contains(&kind) {
            if !over(n, ASYNC_PRESENT_MIN, ASYNC_PRESENT_PERMIL) {
                failures.push(format!(
                    "{id} / 問 3: 正解の {kind} を、何もしない run でコアがほとんど数えていません({n} 回・分母 {denominator})"
                ));
            }
        } else if over(n, ASYNC_PROMINENT_MIN, ASYNC_PROMINENT_PERMIL) {
            failures.push(format!(
                "{id} / 問 3: 何もしない run でコアが {kind} を {n} 回数えています(分母 {denominator})が、正解にありません"
            ));
        }
    }
}

/// rubric の目標と指標の対応(docs/models/ventilator.md「rubric の形」)。
/// (目標の名前, 指標のパス, 形)。形は範囲・上限・下限
const RUBRIC_TARGETS: [(&str, &str, Bound); 16] = [
    (
        "vt_per_pbw_dmlpkg",
        "protection.last.vt_per_pbw_dmlpkg",
        Bound::Range,
    ),
    (
        "total_peep_ccm",
        "protection.last.total_peep_ccm",
        Bound::Range,
    ),
    ("ph_milli", "gas.settled_ph_milli", Bound::Range),
    ("paco2_dmmhg", "gas.settled_paco2_dmmhg", Bound::Range),
    ("pao2_dmmhg", "gas.last_pao2_dmmhg", Bound::Range),
    ("spo2_permil", "gas.settled_spo2_permil", Bound::Range),
    ("aprv_release_end_pct", "aprv_release_end_pct", Bound::Range),
    ("plateau_max_ccm", "protection.last.plateau_ccm", Bound::Max),
    ("driving_max_ccm", "protection.last.driving_ccm", Bound::Max),
    (
        "intrinsic_peep_max_ccm",
        "protection.last.intrinsic_peep_ccm",
        Bound::Max,
    ),
    ("peak_max_ccm", "protection.last.peak_ccm", Bound::Max),
    ("fio2_max_pct", "gas.last_fio2_pct", Bound::Max),
    ("map_min_mmhg", "gas.last_map_mmhg", Bound::Min),
    (
        "sync_index_max_permil",
        "sync.last_index_permil",
        Bound::Max,
    ),
    (
        "nppv_patient_leak_max_mlpm",
        "nppv_patient_leak_mlpm",
        Bound::Max,
    ),
    ("rsbi_max", "rsbi", Bound::Max),
];

#[derive(Clone, Copy)]
enum Bound {
    Range,
    Max,
    Min,
}

/// rubric の目標のうち、指標が満たさないもの(1 件 1 行)。指標が無い(null)ものも満たさない
fn rubric_misses(scenario: &Value, metrics: &Value) -> Vec<String> {
    let Some(targets) = scenario
        .pointer("/rubric/targets")
        .and_then(Value::as_object)
    else {
        return Vec::new();
    };
    let mut misses = Vec::new();
    for (name, target) in targets {
        let Some((_, path, bound)) = RUBRIC_TARGETS.iter().find(|(key, _, _)| key == name) else {
            misses.push(format!("{name}: 指標との対応がありません"));
            continue;
        };
        let actual =
            lookup(&Value::Null, metrics, &format!("metrics.{path}")).and_then(Value::as_f64);
        let ok = actual.is_some_and(|value| match bound {
            Bound::Range => matches(&Value::from(value), target),
            Bound::Max => target.as_f64().is_some_and(|limit| value <= limit),
            Bound::Min => target.as_f64().is_some_and(|limit| value >= limit),
        });
        if !ok {
            let actual = actual.map_or("(無い)".to_string(), |value| value.to_string());
            misses.push(format!(
                "{name}(metrics.{path}): 実際 {actual}、目標 {target}"
            ));
        }
    }
    misses
}

/// 模範の run は rubric の目標を全部満たし、何もしない run は 1 つ以上満たさない
fn check_rubric(
    id: &str,
    run: &str,
    scenario: &Value,
    metrics: &Value,
    failures: &mut Vec<String>,
) {
    let misses = rubric_misses(scenario, metrics);
    match run {
        "model" => failures.extend(
            misses
                .into_iter()
                .map(|miss| format!("{id} / run \"model\" / rubric: {miss}")),
        ),
        "untreated" if misses.is_empty() => failures.push(format!(
            "{id} / run \"untreated\" / rubric: 何もしないのに目標を全部満たします"
        )),
        _ => {}
    }
}

/// リプレイのファイルの run を全部流して照らす
fn check_replay(
    path: &Path,
    id: &str,
    scenario_json: &str,
    first_release: bool,
    failures: &mut Vec<String>,
) {
    let file: ReplayFile = match read_text(path)
        .and_then(|text| serde_saphyr::from_str(&text).map_err(|e| e.to_string()))
    {
        Ok(file) => file,
        Err(e) => {
            failures.push(format!("replays/{id}.yaml: 読めません: {e}"));
            return;
        }
    };
    let scenario: Value = serde_json::from_str(scenario_json).unwrap_or(Value::Null);
    for run in &file.runs {
        if first_release {
            for timed in &run.commands {
                let kind = timed.command["type"].as_str().unwrap_or("");
                if FIRST_RELEASE_EXCLUDED_COMMANDS.contains(&kind) {
                    failures.push(format!(
                        "{id} / run \"{}\": 最初の版では操作 {kind} を使いません({} ms)",
                        run.name, timed.at_ms
                    ));
                }
            }
        }
        let (view, metrics) = match play(scenario_json, run) {
            Ok(result) => result,
            Err(e) => {
                failures.push(format!("{id} / run \"{}\": {e}", run.name));
                continue;
            }
        };
        check_rubric(id, &run.name, &scenario, &metrics, failures);
        if run.name == "untreated" {
            check_asynchrony_answer(
                &format!("{id}(seed {})", run.seed),
                &scenario,
                &metrics,
                failures,
            );
            // 乱数で数えが閾値をまたがないよう、seed を変えても確かめる
            for offset in 1..ASYNC_EXTRA_SEEDS {
                let other = Run {
                    seed: run.seed + offset,
                    ..run.clone()
                };
                match play_with(scenario_json, &other, false) {
                    Ok((_, metrics)) => check_asynchrony_answer(
                        &format!("{id}(seed {})", other.seed),
                        &scenario,
                        &metrics,
                        failures,
                    ),
                    Err(e) => failures.push(format!(
                        "{id} / run \"untreated\"(seed {}): {e}",
                        other.seed
                    )),
                }
            }
        }
        for (path, expected) in &run.expect {
            if !(path.starts_with("metrics.") || path.starts_with("view.")) {
                failures.push(format!(
                    "{id} / run \"{}\" / {path}: パスは metrics. か view. で始めます",
                    run.name
                ));
                continue;
            }
            let actual = lookup(&view, &metrics, path);
            if actual.is_some_and(|actual| matches(actual, expected)) {
                continue;
            }
            let actual = actual.map_or("(無い)".to_string(), Value::to_string);
            failures.push(format!(
                "{id} / run \"{}\" / {path}: 実際 {actual}、期待 {expected}",
                run.name
            ));
        }
    }
}

/// 症例のフォルダを検査する。通れば検査した症例の数、だめなら失敗の行(1 件 1 行)。
/// `first_release` は最初の版の範囲(使わない出来事・テスト肺・操作)も検査する
fn check_dir(dir: &Path, first_release: bool) -> Result<usize, Vec<String>> {
    let mut failures = Vec::new();
    let mut scenarios = BTreeMap::new();
    match yaml_files(dir) {
        Ok(files) => {
            for path in files {
                if let Some(json) = check_scenario(&path, first_release, &mut failures) {
                    scenarios.insert(stem(&path), json);
                } else {
                    // 読めなかった症例も、リプレイの「症例が無い」には数えない
                    scenarios.insert(stem(&path), String::new());
                }
            }
        }
        Err(e) => failures.push(e),
    }
    let count = scenarios.len();
    match yaml_files(&dir.join("replays")) {
        Ok(files) => {
            // リプレイは症例ごとに並列に流す(終えたときの先読みが重いため)。失敗の順はファイルの順のまま
            let results: Vec<Vec<String>> = std::thread::scope(|scope| {
                let handles: Vec<_> = files
                    .iter()
                    .map(|path| {
                        let id = stem(path);
                        let json = scenarios.get(&id).cloned();
                        scope.spawn(move || {
                            let mut found = Vec::new();
                            match json {
                                None => found.push(format!(
                                    "replays/{id}.yaml: 症例 {id}.yaml がありません"
                                )),
                                // 症例が読めなかった(失敗は出してある)
                                Some(json) if json.is_empty() => {}
                                Some(json) => {
                                    check_replay(path, &id, &json, first_release, &mut found)
                                }
                            }
                            found
                        })
                    })
                    .collect();
                handles
                    .into_iter()
                    .map(|handle| {
                        handle.join().unwrap_or_else(|_| {
                            vec!["リプレイの検査のスレッドが止まりました".to_string()]
                        })
                    })
                    .collect()
            });
            failures.extend(results.into_iter().flatten());
        }
        Err(e) => failures.push(e),
    }
    if failures.is_empty() {
        Ok(count)
    } else {
        Err(failures)
    }
}

/// 本物の症例(`scenarios/ventilator/`)。まだ 1 本も無ければ「0 本」で通る
#[test]
fn ventilator_scenarios() {
    let dir = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../scenarios/ventilator");
    match check_dir(&dir, true) {
        Ok(count) => println!("scenarios/ventilator: {count} 本を検査した"),
        Err(failures) => panic!(
            "scenarios/ventilator の検査に {} 件の失敗:\n{}",
            failures.len(),
            failures.join("\n")
        ),
    }
}

// ---- 仮のフォルダでの確かめ ----

fn fixture_dir(name: &str) -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("tests/fixtures/scenario-dir")
        .join(name)
}

/// 仮のフォルダを作る(`tests/fixtures/scenario-dir/pass` を写し、`edit` で書き換える)
fn scratch(name: &str, edit: impl FnOnce(&Path)) -> PathBuf {
    let dir = Path::new(env!("CARGO_TARGET_TMPDIR"))
        .join("scenario-dir")
        .join(name);
    if dir.exists() {
        std::fs::remove_dir_all(&dir).expect("消せない");
    }
    std::fs::create_dir_all(dir.join("replays")).expect("作れない");
    let pass = fixture_dir("pass");
    for sub in ["", "replays"] {
        for path in yaml_files(&pass.join(sub)).expect("読めない") {
            let target = dir.join(sub).join(path.file_name().expect("名前"));
            std::fs::copy(&path, target).expect("写せない");
        }
    }
    edit(&dir);
    dir
}

fn replace_in(path: &Path, from: &str, to: &str) {
    let text = std::fs::read_to_string(path).expect("読めない");
    assert!(text.contains(from), "{}: {from} が無い", path.display());
    std::fs::write(path, text.replacen(from, to, 1)).expect("書けない");
}

fn failures_of(dir: &Path) -> Vec<String> {
    let failures = check_dir(dir, false).expect_err("失敗するはず");
    println!("{}", failures.join("\n"));
    failures
}

#[test]
fn pass_dir_passes() {
    assert_eq!(check_dir(&fixture_dir("pass"), false), Ok(2));
}

#[test]
fn empty_dir_passes_with_zero() {
    let dir = scratch("empty", |dir| {
        for path in yaml_files(dir)
            .expect("読めない")
            .into_iter()
            .chain(yaml_files(&dir.join("replays")).expect("読めない"))
        {
            std::fs::remove_file(path).expect("消せない");
        }
    });
    assert_eq!(check_dir(&dir, true), Ok(0));
    // フォルダそのものが無くても 0 本
    assert_eq!(check_dir(&dir.join("missing"), true), Ok(0));
}

#[test]
fn replay_without_scenario_fails() {
    let dir = scratch("orphan", |dir| {
        std::fs::rename(dir.join("vt-901.yaml"), dir.join("vt-901.yaml.bak")).expect("移せない");
    });
    let failures = failures_of(&dir);
    assert_eq!(
        failures,
        vec!["replays/vt-901.yaml: 症例 vt-901.yaml がありません".to_string()]
    );
}

#[test]
fn id_mismatch_fails() {
    let dir = scratch("id-mismatch", |dir| {
        std::fs::copy(dir.join("vt-901.yaml"), dir.join("vt-902.yaml")).expect("写せない");
    });
    let failures = failures_of(&dir);
    assert_eq!(
        failures,
        vec!["vt-902.yaml: id(vt-901)がファイル名と違います".to_string()]
    );
}

#[test]
fn missed_expectation_fails() {
    let dir = scratch("expect-miss", |dir| {
        replace_in(
            &dir.join("replays/vt-901.yaml"),
            "metrics.gas.last_paco2_dmmhg: [310, 340]",
            "metrics.gas.last_paco2_dmmhg: [400, 450]",
        );
        replace_in(
            &dir.join("replays/vt-901.yaml"),
            "metrics.incidents.reports.0.correct: true",
            "metrics.incidents.reports.1.correct: true",
        );
    });
    let failures = failures_of(&dir);
    assert_eq!(failures.len(), 2, "{failures:?}");
    assert!(
        failures[0].starts_with(
            "vt-901 / run \"気胸の前は落ち着いている\" / metrics.gas.last_paco2_dmmhg: 実際 3"
        ) && failures[0].ends_with("、期待 [400,450]"),
        "{}",
        failures[0]
    );
    assert_eq!(
        failures[1],
        "vt-901 / run \"聴診して右の緊張性気胸を報告する\" / metrics.incidents.reports.1.correct: 実際 (無い)、期待 true"
    );
}

#[test]
fn rejected_command_fails() {
    let dir = scratch("bad-command", |dir| {
        replace_in(
            &dir.join("replays/vt-901.yaml"),
            "{ type: examine, exam: auscultation }",
            "{ type: occlude_y, occluded: true }",
        );
    });
    let failures = failures_of(&dir);
    assert_eq!(failures.len(), 1, "{failures:?}");
    assert!(
        failures[0]
            .starts_with("vt-901 / run \"聴診して右の緊張性気胸を報告する\": 120000 ms の操作"),
        "{}",
        failures[0]
    );
}

#[test]
fn reflects_start_mismatch_fails() {
    let dir = scratch("reflects-miss", |dir| {
        replace_in(
            &dir.join("vt-901.yaml"),
            "paco2_dmmhg: 324,",
            "paco2_dmmhg: 400,",
        );
    });
    let failures = failures_of(&dir);
    assert_eq!(failures.len(), 1, "{failures:?}");
    assert!(
        failures[0]
            .starts_with("vt-901 / reflects_start(at_min -15) / PaCO2: 実際(コアの開始時)32.")
            && failures[0].ends_with("、期待(記録)40(± 3 mmHg)"),
        "{}",
        failures[0]
    );
}

#[test]
fn drill_without_questions_fails() {
    let dir = scratch("drill-no-questions", |dir| {
        let path = dir.join("vd-901.yaml");
        let text = std::fs::read_to_string(&path).expect("読めない");
        let start = text.find("questions:").expect("問い");
        let end = text.find("rubric:").expect("rubric");
        std::fs::write(&path, format!("{}{}", &text[..start], &text[end..])).expect("書けない");
    });
    let failures = failures_of(&dir);
    assert!(
        failures.contains(&"vd-901.yaml: 基礎の課題(kind: drill)に問いがありません".to_string()),
        "{failures:?}"
    );
}

#[test]
fn unreadable_scenario_fails() {
    let dir = scratch("unreadable", |dir| {
        replace_in(
            &dir.join("vd-901.yaml"),
            "height_cm: 160",
            "height_cm: 9999",
        );
    });
    let failures = failures_of(&dir);
    assert!(
        failures
            .iter()
            .any(|line| line.starts_with("vd-901.yaml: コアで読めません")),
        "{failures:?}"
    );
}

/// 期待の照らし方: 範囲(片側 null)・値そのもの・数の型の違い
#[test]
fn same_site_events_are_rejected() {
    let scenario = serde_json::json!({ "events": [
        { "id": "m1", "change": { "type": "mask_leak", "k_clpm": 2000 } },
        { "id": "w1", "change": { "type": "circuit_water", "site": "exp_limb" } },
        { "id": "w2", "change": { "type": "circuit_water", "site": "insp_limb" } },
        { "id": "s1", "change": { "type": "secretions" } },
        { "id": "s2", "change": { "type": "secretions" } },
    ] });
    assert!(same_site_violations("vt-x.yaml", &scenario).is_empty());
    let scenario = serde_json::json!({ "events": [
        { "id": "m1", "change": { "type": "mask_leak", "k_clpm": 2000 } },
        { "id": "m2", "change": { "type": "mask_leak", "k_clpm": 1500 } },
    ] });
    let violations = same_site_violations("vt-x.yaml", &scenario);
    assert_eq!(violations.len(), 1, "{violations:?}");
    assert!(violations[0].contains("m1 と m2"));
}

#[test]
fn rubric_targets_are_checked() {
    let scenario = serde_json::json!({ "rubric": { "targets": {
        "ph_milli": [7300, 7450],
        "plateau_max_ccm": 3000,
        "map_min_mmhg": 65,
    } } });
    let metrics = |ph: i64, plateau: i64, map: i64| {
        serde_json::json!({
            "gas": { "settled_ph_milli": ph, "last_map_mmhg": map },
            "protection": { "last": { "plateau_ccm": plateau } },
        })
    };
    assert!(rubric_misses(&scenario, &metrics(7400, 2800, 70)).is_empty());
    let misses = rubric_misses(&scenario, &metrics(7500, 3100, 60));
    assert_eq!(misses.len(), 3, "{misses:?}");
    // 指標が無い・対応の無い目標も満たさない
    let unknown = serde_json::json!({ "rubric": { "targets": { "nonexistent": 1, "ph_milli": [7300, 7450] } } });
    assert_eq!(rubric_misses(&unknown, &serde_json::json!({})).len(), 2);
    // 何もしない run が全部満たしたら失敗・模範は満たさない目標ごとに失敗
    let mut failures = Vec::new();
    check_rubric(
        "vt-x",
        "untreated",
        &scenario,
        &metrics(7400, 2800, 70),
        &mut failures,
    );
    check_rubric(
        "vt-x",
        "model",
        &scenario,
        &metrics(7500, 2800, 70),
        &mut failures,
    );
    check_rubric(
        "vt-x",
        "common_error",
        &scenario,
        &metrics(7500, 2800, 70),
        &mut failures,
    );
    assert_eq!(failures.len(), 2, "{failures:?}");
}

#[test]
fn asynchrony_answer_matches_counts() {
    let scenario =
        serde_json::json!({ "debrief": { "findings": { "asynchrony": ["ineffective_effort"] } } });
    let metrics = |ineffective: u64, late: u64| serde_json::json!({ "sync": { "machine_breaths": 100, "ineffective_efforts": ineffective, "late_cycles": late } });
    let failures_for = |metrics: &Value| {
        let mut failures = Vec::new();
        check_asynchrony_answer("vt-x", &scenario, metrics, &mut failures);
        failures
    };
    // 正解どおり(無効な吸気努力が目立ち、ほかは少ない)
    assert!(failures_for(&metrics(20, 4)).is_empty());
    // 正解の種類を数えていない(3 回未満)
    let failures = failures_for(&metrics(2, 0));
    assert_eq!(failures.len(), 1, "{failures:?}");
    assert!(failures[0].contains("ineffective_effort"));
    // 正解に無い種類が目立つ(30 回 ≥ 分母 120 の 20 %)。12 回(10 %)は目立たない
    assert!(failures_for(&metrics(20, 12)).is_empty());
    let failures = failures_for(&metrics(20, 30));
    assert_eq!(failures.len(), 1, "{failures:?}");
    assert!(failures[0].contains("late_cycle"));
    // none は全部が目立たないこと
    let none = serde_json::json!({ "debrief": { "findings": { "asynchrony": ["none"] } } });
    let mut failures = Vec::new();
    check_asynchrony_answer("vt-x", &none, &metrics(30, 0), &mut failures);
    assert_eq!(failures.len(), 1, "{failures:?}");
}

#[test]
fn expectation_matching() {
    use serde_json::json;
    assert!(matches(&json!(5), &json!([1, 10])));
    assert!(matches(&json!(10), &json!([1, 10])));
    assert!(!matches(&json!(11), &json!([1, 10])));
    assert!(matches(&json!(11), &json!([1, null])));
    assert!(matches(&json!(-3), &json!([null, 0])));
    assert!(matches(&json!(3.0), &json!(3)));
    assert!(matches(&json!(true), &json!(true)));
    assert!(matches(&json!(null), &json!(null)));
    assert!(!matches(&json!(null), &json!([1, 10])));
    assert!(matches(&json!([]), &json!([])));
    assert!(matches(&json!(["paw_high"]), &json!(["paw_high"])));
    assert!(matches(&json!("VCV"), &json!("VCV")));
}

/// 最初の版の範囲: 仮のフォルダ(緊張性気胸・聴診・報告を使う)は、最初の版の検査では落ちる
#[test]
fn first_release_rules() {
    let failures = check_dir(&fixture_dir("pass"), true).expect_err("落ちるはず");
    println!("{}", failures.join("\n"));
    assert_eq!(
        failures,
        vec![
            "vt-901.yaml: 最初の版では出来事 tension_pneumothorax を使いません(events の px)".to_string(),
            "vt-901 / run \"聴診して右の緊張性気胸を報告する\": 最初の版では操作 examine を使いません(120000 ms)".to_string(),
            "vt-901 / run \"聴診して右の緊張性気胸を報告する\": 最初の版では操作 report を使いません(150000 ms)".to_string(),
        ]
    );
    // 出来事・テスト肺・操作の全部の種類
    use serde_json::json;
    for kind in FIRST_RELEASE_EXCLUDED_EVENTS {
        let scenario = json!({ "events": [{ "id": "e", "change": { "type": kind } }] });
        assert_eq!(
            first_release_violations("x.yaml", &scenario).len(),
            1,
            "{kind}"
        );
    }
    let allowed = json!({ "patient": { "kind": "human" }, "events": [{ "id": "e", "change": { "type": "bronchospasm" } }] });
    assert!(first_release_violations("x.yaml", &allowed).is_empty());
    let test_lung = json!({ "patient": { "kind": "test_lung" } });
    assert_eq!(
        first_release_violations("x.yaml", &test_lung),
        vec!["x.yaml: 最初の版ではテスト肺(patient.kind: test_lung)の症例を使いません".to_string()]
    );
    let dir = scratch("first-release-commands", |dir| {
        let replay = dir.join("replays/vd-901.yaml");
        let mut text = String::from(
            "runs:\n  - name: 使わない操作\n    seed: 1\n    end_ms: 1000\n    commands:\n",
        );
        for kind in FIRST_RELEASE_EXCLUDED_COMMANDS {
            text.push_str(&format!(
                "      - {{ at_ms: 0, command: {{ type: {kind} }} }}\n"
            ));
        }
        std::fs::write(replay, text).expect("書けない");
    });
    let failures = check_dir(&dir, true).expect_err("落ちるはず");
    for kind in FIRST_RELEASE_EXCLUDED_COMMANDS {
        assert!(
            failures.iter().any(|line| line
                .starts_with("vd-901 / run \"使わない操作\": 最初の版では操作 ")
                && line.contains(&format!("操作 {kind} を"))),
            "{kind}: {failures:?}"
        );
    }
}
