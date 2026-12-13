//! 解説と所見(docs/models/ventilator.md「所見」): 正解の書き方の検査(出来事との食い違い)と、`answer_findings`。

mod common;

use common::*;
use serde_json::{Value, json};
use sim_ventilator::{Command, Event, Sim};

fn load(scenario: &Value) -> Result<Sim, sim_ventilator::SimError> {
    Sim::new(&scenario.to_string(), 1)
}

fn with_findings(mut scenario: Value, findings: Value) -> Value {
    set(&mut scenario, "/debrief/findings", findings);
    scenario
}

fn pneumothorax() -> Value {
    json!([{ "id": "px", "trigger": { "type": "time", "at_ms": 30000 },
             "change": { "type": "tension_pneumothorax", "side": "left", "gpx_ul_per_s_cmh2o": 11000 } }])
}

/// 正解の検査: 症例は要る・基礎の課題は書かない・個数と重なり・出来事と場所と答え
#[test]
fn findings_checks() {
    assert!(load(&fixture("normal")).is_ok());
    // 症例に所見が無い・基礎の課題に所見がある
    let mut missing = fixture("normal");
    if let Some(debrief) = missing["debrief"].as_object_mut() {
        debrief.remove("findings");
    }
    assert!(load(&missing).is_err());
    let drill = with_findings(
        fixture("linear"),
        json!({ "location": "lung", "problems": ["none"], "asynchrony": ["none"] }),
    );
    assert!(load(&drill).is_err());
    // 形: 問 2 は 1〜2 個・重なり・none はひとつ・問 3 は 1 個以上・知らない id
    for findings in [
        json!({ "location": "lung", "problems": [], "asynchrony": ["none"] }),
        json!({ "location": "lung", "problems": ["hypoxemia", "derecruitment", "excessive_vt"], "asynchrony": ["none"] }),
        json!({ "location": "lung", "problems": ["hypoxemia", "hypoxemia"], "asynchrony": ["none"] }),
        json!({ "location": "lung", "problems": ["hypoxemia", "none"], "asynchrony": ["none"] }),
        json!({ "location": "lung", "problems": ["hypoxemia"], "asynchrony": [] }),
        json!({ "location": "lung", "problems": ["hypoxemia"], "asynchrony": ["none", "auto_trigger"] }),
        json!({ "location": "lung", "problems": ["pneumonia"], "asynchrony": ["none"] }),
        json!({ "location": "heart", "problems": ["hypoxemia"], "asynchrony": ["none"] }),
    ] {
        assert!(
            load(&with_findings(fixture("normal"), findings.clone())).is_err(),
            "{findings}"
        );
    }
    let ok = with_findings(
        fixture("normal"),
        json!({ "location": "lung", "problems": ["hypoxemia", "derecruitment"], "asynchrony": ["late_cycle", "ineffective_effort"] }),
    );
    assert!(load(&ok).is_ok());

    // 出来事との食い違い: 緊張性気胸は pleura・tension_pneumothorax
    let mut px = fixture("normal-2c");
    set(&mut px, "/events", pneumothorax());
    let px_with = |findings: Value| with_findings(px.clone(), findings);
    assert!(load(&px_with(json!({ "location": "pleura", "problems": ["tension_pneumothorax"], "asynchrony": ["none"] }))).is_ok());
    assert!(load(&px_with(json!({ "location": "pleura", "problems": ["tension_pneumothorax", "hypoxemia"], "asynchrony": ["none"] }))).is_ok());
    assert!(load(&px_with(json!({ "location": "lung", "problems": ["tension_pneumothorax"], "asynchrony": ["none"] }))).is_err());
    assert!(
        load(&px_with(
            json!({ "location": "pleura", "problems": ["hypoxemia"], "asynchrony": ["none"] })
        ))
        .is_err()
    );
    // 出来事が無いのに、出来事でしか起きない答え
    for problem in [
        "tension_pneumothorax",
        "mainstem_intubation",
        "circuit_water",
        "hme_filter_clog",
        "cuff_leak",
        "circuit_leak",
        "mask_leak",
    ] {
        let findings =
            json!({ "location": "tube_circuit", "problems": [problem], "asynchrony": ["none"] });
        assert!(
            load(&with_findings(fixture("normal-2c"), findings)).is_err(),
            "{problem}"
        );
    }
    // 症例に書いた始めからのカフ漏れ・回路のリーク・マスクの縁のリークは、出来事でなくてもよい
    let mut cuff = with_findings(
        fixture("normal"),
        json!({ "location": "tube_circuit", "problems": ["cuff_leak"], "asynchrony": ["none"] }),
    );
    set(&mut cuff, "/tube/cuff_leak", json!({ "k_clpm": 100 }));
    assert!(load(&cuff).is_ok());
    // マスクのずれ → tube_circuit・mask_leak
    let mut mask = fixture("nppv");
    set(
        &mut mask,
        "/events",
        json!([{ "id": "m", "trigger": { "type": "time", "at_ms": 1000 }, "change": { "type": "mask_leak", "k_clpm": 300 } }]),
    );
    let mask_with = |findings: Value| with_findings(mask.clone(), findings);
    assert!(
        load(&mask_with(
            json!({ "location": "tube_circuit", "problems": ["mask_leak"], "asynchrony": ["none"] })
        ))
        .is_ok()
    );
    assert!(load(&mask_with(json!({ "location": "tube_circuit", "problems": ["circuit_leak"], "asynchrony": ["none"] }))).is_err());
    // 対応の表の残り(出来事 → 場所・答え)
    for (change, location, problem) in [
        (
            json!({ "type": "bronchospasm", "resistance_pct": 300 }),
            "airway",
            "bronchospasm",
        ),
        (
            json!({ "type": "secretions", "deff_dmm": 60 }),
            "airway",
            "secretions",
        ),
        (
            json!({ "type": "mainstem_intubation" }),
            "tube_circuit",
            "mainstem_intubation",
        ),
        (
            json!({ "type": "cuff_leak", "k_clpm": 100 }),
            "tube_circuit",
            "cuff_leak",
        ),
        (
            json!({ "type": "circuit_leak", "k_clpm": 100 }),
            "tube_circuit",
            "circuit_leak",
        ),
        (
            json!({ "type": "disconnection" }),
            "tube_circuit",
            "circuit_leak",
        ),
        (
            json!({ "type": "circuit_water", "amplitude_mlpm": 3000, "freq_dhz": 50 }),
            "tube_circuit",
            "circuit_water",
        ),
        (
            json!({ "type": "filter_clog", "rexv_cres": 1000 }),
            "tube_circuit",
            "hme_filter_clog",
        ),
    ] {
        let mut scenario = fixture("normal-2c");
        set(
            &mut scenario,
            "/events",
            json!([{ "id": "e", "trigger": { "type": "time", "at_ms": 1000 }, "change": change }]),
        );
        let good = json!({ "location": location, "problems": [problem], "asynchrony": ["none"] });
        assert!(
            load(&with_findings(scenario.clone(), good)).is_ok(),
            "{problem}"
        );
        let wrong_place =
            json!({ "location": "settings", "problems": [problem], "asynchrony": ["none"] });
        assert!(
            load(&with_findings(scenario, wrong_place)).is_err(),
            "{problem}"
        );
    }
}

fn answer(location: &str, problems: &[&str], asynchrony: &[&str]) -> String {
    json!({ "type": "answer_findings", "location": location, "problems": problems, "asynchrony": asynchrony })
        .to_string()
}

/// 所見を答える: 症例だけ・1 回だけ・終える前。正解と正誤は終えた後だけ指標に入り、プレイ中の view には出ない
#[test]
fn answer_findings_records_raw_metrics() {
    let mut scenario = fixture("normal-2c");
    set(&mut scenario, "/events", pneumothorax());
    let scenario = with_findings(
        scenario,
        json!({ "location": "pleura", "problems": ["tension_pneumothorax", "hypoxemia"], "asynchrony": ["none"] }),
    );
    let mut play = sim(&scenario);
    play.step(5_000).expect("数値の異常");
    // 形の誤りは受け付けない(記録もしない)
    assert!(play.apply_json(&answer("pleura", &[], &["none"])).is_err());
    assert!(
        play.apply_json(&answer("pleura", &["none", "hypoxemia"], &["none"]))
            .is_err()
    );
    assert!(play.metrics().findings.expect("症例").answer.is_none());
    play.apply_json(&answer(
        "pleura",
        &["hypoxemia", "tension_pneumothorax"],
        &["auto_trigger"],
    ))
    .expect("答えられる");
    let events = play.step(1).expect("数値の異常");
    assert!(
        events
            .iter()
            .any(|e| matches!(e, Event::FindingsAnswered { tick: 5_000 }))
    );
    assert!(
        play.apply_json(&answer("lung", &["none"], &["none"]))
            .is_err()
    );
    // プレイ中: 答えは残るが、正解と正誤は無い。view に正解の言葉が出ない
    let during = play.metrics().findings.expect("症例");
    assert_eq!(during.answer.as_ref().map(|a| a.tick), Some(5_000));
    assert!(during.correct_findings.is_none() && during.location_correct.is_none());
    let view = serde_json::to_string(&play.view()).expect("JSON");
    assert!(!view.contains("tension_pneumothorax") && !view.contains("pleura"));
    finish(&mut play);
    let after = play.metrics().findings.expect("症例");
    assert_eq!(after.location_correct, Some(true));
    assert_eq!(after.problems_correct, Some(true));
    assert_eq!(after.asynchrony_correct, Some(false));
    assert!(after.correct_findings.is_some());
    // 終えた後は答えられない・基礎の課題では答えられない
    assert!(
        play.apply_json(&answer("pleura", &["none"], &["none"]))
            .is_err()
    );
    let mut drill = sim_ventilator::Sim::new(&fixture("linear").to_string(), 1).expect("読める");
    assert!(
        drill
            .apply_json(&answer("lung", &["none"], &["none"]))
            .is_err()
    );
    assert!(drill.metrics().findings.is_none());
    // 答えた操作はリプレイで同じになる
    let mut again = sim(&scenario);
    again.step(5_000).expect("数値の異常");
    again
        .apply_json(&answer(
            "pleura",
            &["hypoxemia", "tension_pneumothorax"],
            &["auto_trigger"],
        ))
        .expect("答えられる");
    again.apply(Command::Finish {}).expect("終える");
    let outcome =
        sim_ventilator::run_replay(&scenario.to_string(), &again.replay()).expect("リプレイ");
    assert_eq!(outcome.metrics, again.metrics());
}
