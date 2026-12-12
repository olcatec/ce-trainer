//! テストの共通の部品。症例は `tests/fixtures/*.json`(コアが受け取る JSON の形)から読み、値を差し替えて使う。
#![allow(dead_code)]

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

pub fn sim(scenario: &Value) -> Sim {
    Sim::new(&scenario.to_string(), 1).unwrap_or_else(|e| panic!("症例が読めない: {e}"))
}

pub fn set_settings(sim: &mut Sim, change: Value) {
    let mut command = change;
    set(&mut command, "/type", "set_settings");
    sim.apply_json(&command.to_string())
        .unwrap_or_else(|e| panic!("設定できない: {e}"));
}

pub fn finish(sim: &mut Sim) {
    sim.apply(Command::Finish).expect("終えられない");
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
