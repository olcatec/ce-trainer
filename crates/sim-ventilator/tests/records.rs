//! 検査の記録(docs/models/ventilator.md「検査の記録」): 症例の前の血液ガス・レントゲン、プレイ中に採る・撮る、
//! 結果が出るまでの時間、待ち枠、時刻の順、開始時点を表す記録とコアの開始の値の照らし合わせ、決定性。

mod common;

use common::*;
use serde_json::{Value, json};
use sim_ventilator::records::{ABG_MS, Source, XRAY_MS};
use sim_ventilator::{Command, Event, Sim, run_replay};

fn step_ms(sim: &mut Sim, ms: u64) -> Vec<Event> {
    sim.step(u32::try_from(ms).unwrap_or(u32::MAX))
        .expect("数値の異常")
}

/// 開始の時点で、症例の前の結果が時刻の順に読める。いまの胸部の状態はプレイ中は読めないが、記録のレントゲンは読める
#[test]
fn history_is_readable_at_start() {
    let sim = sim(&fixture("normal"));
    let view = sim.view();
    let minutes: Vec<i32> = view.blood_gases.iter().map(|gas| gas.at_min).collect();
    println!(
        "開始の記録: 血液ガス {}・レントゲン {:?}",
        serde_json::to_string(&view.blood_gases).expect("JSON"),
        view.chest_xrays
    );
    assert_eq!(minutes, vec![-240, -30, -5]);
    assert!(
        view.blood_gases
            .iter()
            .all(|gas| gas.source == Source::History)
    );
    // P/F 比・BE・SaO2 はコアが出す
    let first = &view.blood_gases[0];
    assert_eq!(first.pf_ratio, 429);
    assert!(first.be_dmmol.abs() <= 5);
    assert!((960..=980).contains(&first.sao2_permil));
    assert_eq!(view.chest_xrays.len(), 1);
    assert_eq!(view.chest_xrays[0].at_min, -60);
    let chest = sim.chest_record(0).expect("記録のレントゲン");
    assert!(chest.tube.is_some_and(|tube| !tube.right_mainstem));
    assert!(sim.chest_record(1).is_err());
    assert!(sim.chest_view().is_err());
    assert_eq!((view.abg_done_tick, view.xray_done_tick), (None, None));
}

/// `reflects_start` の記録は、コアの開始の値と合う(PaCO2 ± 3 mmHg・pH ± 0.03・PaO2 ± 10 %)
#[test]
fn reflects_start_matches_the_core() {
    let mut checked = 0;
    for name in ["normal", "normal-2c", "ards-pcv", "effort-psv", "linear"] {
        let scenario = fixture(name);
        let sim = sim_linked(&scenario);
        let start = sim.debug_gas_reading().expect("ガス交換");
        let history = scenario["history"]["blood_gases"]
            .as_array()
            .cloned()
            .unwrap_or_default();
        for record in history
            .iter()
            .filter(|record| record["reflects_start"] == json!(true))
        {
            let value = |key: &str| record[key].as_f64().unwrap_or(f64::NAN);
            let paco2 = value("paco2_dmmhg") / 10.0;
            let ph = value("ph_milli") / 1000.0;
            let pao2 = value("pao2_dmmhg") / 10.0;
            println!(
                "{name}: 記録 PaCO2 {paco2} pH {ph} PaO2 {pao2}・コア {:.1} {:.3} {:.1}",
                start.paco2_mmhg, start.ph, start.pao2_mmhg
            );
            assert!((paco2 - start.paco2_mmhg).abs() <= 3.0, "{name}");
            assert!((ph - start.ph).abs() <= 0.03, "{name}");
            assert!(
                (pao2 - start.pao2_mmhg).abs() <= start.pao2_mmhg * 0.1,
                "{name}"
            );
            checked += 1;
        }
    }
    assert!(checked >= 1);
}

/// 血液ガスを採ると、2 分後に結果が出て記録が 1 件増える(採った刻みの値)。待つ間はもう 1 回は採れない。
/// レントゲンは 5 分後(待ち枠は別)。指標に採った刻み・撮った刻みと、設定を変えてから採るまでの時間が残る
#[test]
fn draw_abg_and_xray() {
    let mut sim = sim(&fixture("normal"));
    step_ms(&mut sim, 30_000);
    set_settings(&mut sim, json!({ "fio2_pct": 60 }));
    step_ms(&mut sim, 90_000);
    let drawn_at = sim.tick();
    let at_draw = sim.debug_gas_reading().expect("ガス交換");
    sim.apply_json(r#"{"type":"draw_abg"}"#).expect("採れない");
    sim.apply(Command::Xray {}).expect("撮れない");
    assert!(sim.apply(Command::DrawAbg {}).is_err());
    assert!(sim.apply(Command::Xray {}).is_err());
    // 機器の外の操作(診察)とは、待ち枠が別
    sim.apply_json(r#"{"type":"examine","exam":"auscultation"}"#)
        .expect("診察できない");
    let view = sim.view();
    assert_eq!(view.abg_done_tick, Some(drawn_at + ABG_MS));
    assert_eq!(view.xray_done_tick, Some(drawn_at + XRAY_MS));
    let events = step_ms(&mut sim, ABG_MS);
    let results: Vec<_> = events
        .iter()
        .filter(|event| matches!(event, Event::BloodGasResult { .. }))
        .collect();
    assert_eq!(
        results,
        vec![&Event::BloodGasResult {
            tick: drawn_at + ABG_MS,
            index: 3
        }]
    );
    assert_eq!(
        serde_json::to_value(results[0]).expect("JSON"),
        json!({ "type": "blood_gas_result", "tick": drawn_at + ABG_MS, "index": 3 })
    );
    let view = sim.view();
    let record = view.blood_gases.last().expect("記録");
    println!(
        "採った血液ガス: {}",
        serde_json::to_string(record).expect("JSON")
    );
    assert_eq!(record.source, Source::Play);
    assert_eq!(record.tick, Some(drawn_at));
    assert_eq!(record.at_min, 2);
    assert_eq!(record.fio2_pct, 60);
    assert_eq!(
        record.paco2_dmmhg,
        (at_draw.paco2_mmhg * 10.0).round() as i32
    );
    assert_eq!(record.pao2_dmmhg, (at_draw.pao2_mmhg * 10.0).round() as i32);
    assert_eq!(record.pf_ratio, (record.pao2_dmmhg * 10 + 30) / 60);
    assert_eq!(record.settings.vt_ml, Some(view.settings.vt_ml));
    // 結果が出たので、もう 1 回採れる
    sim.apply(Command::DrawAbg {}).expect("2 回目");
    let events = step_ms(&mut sim, XRAY_MS - ABG_MS);
    assert!(events.contains(&Event::XrayResult {
        tick: drawn_at + XRAY_MS,
        index: 1
    }));
    let view = sim.view();
    let minutes: Vec<i32> = view.blood_gases.iter().map(|gas| gas.at_min).collect();
    assert_eq!(minutes, vec![-240, -30, -5, 2, 4]);
    assert_eq!(view.chest_xrays.len(), 2);
    assert_eq!(view.chest_xrays[1].tick, Some(drawn_at));
    let chest = sim.chest_record(1).expect("撮ったレントゲン");
    assert!(chest.zones[0].aerated_permil > 900);
    let exams = sim.metrics().exams;
    println!("検査の指標: {exams:?}");
    assert_eq!(exams.abg_ticks, vec![drawn_at, drawn_at + ABG_MS]);
    assert_eq!(exams.xray_ticks, vec![drawn_at]);
    assert_eq!(
        exams.abg_since_settings_ms,
        vec![Some(90_000), Some(90_000 + ABG_MS)]
    );
}

/// レントゲンは、撮った後の最初の吸気の終わりの胸部を写す(撮った後に起きた片肺挿管は写らない)
#[test]
fn xray_snapshot_is_taken_at_the_next_inspiration_end() {
    let mut scenario = fixture("normal-2c");
    scenario = with_events(
        scenario,
        json!([{ "id": "tube", "trigger": { "type": "time", "at_ms": 20000 },
                 "change": { "type": "mainstem_intubation" } }]),
    );
    let mut sim = sim(&scenario);
    step_ms(&mut sim, 10_000);
    sim.apply(Command::Xray {}).expect("撮れない");
    step_ms(&mut sim, 30_000);
    sim.apply(Command::DrawAbg {}).expect("採れない");
    step_ms(&mut sim, XRAY_MS);
    let before = sim.chest_record(1).expect("撮ったレントゲン");
    sim.apply(Command::Xray {}).expect("撮れない");
    step_ms(&mut sim, XRAY_MS);
    let after = sim.chest_record(2).expect("撮ったレントゲン");
    println!(
        "片肺挿管の前に撮った {}・後に撮った {}",
        serde_json::to_string(&before).expect("JSON"),
        serde_json::to_string(&after).expect("JSON")
    );
    assert!(before.tube.is_some_and(|tube| !tube.right_mainstem));
    assert!(after.tube.is_some_and(|tube| tube.right_mainstem));
    assert!(after.zones[1].aerated_permil < 500);
    assert!(after.shunt_permil > 150);
}

/// テスト肺は、血液ガス・レントゲンを受け付けない。患者の症例は history が要り、件数・時刻を検査する
#[test]
fn scenario_checks() {
    let mut sim = sim(&fixture_test_lung());
    assert!(sim.apply(Command::DrawAbg {}).is_err());
    assert!(sim.apply(Command::Xray {}).is_err());
    assert!(sim.view().monitor.is_none() && sim.view().etco2_dmmhg.is_none());
    let load = |scenario: &Value| Sim::new(&scenario.to_string(), 1);
    let mut broken = fixture("normal");
    broken
        .as_object_mut()
        .map(|object| object.remove("history"));
    assert!(load(&broken).is_err());
    let mut one = fixture("normal");
    set(
        &mut one,
        "/history/blood_gases",
        json!([{ "at_min": -5, "ph_milli": 7400, "paco2_dmmhg": 400, "pao2_dmmhg": 900, "hco3_dmmol": 240, "fio2_pct": 21 }]),
    );
    assert!(load(&one).is_err());
    let mut unordered = fixture("normal");
    set(
        &mut unordered,
        "/history/blood_gases",
        json!([
            { "at_min": -5, "ph_milli": 7400, "paco2_dmmhg": 400, "pao2_dmmhg": 900, "hco3_dmmol": 240, "fio2_pct": 21 },
            { "at_min": -60, "ph_milli": 7400, "paco2_dmmhg": 400, "pao2_dmmhg": 900, "hco3_dmmol": 240, "fio2_pct": 21 }
        ]),
    );
    assert!(load(&unordered).is_err());
    let mut no_xray = fixture("normal");
    set(&mut no_xray, "/history/chest_xrays", json!([]));
    assert!(load(&no_xray).is_err());
    let mut positive = fixture("normal");
    set(
        &mut positive,
        "/history/chest_xrays",
        json!([{ "at_min": 1 }]),
    );
    assert!(load(&positive).is_err());
    let mut lung = fixture_test_lung();
    set(&mut lung, "/history", fixture("normal")["history"].clone());
    assert!(load(&lung).is_err());
}

/// 始業点検のテスト肺の症例
fn fixture_test_lung() -> Value {
    json!({
        "id": "t", "version": 1, "sim": "ventilator", "kind": "drill",
        "debrief": { "diagnosis": "テスト用", "explanation": "テスト用", "exam_note": "テスト用" },
        "exam_topics": ["rt3-abg"],
        "patient": { "kind": "test_lung", "compliance_ulpc": 20000, "resistance_cres": 2000 },
        "machine": { "settings": { "mode": "VCV" } }
    })
}

/// 血液ガス・レントゲンを混ぜても、刻みの単位を変えてもハッシュ・出来事・指標・記録が同じで、`replay()` → `run_replay` でも同じ
#[test]
fn records_are_deterministic() {
    let scenario = fixture("normal-2c");
    let play = |sim: &mut Sim, chunk: u32| -> Vec<String> {
        let mut hashes = Vec::new();
        let mut advance = |sim: &mut Sim, ms: u32| {
            let mut left = ms;
            while left > 0 {
                let n = left.min(chunk);
                sim.step(n).expect("数値の異常");
                left -= n;
            }
            hashes.push(sim.state_hash());
        };
        advance(sim, 3_333);
        sim.apply(Command::DrawAbg {}).expect("採れない");
        sim.apply(Command::Xray {}).expect("撮れない");
        advance(sim, 50_000);
        set_settings(sim, json!({ "fio2_pct": 80 }));
        advance(sim, 100_000);
        sim.apply(Command::DrawAbg {}).expect("採れない");
        advance(sim, 200_000);
        hashes
    };
    let mut runs = Vec::new();
    for chunk in [1, 7, 4096, 1_000_000] {
        let mut sim = sim_linked(&scenario);
        let hashes = play(&mut sim, chunk);
        runs.push((sim, hashes));
    }
    let (first, hashes) = &runs[0];
    for (sim, other) in &runs[1..] {
        assert_eq!(hashes, other);
        assert_eq!(first.metrics(), sim.metrics());
        assert_eq!(first.view(), sim.view());
        assert_eq!(first.chest_record(1), sim.chest_record(1));
    }
    let (mut sim, _) = runs.remove(0);
    sim.apply(Command::Finish {}).expect("終える");
    let replay = sim.replay();
    let outcome = run_replay(&scenario.to_string(), &replay).expect("リプレイ");
    assert!(outcome.checkpoints_match);
    assert_eq!(outcome.state_hash, sim.state_hash());
    assert_eq!(outcome.metrics, sim.metrics());
    println!(
        "検査を混ぜたリプレイ: 操作 {} 件・ハッシュ {}・指標 {:?}",
        replay.commands.len(),
        sim.state_hash(),
        sim.metrics().gas
    );
}

/// 結果待ちの合計(wait_ms): 重なった待ち(血液ガスとレントゲン)は 1 回に数え、離れた待ちは足す。終えた刻みで切る
#[test]
fn wait_ms_counts_overlapping_waits_once() {
    let mut sim = sim(&fixture("normal"));
    step_ms(&mut sim, 10_000);
    assert_eq!(sim.metrics().wait_ms, 0);
    sim.apply(Command::DrawAbg {}).expect("採れない");
    step_ms(&mut sim, 60_000);
    sim.apply(Command::Xray {}).expect("撮れない");
    // 血液ガス 10〜130 秒とレントゲン 70〜370 秒の重なり → 10〜370 秒の 360 秒
    step_ms(&mut sim, XRAY_MS + 10_000);
    assert_eq!(sim.metrics().wait_ms, 360_000);
    // 離れた 2 回目の血液ガスは足す。終えた刻みで切る(結果(ABG_MS 後)の前に終えたら、そこまで)
    sim.apply(Command::DrawAbg {}).expect("2 回目");
    step_ms(&mut sim, 30_000);
    sim.apply(Command::Finish {}).expect("終えられない");
    assert_eq!(sim.metrics().wait_ms, 360_000 + 30_000);
}
