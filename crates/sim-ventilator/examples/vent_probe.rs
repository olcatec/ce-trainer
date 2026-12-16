//! 症例を書く人の道具: 症例(YAML)をコアで流し、主な値を表で見る。
//!
//! ```text
//! cargo run -p sim-ventilator --release --example vent_probe -- <症例の YAML> [オプション]
//! ```
//!
//! オプション:
//!
//! - `--minutes N`: N 分まで進める(小数も可。既定 5)。0 なら開始の行だけ出す
//! - `--every-s S`: S 秒ごとに 1 行出す(既定 30)。行は 0 秒(開始)から
//! - `--commands <ファイル>`: 途中で送る操作(YAML か JSON)。形は `scenarios/ventilator/replays/<id>.yaml` の
//!   `commands` と同じ: `[{ at_ms: 120000, command: { type: set_settings, peep_ccm: 1000 } }, …]`
//!   (`{ commands: [...] }` の形でもよい)。`command` はコアの操作の JSON と同じ形
//! - `--override <JSON か YAML、またはそのファイル>`: 症例の一部を上書きして流す(JSON Merge Patch と同じ: オブジェクトは
//!   項目ごとに混ぜ、ほかは置き換え、`null` は消す)。例: 前の血液ガスの時点の設定で流して、その時点の値を作る
//!   `--override '{"machine":{"settings":{"peep_ccm":800,"fio2_pct":60}}}'`
//! - `--seed N`: 乱数の種(既定 1)
//! - `--abg-at-start`: 開始時点の血液ガスに当たる値を、`history.blood_gases` に貼れる YAML の 1 行で出す
//!   (`at_min` は仮の値なので直す。`reflects_start: true` を付けて出す。開始時点を表さない記録なら消す)。
//!   `--minutes` を書かなければ、この 1 行だけ出して終わる
//! - `--metrics`: 終わりに、終えた後(`finish` を送った後)の指標の JSON を出す
//! - `--no-holds`: プラトー圧・内因性 PEEP を測らない(既定は、行ごとにコアの写しで吸気・呼気ホールドをして測る。
//!   本体の流れには触らない。弁が閉じてから約 1 秒で離す)
//!
//! 表の列(単位は画面と同じ。測れない・無い値は `-`):
//!
//! | 列 | 中身 |
//! | -- | -- |
//! | t | 時刻(秒) |
//! | Ppk | 最後の呼吸のピーク圧(cmH2O) |
//! | Ppl | プラトー圧(写しでの吸気ホールドの値。`?` は圧が安定しない印) |
//! | PEEP | 最後の呼吸の PEEP(測定値) |
//! | PEEPi | 内因性 PEEP(写しでの呼気ホールドの値) |
//! | VTe | 最後の呼吸の呼気の 1 回換気量(mL) |
//! | RR | 呼吸回数(総数。/分) |
//! | MV | 分時換気量(L/min) |
//! | PaCO2・PaO2 | mmHg |
//! | SpO2 | % |
//! | pH・HCO3 | HCO3 は mmol/L |
//! | EtCO2 | mmHg |
//! | MAP | 平均血圧(mmHg) |
//! | Qs | シャント(%) |
//! | 非同調 | 非同調の数の合計(無効な吸気努力・ダブル・オート・早い・遅い・流量不足。開始からの累計) |
//! | アラーム | 鳴っているアラーム(優先度の高い順) |
//!
//! 例:
//!
//! ```text
//! # 開始の状態を見る(reflects_start の記録を作る)
//! cargo run -p sim-ventilator --release --example vent_probe -- scenarios/ventilator/vt-001.yaml --abg-at-start
//! # 2 分で PEEP を上げて 10 分流し、終えた後の指標も見る
//! cargo run -p sim-ventilator --release --example vent_probe -- scenarios/ventilator/vt-001.yaml \
//!   --commands cmds.yaml --minutes 10 --every-s 60 --metrics
//! ```
//!
//! 血液ガスの値はコアの連続量(`debug_gas_reading`)から出す。採血(`draw_abg`)の結果と同じ式。

use std::process::ExitCode;

use serde_json::{Map, Value, json};
use sim_ventilator::records::RecordSettings;
use sim_ventilator::{Command, Sim};

/// 道具のエラー(文字列で出して終わる)
type Probe<T> = Result<T, String>;

struct Options {
    scenario_path: String,
    commands_path: Option<String>,
    override_arg: Option<String>,
    minutes: Option<f64>,
    every_s: f64,
    seed: u64,
    abg_at_start: bool,
    metrics: bool,
    holds: bool,
}

fn parse_options() -> Probe<Options> {
    let mut args = std::env::args().skip(1);
    let mut options = Options {
        scenario_path: String::new(),
        commands_path: None,
        override_arg: None,
        minutes: None,
        every_s: 30.0,
        seed: 1,
        abg_at_start: false,
        metrics: false,
        holds: true,
    };
    let value_of = |args: &mut std::iter::Skip<std::env::Args>, name: &str| {
        args.next()
            .ok_or_else(|| format!("{name} の値がありません"))
    };
    while let Some(arg) = args.next() {
        match arg.as_str() {
            "--commands" => options.commands_path = Some(value_of(&mut args, &arg)?),
            "--override" => options.override_arg = Some(value_of(&mut args, &arg)?),
            "--minutes" => options.minutes = Some(parse_number(&value_of(&mut args, &arg)?, &arg)?),
            "--every-s" => options.every_s = parse_number(&value_of(&mut args, &arg)?, &arg)?,
            "--seed" => {
                let text = value_of(&mut args, &arg)?;
                options.seed = text
                    .parse()
                    .map_err(|_| format!("--seed は 0 以上の整数です: {text}"))?;
            }
            "--abg-at-start" => options.abg_at_start = true,
            "--metrics" => options.metrics = true,
            "--no-holds" => options.holds = false,
            "-h" | "--help" => {
                return Err(
                    "使い方は examples/vent_probe.rs の先頭のコメントを見てください".into(),
                );
            }
            other if other.starts_with("--") => return Err(format!("知らないオプション: {other}")),
            other => {
                if !options.scenario_path.is_empty() {
                    return Err(format!("症例のファイルは 1 つだけです: {other}"));
                }
                options.scenario_path = other.to_string();
            }
        }
    }
    if options.scenario_path.is_empty() {
        return Err("症例の YAML を渡してください(使い方は examples/vent_probe.rs の先頭)".into());
    }
    if options.every_s <= 0.0 {
        return Err("--every-s は 0 より大きくしてください".into());
    }
    Ok(options)
}

fn parse_number(text: &str, name: &str) -> Probe<f64> {
    match text.parse::<f64>() {
        Ok(value) if value.is_finite() && value >= 0.0 => Ok(value),
        _ => Err(format!("{name} は 0 以上の数です: {text}")),
    }
}

/// YAML(JSON も YAML として読める)を読む
fn read_yaml(path: &str) -> Probe<Value> {
    let text = std::fs::read_to_string(path).map_err(|e| format!("{path}: {e}"))?;
    serde_saphyr::from_str(&text).map_err(|e| format!("{path}: {e}"))
}

/// JSON Merge Patch(RFC 7396)と同じ上書き
fn merge(target: &mut Value, patch: &Value) {
    let Value::Object(patch) = patch else {
        *target = patch.clone();
        return;
    };
    if !target.is_object() {
        *target = Value::Object(Map::new());
    }
    if let Value::Object(target) = target {
        for (key, value) in patch {
            if value.is_null() {
                target.remove(key);
            } else {
                merge(target.entry(key.clone()).or_insert(Value::Null), value);
            }
        }
    }
}

/// 途中で送る操作(時刻 ms・操作の JSON)
fn read_commands(path: &str) -> Probe<Vec<(u64, Value)>> {
    let value = read_yaml(path)?;
    let list = match &value {
        Value::Array(list) => list.clone(),
        Value::Object(object) => match object.get("commands") {
            Some(Value::Array(list)) => list.clone(),
            _ => return Err(format!("{path}: commands の配列がありません")),
        },
        _ => return Err(format!("{path}: 操作の配列ではありません")),
    };
    let mut commands = Vec::new();
    for (index, item) in list.iter().enumerate() {
        let at_ms = item
            .get("at_ms")
            .and_then(Value::as_u64)
            .ok_or_else(|| format!("{path}: {index} 番目に at_ms(0 以上の整数)がありません"))?;
        let command = item
            .get("command")
            .cloned()
            .ok_or_else(|| format!("{path}: {index} 番目に command がありません"))?;
        commands.push((at_ms, command));
    }
    commands.sort_by_key(|(at_ms, _)| *at_ms);
    Ok(commands)
}

/// `tick` まで進める(終えた後は進まないので、そこで止める)
fn advance(sim: &mut Sim, tick: u64) -> Probe<()> {
    while sim.tick() < tick {
        let chunk = u32::try_from(tick - sim.tick())
            .unwrap_or(u32::MAX)
            .min(60_000);
        let before = sim.tick();
        sim.step(chunk).map_err(|e| e.to_string())?;
        sim.take_samples();
        if sim.tick() == before {
            break;
        }
    }
    Ok(())
}

/// 写しでホールドをする時間(ms)。弁を閉じてから、この時間で離す(画面でボタンを約 1 秒押すのと同じ)
const HOLD_MS: u32 = 1_000;

/// `ms` 進め、ホールドの結果があれば返す。進めなければ(終えた後・数値の異常)`Err`
fn step_for_result(sim: &mut Sim, ms: u32, wanted: &str) -> Result<Option<Value>, ()> {
    let before = sim.tick();
    let events = sim.step(ms).map_err(|_| ())?;
    sim.take_samples();
    for event in events {
        let value = serde_json::to_value(&event).map_err(|_| ())?;
        if value["type"] == wanted {
            return Ok(Some(value["result"].clone()));
        }
    }
    if sim.tick() == before {
        return Err(());
    }
    Ok(None)
}

/// 写しでホールドをして結果を返す(本体には触らない)。測れなければ無い。
/// ボタンを押し、弁が閉じたら `HOLD_MS` で離す。弁が閉じたかは、さらに写しを作って離してみて、
/// すぐに結果が出るかで見る(待っている間に離すと取り消しになり、結果は出ない)
fn hold(sim: &Sim, command: &str) -> Option<Value> {
    let wanted = format!("{command}_result");
    let release = format!(r#"{{"type":"{command}","pressed":false}}"#);
    let mut copy = sim.clone();
    copy.apply_json(&format!(r#"{{"type":"{command}","pressed":true}}"#))
        .ok()?;
    // 次の吸気の終わり(吸気ホールド)か、次の吸気の始まり(呼気ホールド)を待つ。20 秒まで
    let mut closed = false;
    for _ in 0..2_000 {
        if let Some(result) = step_for_result(&mut copy, 10, &wanted).ok()? {
            return Some(result);
        }
        let mut trial = copy.clone();
        trial.apply_json(&release).ok()?;
        if step_for_result(&mut trial, 2, &wanted).ok()?.is_some() {
            closed = true;
            break;
        }
    }
    if !closed {
        return None;
    }
    if let Some(result) = step_for_result(&mut copy, HOLD_MS, &wanted).ok()? {
        return Some(result);
    }
    copy.apply_json(&release).ok()?;
    for _ in 0..10 {
        if let Some(result) = step_for_result(&mut copy, 10, &wanted).ok()? {
            return Some(result);
        }
    }
    None
}

fn cmh2o(ccm: Option<i64>) -> String {
    ccm.map_or("-".into(), |v| format!("{:.1}", v as f64 / 100.0))
}

fn dmm(value: Option<i64>) -> String {
    value.map_or("-".into(), |v| format!("{:.1}", v as f64 / 10.0))
}

const HEADER: [&str; 19] = [
    "t",
    "Ppk",
    "Ppl",
    "PEEP",
    "PEEPi",
    "VTe",
    "RR",
    "MV",
    "PaCO2",
    "PaO2",
    "SpO2",
    "pH",
    "HCO3",
    "EtCO2",
    "MAP",
    "Qs",
    "非同調",
    "アラーム",
    "",
];

/// 表の 1 行
fn row(sim: &Sim, holds: bool) -> Probe<Vec<String>> {
    let view = serde_json::to_value(sim.view()).map_err(|e| e.to_string())?;
    let metrics = serde_json::to_value(sim.metrics()).map_err(|e| e.to_string())?;
    let breath = &view["last_breath"];
    let int = |value: &Value| value.as_i64();
    let (pplat, peepi) = if holds && !sim.view().finished {
        let insp = hold(sim, "insp_hold");
        let exp = hold(sim, "exp_hold");
        let mark = |result: &Option<Value>, key: &str| match result {
            Some(result) => {
                let text = cmh2o(result[key].as_i64());
                if result["unstable"] == json!(true) {
                    format!("{text}?")
                } else {
                    text
                }
            }
            None => "-".into(),
        };
        (mark(&insp, "pplat_ccm"), mark(&exp, "intrinsic_peep_ccm"))
    } else {
        (
            cmh2o(int(&breath["pplat_ccm"]).or(int(&view["measured"]["pplat_ccm"]))),
            cmh2o(int(&view["measured"]["intrinsic_peep_ccm"])),
        )
    };
    let gas = sim.debug_gas_reading();
    let fixed =
        |value: Option<f64>, digits: usize| value.map_or("-".into(), |v| format!("{v:.digits$}"));
    let sync = &metrics["sync"];
    let asynchrony: u64 = [
        "ineffective_efforts",
        "double_triggers",
        "auto_triggers",
        "early_cycles",
        "late_cycles",
        "flow_starvations",
    ]
    .iter()
    .filter_map(|key| sync[*key].as_u64())
    .sum();
    let alarms: Vec<String> = view["alarms"]
        .as_array()
        .map(Vec::as_slice)
        .unwrap_or(&[])
        .iter()
        .filter_map(|alarm| alarm.as_str().map(str::to_string))
        .collect();
    Ok(vec![
        format!("{:.0}", sim.tick() as f64 / 1000.0),
        cmh2o(int(&breath["peak_ccm"])),
        pplat,
        cmh2o(int(&breath["peep_ccm"])),
        peepi,
        int(&breath["vte_ml"]).map_or("-".into(), |v| v.to_string()),
        int(&view["trend"]["rate_total_bpm"]).map_or("-".into(), |v| v.to_string()),
        fixed(
            view["trend"]["minute_volume_mlpm"]
                .as_f64()
                .map(|v| v / 1000.0),
            1,
        ),
        fixed(gas.map(|g| g.paco2_mmhg), 1),
        fixed(gas.map(|g| g.pao2_mmhg), 0),
        dmm(int(&view["monitor"]["spo2_permil"])),
        fixed(gas.map(|g| g.ph), 3),
        fixed(gas.map(|g| g.hco3_mmol), 1),
        dmm(int(&view["etco2_dmmhg"])),
        int(&view["monitor"]["map_mmhg"]).map_or("-".into(), |v| v.to_string()),
        fixed(gas.map(|g| g.shunt * 100.0), 0),
        asynchrony.to_string(),
        if alarms.is_empty() {
            "-".into()
        } else {
            alarms.join(",")
        },
        String::new(),
    ])
}

fn print_row(cells: &[String]) {
    // 最後のアラームの列は詰めない
    let widths = [5, 6, 6, 5, 6, 5, 4, 5, 6, 5, 5, 6, 5, 6, 4, 4, 6];
    let mut line = String::new();
    for (index, cell) in cells.iter().enumerate() {
        match widths.get(index) {
            Some(&width) => line.push_str(&format!("{cell:>width$} ")),
            None => line.push_str(cell),
        }
    }
    println!("{}", line.trim_end());
}

/// 開始時点の血液ガスに当たる値(`history.blood_gases` の 1 件)
fn abg_line(sim: &Sim) -> Probe<String> {
    let gas = sim
        .debug_gas_reading()
        .ok_or("ガス交換がありません(テスト肺の症例)")?;
    let view = sim.view();
    let fio2_pct = view.settings.fio2_pct;
    let round = |value: f64| value.round() as i64;
    let settings = serde_json::to_value(RecordSettings::from_settings(&view.settings))
        .map_err(|e| e.to_string())?;
    let settings: Vec<String> = settings
        .as_object()
        .map(|object| {
            object
                .iter()
                .filter(|(_, value)| !value.is_null())
                .map(|(key, value)| {
                    format!(
                        "{key}: {}",
                        value.as_str().map_or(value.to_string(), str::to_string)
                    )
                })
                .collect()
        })
        .unwrap_or_default();
    Ok(format!(
        "- {{ at_min: -5, ph_milli: {}, paco2_dmmhg: {}, pao2_dmmhg: {}, hco3_dmmol: {}, sao2_permil: {}, fio2_pct: {fio2_pct}, settings: {{ {} }}, reflects_start: true }}  # at_min は直す",
        round(gas.ph * 1000.0),
        round(gas.paco2_mmhg * 10.0),
        round(gas.pao2_mmhg * 10.0),
        round(gas.hco3_mmol * 10.0),
        round(gas.sao2 * 1000.0),
        settings.join(", "),
    ))
}

fn run(options: &Options) -> Probe<()> {
    let mut scenario = read_yaml(&options.scenario_path)?;
    if let Some(patch) = &options.override_arg {
        let patch = if std::path::Path::new(patch).is_file() {
            read_yaml(patch)?
        } else {
            serde_saphyr::from_str(patch).map_err(|e| format!("--override: {e}"))?
        };
        merge(&mut scenario, &patch);
    }
    let commands = match &options.commands_path {
        Some(path) => read_commands(path)?,
        None => Vec::new(),
    };
    let mut sim = Sim::new(&scenario.to_string(), options.seed).map_err(|e| e.to_string())?;
    if options.abg_at_start {
        println!("{}", abg_line(&sim)?);
        if options.minutes.is_none() {
            return Ok(());
        }
    }
    let end_ms = (options.minutes.unwrap_or(5.0) * 60_000.0).round() as u64;
    let every_ms = ((options.every_s * 1000.0).round() as u64).max(1);
    println!(
        "症例 {}・seed {}・{} 分まで・{} 秒ごと",
        scenario["id"].as_str().unwrap_or("?"),
        options.seed,
        end_ms as f64 / 60_000.0,
        every_ms as f64 / 1000.0
    );
    let header: Vec<String> = HEADER.iter().map(|s| s.to_string()).collect();
    print_row(&header);
    let mut pending = commands.into_iter().peekable();
    let mut next_row = 0;
    loop {
        // 次の行の時刻までに送る操作を、時刻の順に送る
        while let Some((at_ms, _)) = pending.peek() {
            if *at_ms > next_row || *at_ms > end_ms {
                break;
            }
            if let Some((at_ms, command)) = pending.next() {
                advance(&mut sim, at_ms)?;
                sim.apply_json(&command.to_string())
                    .map_err(|e| format!("{at_ms} ms の操作 {command}: {e}"))?;
                println!("  {:.1} 秒: {command}", at_ms as f64 / 1000.0);
            }
        }
        advance(&mut sim, next_row)?;
        print_row(&row(&sim, options.holds)?);
        if sim.view().finished || next_row >= end_ms {
            break;
        }
        next_row = (next_row + every_ms).min(end_ms);
    }
    if options.metrics {
        if !sim.view().finished {
            sim.apply(Command::Finish {}).map_err(|e| e.to_string())?;
        }
        let metrics = serde_json::to_string_pretty(&sim.metrics()).map_err(|e| e.to_string())?;
        println!("{metrics}");
    }
    Ok(())
}

fn main() -> ExitCode {
    match parse_options().and_then(|options| run(&options)) {
        Ok(()) => ExitCode::SUCCESS,
        Err(message) => {
            eprintln!("vent_probe: {message}");
            ExitCode::FAILURE
        }
    }
}
