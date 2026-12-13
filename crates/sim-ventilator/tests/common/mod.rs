//! テストの共通の部品。症例は `tests/fixtures/*.json`(コアが受け取る JSON の形)から読み、値を差し替えて使う。
#![allow(dead_code)]

pub mod schema;

use serde_json::Value;
use sim_ventilator::plant::Sensed;
use sim_ventilator::{Command, Event, Sim};

/// `tests/fixtures/{name}.json` を読む
pub fn fixture(name: &str) -> Value {
    let path = format!("{}/tests/fixtures/{name}.json", env!("CARGO_MANIFEST_DIR"));
    let text = std::fs::read_to_string(&path).unwrap_or_else(|e| panic!("{path}: {e}"));
    serde_json::from_str(&text).unwrap_or_else(|e| panic!("{path}: {e}"))
}

/// JSON ポインタ(`/lung/b_ml`)の場所に値を入れる。途中の節は、あるものだけを使う
pub fn set(scenario: &mut Value, pointer: &str, value: impl Into<Value>) {
    let (parent, key) = pointer.rsplit_once('/').expect("ポインタは / で始める");
    let node = if parent.is_empty() {
        scenario
    } else {
        scenario
            .pointer_mut(parent)
            .unwrap_or_else(|| panic!("{parent} が無い"))
    };
    node.as_object_mut()
        .unwrap_or_else(|| panic!("{parent} がオブジェクトではない"))
        .insert(key.to_string(), value.into());
}

/// ほぼ線形の肺の症例(`linear.json`)。呼吸器系のコンプライアンス(mL/cmH2O)と、吸気・呼気の気道抵抗(cmH2O/(L/s))を指定する。
/// 肺の曲線の幅 `d` を 400 cmH2O と大きく取り、中央(PL = c)を使うので、± 30 cmH2O でコンプライアンスの変化は 0.2 % 未満。
/// 胸壁は 1000 mL/cmH2O(エラスタンス 1)なので、肺のコンプライアンスは `1 / (1/C − 1)`、`b = 4 · d · C_L`
pub fn linear(compliance_ml: f64, r_in: f64, r_ex: f64) -> Value {
    let mut scenario = fixture("linear");
    let c_lpc = compliance_ml / 1000.0;
    let lung_lpc = 1.0 / (1.0 / c_lpc - 1.0);
    let b_ml = (4.0 * 400.0 * lung_lpc * 1000.0).round() as u64;
    set(&mut scenario, "/lung/b_ml", b_ml);
    set(
        &mut scenario,
        "/airway/rin_cres",
        (r_in * 100.0).round() as u64,
    );
    set(
        &mut scenario,
        "/airway/rex_cres",
        (r_ex * 100.0).round() as u64,
    );
    scenario
}

/// 症例に出来事を書き、解説の所見の正解を出来事に合わせる(出来事の場所と答え。読み込みの食い違いの検査を通す)。
/// 基礎の課題(`kind: drill`)は所見を書かない。答えの種類が 3 つ以上になる症例(同時に色々起こすテスト)は、
/// 所見の問いが成り立たないので、基礎の課題にする
pub fn with_events(mut scenario: Value, events: Value) -> Value {
    use sim_ventilator::findings::expected_of;
    use sim_ventilator::incident::config::EventConfig;
    let mut location = None;
    let mut problems: Vec<Value> = Vec::new();
    for event in events.as_array().map(Vec::as_slice).unwrap_or(&[]) {
        let Ok(config) = serde_json::from_value::<EventConfig>(event.clone()) else {
            continue;
        };
        if let Some((at, problem)) = expected_of(&config.change) {
            location.get_or_insert(serde_json::to_value(at).expect("JSON"));
            let problem = serde_json::to_value(problem).expect("JSON");
            if !problems.contains(&problem) {
                problems.push(problem);
            }
        }
    }
    set(&mut scenario, "/events", events);
    if scenario["kind"] == "drill" {
        return scenario;
    }
    if problems.len() > 2 {
        set(&mut scenario, "/kind", "drill");
        if let Some(debrief) = scenario["debrief"].as_object_mut() {
            debrief.remove("findings");
        }
        scenario
            .as_object_mut()
            .expect("オブジェクト")
            .remove("rubric");
        return scenario;
    }
    if let Some(location) = location {
        set(
            &mut scenario,
            "/debrief/findings",
            serde_json::json!({ "location": location, "problems": problems, "asynchrony": ["none"] }),
        );
    }
    scenario
}

/// 症例から作る。吸気努力のある症例は、駆動の入力(PaCO2d・SpO2)を症例の開始の値に固定する(`pin_drive`)。
/// 努力・トリガー・非同調のテストは、ガス交換の結果で駆動が変わらない条件(ガス交換を足す前と同じ)で確かめる。
/// ガス交換を駆動へつないだまま流すときは `sim_linked`
pub fn sim(scenario: &Value) -> Sim {
    let mut sim = sim_linked(scenario);
    if scenario.get("effort").is_some() {
        pin_drive(&mut sim, scenario);
    }
    sim
}

/// 症例から作る(ガス交換を駆動へつないだまま)。テストで作る症例も、スキーマ
/// (`scenarios/schema/ventilator.schema.json`)に合うことを確かめる(コアの型とスキーマの食い違いを見つける)
pub fn sim_linked(scenario: &Value) -> Sim {
    schema::assert_schema(scenario);
    Sim::new(&scenario.to_string(), 1).unwrap_or_else(|e| panic!("症例が読めない: {e}"))
}

/// 駆動の入力を、症例の開始の値(`drive.paco2_dmmhg`・`drive.spo2_permil`。書かなければ設定点・97 %)に固定する
pub fn pin_drive(sim: &mut Sim, scenario: &Value) {
    let read = |key: &str| {
        scenario
            .pointer(&format!("/drive/{key}"))
            .and_then(Value::as_u64)
            .map(|value| value as u32)
    };
    let paco2 = read("paco2_dmmhg").or(read("pset_dmmhg")).unwrap_or(400);
    let spo2 = read("spo2_permil").unwrap_or(970);
    sim.debug_set_drive_inputs(paco2, spo2);
}

pub fn set_settings(sim: &mut Sim, change: Value) {
    let mut command = change;
    set(&mut command, "/type", "set_settings");
    sim.apply_json(&command.to_string())
        .unwrap_or_else(|e| panic!("設定できない: {e}"));
}

pub fn finish(sim: &mut Sim) {
    sim.apply(Command::Finish {}).expect("終えられない");
}

/// 1 刻みずつ進めて、次の吸気が始まった所で止まる。途中の出来事を返す
pub fn run_to_breath_start(sim: &mut Sim) -> Vec<Event> {
    let mut events = Vec::new();
    for _ in 0..200_000 {
        let step = sim.step(1).expect("数値の異常");
        let started = step.iter().any(|e| matches!(e, Event::BreathStart { .. }));
        events.extend(step);
        if started {
            return events;
        }
    }
    panic!("吸気が始まらない");
}

/// 1 呼吸の、刻みごとの記録
pub struct Breath {
    /// 吸気が始まった刻み
    pub start_tick: u64,
    /// 刻みごとの整数の測定値(吸気の最初の刻みから)
    pub sensed: Vec<Sensed>,
    /// 刻みごとの、肺の量の合計(L)
    pub lung_l: Vec<f64>,
    /// 吸気の始まりの直前の、肺の量(L)
    pub lung_start_l: f64,
    /// 呼吸の終わりの出来事の測定値
    pub measure: sim_ventilator::machine::measure::BreathMeasure,
    pub cycled_by: sim_ventilator::machine::CycledBy,
}

impl Breath {
    pub fn py_cmh2o(&self, ms: usize) -> f64 {
        f64::from(self.sensed[ms].py_ccm) / 100.0
    }

    pub fn peak_cmh2o(&self) -> f64 {
        f64::from(self.measure.peak_ccm) / 100.0
    }

    pub fn insp_ms(&self) -> usize {
        self.measure.insp_ms as usize
    }

    /// 吸気の始まりから `ms` 刻み後の、肺の量の増え(L)
    pub fn lung_gain_l(&self, ms: usize) -> f64 {
        self.lung_l[ms - 1] - self.lung_start_l
    }
}

/// 吸気の始まりに止まっている `sim` を、次の吸気の始まりまで進めて、その 1 呼吸を記録する
pub fn record_breath(sim: &mut Sim) -> Breath {
    let start_tick = sim.tick();
    let lung_start_l = sim.debug_state().lung_volume_l();
    let mut sensed = Vec::new();
    let mut lung_l = Vec::new();
    for _ in 0..200_000 {
        let events = sim.step(1).expect("数値の異常");
        sensed.push(sim.debug_sensed());
        lung_l.push(sim.debug_state().lung_volume_l());
        for event in events {
            if let Event::BreathEnd {
                cycled_by, measure, ..
            } = event
            {
                return Breath {
                    start_tick,
                    sensed,
                    lung_l,
                    lung_start_l,
                    measure,
                    cycled_by,
                };
            }
        }
    }
    panic!("呼吸が終わらない");
}

/// 設定を変えた後などに、落ち着くまで `breaths` 呼吸を流してから、1 呼吸を記録する
pub fn settled_breath(sim: &mut Sim, breaths: usize) -> Breath {
    run_to_breath_start(sim);
    for _ in 0..breaths {
        run_to_breath_start(sim);
    }
    record_breath(sim)
}

/// 吸気努力のある症例(`effort-psv.json`: 正常肺・気道抵抗 10・努力 16 /分・Ti 1.0 秒・強さ 10 cmH2O・PSV 8)。
/// 時刻を突き合わせるテストのために、呼吸ごとのゆらぎを 0 にする
pub fn effort_steady() -> Value {
    let mut scenario = fixture("effort-psv");
    set(&mut scenario, "/effort/variability_pct", 0);
    scenario
}

/// ほぼ線形の肺(`linear`)に、ゆらぎの無い吸気努力を足す。`pmus1_ccm` は強さ(0.01 cmH2O)
pub fn linear_with_effort(
    compliance_ml: f64,
    resistance: f64,
    f0_bpm: u32,
    ti_ms: u32,
    pmus1_ccm: u32,
) -> Value {
    let mut scenario = linear(compliance_ml, resistance, resistance);
    set(
        &mut scenario,
        "/effort",
        serde_json::json!({
            "f0_bpm": f0_bpm, "ti_ms": ti_ms, "pmus1_ccm": pmus1_ccm, "variability_pct": 0
        }),
    );
    scenario
}

/// 1 刻みの記録
pub struct Tick {
    /// この刻みを進める前の、外に見せる刻み
    pub tick: u64,
    pub sensed: Sensed,
    pub pmus_cmh2o: f64,
    pub events: Vec<Event>,
}

/// `ticks` 刻みを 1 刻みずつ進めて、刻みごとの測定値・`Pmus`・出来事を記録する
pub fn record(sim: &mut Sim, ticks: usize) -> Vec<Tick> {
    (0..ticks)
        .map(|_| {
            let tick = sim.tick();
            let events = sim.step(1).expect("数値の異常");
            Tick {
                tick,
                sensed: sim.debug_sensed(),
                pmus_cmh2o: sim.debug_pmus_cmh2o(),
                events,
            }
        })
        .collect()
}

/// 次の吸気努力が始まった所(その努力の最初の刻みを進める直前)まで進める。努力の始まりの刻みを返す
pub fn run_to_effort_start(sim: &mut Sim) -> u64 {
    let before = sim.debug_effort().map(|(start, _)| start);
    for _ in 0..200_000 {
        sim.step(1).expect("数値の異常");
        let now = sim.debug_effort().map(|(start, _)| start);
        if now != before {
            // 努力は、進めた刻みの中で始まった(始まりの刻み = 進める前の刻み)
            return u64::try_from(now.unwrap_or(0)).expect("準備の後の努力");
        }
    }
    panic!("努力が始まらない");
}

/// 吸気の始まりの出来事(刻み・種類・きっかけ)
pub fn breath_starts(
    events: &[Event],
) -> Vec<(
    u64,
    sim_ventilator::machine::BreathKind,
    sim_ventilator::machine::Trigger,
)> {
    events
        .iter()
        .filter_map(|event| match *event {
            Event::BreathStart {
                tick,
                kind,
                trigger,
            } => Some((tick, kind, trigger)),
            _ => None,
        })
        .collect()
}

/// 呼吸の終わりの出来事(刻み・終わり方・測定値)
pub fn breath_ends(
    events: &[Event],
) -> Vec<(
    u64,
    sim_ventilator::machine::CycledBy,
    sim_ventilator::machine::measure::BreathMeasure,
)> {
    events
        .iter()
        .filter_map(|event| match *event {
            Event::BreathEnd {
                tick,
                cycled_by,
                measure,
            } => Some((tick, cycled_by, measure)),
            _ => None,
        })
        .collect()
}

/// 向きの変わった回数(`threshold` より大きい振れだけを数える)
pub fn reversals(values: &[i32], threshold: i32) -> usize {
    let mut count = 0;
    let mut direction = 0;
    let Some(&first) = values.first() else {
        return 0;
    };
    let mut extreme = first;
    for &value in values {
        match direction {
            0 => {
                if (value - extreme).abs() > threshold {
                    direction = (value - extreme).signum();
                    extreme = value;
                }
            }
            d => {
                if (value - extreme) * d > 0 {
                    extreme = value;
                } else if (extreme - value) * d > threshold {
                    count += 1;
                    direction = -d;
                    extreme = value;
                }
            }
        }
    }
    count
}

/// アラームの開始(`true`)・終了(`false`)の出来事(刻み・種類・開始か)
pub fn alarm_log(events: &[Event]) -> Vec<(u64, sim_ventilator::machine::alarm::AlarmKind, bool)> {
    events
        .iter()
        .filter_map(|event| match *event {
            Event::AlarmStarted { tick, alarm, .. } => Some((tick, alarm, true)),
            Event::AlarmEnded { tick, alarm } => Some((tick, alarm, false)),
            _ => None,
        })
        .collect()
}

/// 操作を JSON で渡す(受け付けられなければ止まる)
pub fn command(sim: &mut Sim, json: &str) {
    sim.apply_json(json)
        .unwrap_or_else(|e| panic!("{json}: {e}"));
}
