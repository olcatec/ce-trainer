//! 準備の時間を、呼吸が落ち着くまで延ばす(オーナー決定 2026-12-13)。
//!
//! 準備の時間は 60 秒流し、呼気の終わりの肺の量と総 PEEP が落ち着いていなければ(直近 4 呼吸の平均と、その前の
//! 4 呼吸の平均の差が 2 mL・0.05 cmH2O を越える)、落ち着くまで最長 180 秒まで続ける。努力のある症例は延ばさない。

use std::path::Path;

use serde_json::Value;
use sim_ventilator::{Command, Sim, WARMUP_MAX_TICKS, WARMUP_TICKS, WarmupMark};

fn scenario(id: &str) -> Value {
    let path = Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("../../scenarios/ventilator")
        .join(format!("{id}.yaml"));
    let text = std::fs::read_to_string(path).expect("症例を読む");
    serde_saphyr::from_str(&text).expect("YAML")
}

/// 直近 4 呼吸の平均と、その前の 4 呼吸の平均の差(µL・0.01 cmH2O)
fn last_change(marks: &[WarmupMark]) -> (i64, i64) {
    let n = marks.len();
    assert!(n >= 8, "呼吸が 8 回ある: {n}");
    let mean = |list: &[WarmupMark], f: fn(&WarmupMark) -> i64| list.iter().map(f).sum::<i64>() / 4;
    let (recent, before) = (&marks[n - 4..], &marks[n - 8..n - 4]);
    (
        (mean(recent, |m| m.eelv_ul) - mean(before, |m| m.eelv_ul)).abs(),
        (mean(recent, |m| i64::from(m.total_peep_ccm))
            - mean(before, |m| i64::from(m.total_peep_ccm)))
        .abs(),
    )
}

/// 60 秒で落ち着いている症例(受け身の VCV)は、今までどおり 60 秒で終わる
#[test]
fn settled_cases_keep_60_seconds() {
    for id in ["vt-001", "vt-002", "vt-019"] {
        let sim = Sim::new(&scenario(id).to_string(), 1).expect("症例");
        assert_eq!(sim.debug_start_clock(), WARMUP_TICKS, "{id}");
        assert_eq!(sim.tick(), 0);
    }
    // 努力のある症例も延ばさない(ゆらぎ・非同調で、落ち着いたかを見分けられない)
    let sim = Sim::new(&scenario("vt-011").to_string(), 1).expect("症例");
    assert_eq!(sim.debug_start_clock(), WARMUP_TICKS);
}

/// 閉塞性で内因性 PEEP が育つ症例(vt-005・vt-006)は、落ち着くまで延ばす。延ばした開始の総 PEEP は、
/// 180 秒流したときとほとんど同じ(60 秒で止めると 0.2〜0.4 cmH2O 低い)
#[test]
fn obstructive_cases_extend_until_settled() {
    for id in ["vt-005", "vt-006"] {
        let json = scenario(id).to_string();
        let sim = Sim::new(&json, 1).expect("症例");
        let start = sim.debug_start_clock();
        assert!(
            start > WARMUP_TICKS && start < WARMUP_MAX_TICKS,
            "{id}: 準備の時間 {start}"
        );
        let marks = sim.debug_warmup_marks();
        // 機械の呼吸の始まりで終わる
        assert_eq!(marks.last().map(|m| m.clock), Some(start), "{id}");
        let (eelv_ul, peep_ccm) = last_change(marks);
        assert!(
            eelv_ul <= 2000 && peep_ccm <= 5,
            "{id}: {eelv_ul} µL・{peep_ccm}"
        );
        let full = Sim::debug_new_with_warmup(&json, 1, WARMUP_MAX_TICKS).expect("症例");
        let short = Sim::debug_new_with_warmup(&json, 1, WARMUP_TICKS).expect("症例");
        let peep = |sim: &Sim| {
            sim.debug_warmup_marks()
                .last()
                .map_or(0, |m| m.total_peep_ccm)
        };
        println!(
            "{id}: 準備 {start} ms・総 PEEP {}(60 秒 {}・180 秒 {})",
            peep(&sim),
            peep(&short),
            peep(&full)
        );
        assert!((peep(&sim) - peep(&full)).abs() <= 10, "{id}");
        assert!(peep(&full) - peep(&short) >= 20, "{id}");
    }
}

/// 延ばしても、時刻の出来事は刻み 0 から数える(準備の間には起こさない)
#[test]
fn time_events_count_from_tick_zero() {
    let mut value = scenario("vt-005");
    value["events"] = serde_json::json!([{
        "id": "cl",
        "trigger": { "type": "time", "at_ms": 5000, "jitter_ms": 0 },
        "change": { "type": "cuff_leak", "k_clpm": 150, "cuff_ccm": 800 }
    }]);
    // 所見の正解は、カフ漏れの症例(vt-008)のものにする
    value["debrief"] = scenario("vt-008")["debrief"].clone();
    let mut sim = Sim::new(&value.to_string(), 1).expect("症例");
    assert!(sim.debug_start_clock() > WARMUP_TICKS);
    sim.step(6000).expect("数値");
    sim.apply(Command::Finish {}).expect("終える");
    let metrics = serde_json::to_value(sim.metrics()).expect("指標");
    assert_eq!(metrics["incidents"]["incidents"][0]["started_tick"], 5000);
}

/// 決定性: 延ばした症例でも、同じ seed なら開始の状態は同じ
#[test]
fn extended_warmup_is_deterministic() {
    let json = scenario("vt-006").to_string();
    let a = Sim::new(&json, 3).expect("症例");
    let b = Sim::new(&json, 3).expect("症例");
    assert_eq!(a.debug_start_clock(), b.debug_start_clock());
    assert_eq!(a.state_hash(), b.state_hash());
}
