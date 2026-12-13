//! 基礎の課題の問い(docs/models/ventilator.md「基礎の課題と問い」): 計算の問いの正解・誤答・並び、
//! 読み取りと操作の問い、「先に測定が要る」、指標(正誤は終えた後だけ)。

mod common;

use common::*;
use serde_json::{Value, json};
use sim_ventilator::Sim;
use sim_ventilator::questions::{QuestionView, Status, far_apart};

const INSP_PRESS: &str = r#"{"type":"insp_hold","pressed":true}"#;
const INSP_RELEASE: &str = r#"{"type":"insp_hold","pressed":false}"#;
const EXP_PRESS: &str = r#"{"type":"exp_hold","pressed":true}"#;
const EXP_RELEASE: &str = r#"{"type":"exp_hold","pressed":false}"#;

/// 計算の問いを全部並べた基礎の課題(線形の肺 C 50・R 10・矩形の VCV 500 mL・PEEP 5)。
/// 回数を 20 /分・吸気 1.2 秒にして内因性 PEEP を出す
fn calc_drill() -> Value {
    let mut scenario = linear(50.0, 10.0, 10.0);
    set(
        &mut scenario,
        "/machine/settings",
        json!({ "mode": "VCV", "vt_ml": 500, "rate_bpm": 20, "ti_ms": 1200, "pause_ms": 0,
                "flow_shape": "square", "peep_ccm": 500, "fio2_pct": 40 }),
    );
    set(
        &mut scenario,
        "/questions",
        json!([
            { "type": "calc", "text": "静的コンプライアンスは", "quantity": "static_compliance" },
            { "type": "calc", "text": "気道抵抗は", "quantity": "airway_resistance" },
            { "type": "calc", "text": "時定数は", "quantity": "time_constant" },
            { "type": "calc", "text": "駆動圧は", "quantity": "driving_pressure" },
            { "type": "calc", "text": "予測体重あたりの 1 回換気量は(実体重 80 kg)", "quantity": "vt_per_pbw", "actual_weight_dkg": 800 },
            { "type": "calc", "text": "P/F 比は", "quantity": "pf_ratio" },
            { "type": "calc", "text": "内因性 PEEP は", "quantity": "intrinsic_peep" },
            { "type": "calc", "text": "分時換気量は", "quantity": "minute_ventilation" },
            { "type": "calc", "text": "肺胞換気量は(死腔 150 mL)", "quantity": "alveolar_ventilation", "dead_space_ml": 150 },
            { "type": "calc", "text": "A-aDO2 は", "quantity": "aado2" },
            { "type": "calc", "text": "RSBI は", "quantity": "rsbi" },
            { "type": "calc", "text": "3.4 L・14.7 MPa・2 L/分の使用可能時間は", "quantity": "o2_cylinder_time",
              "cylinder_volume_dl": 34, "cylinder_pressure_dmpa": 147, "o2_flow_dlpm": 20 }
        ]),
    );
    scenario
}

/// 呼気ホールド → 吸気ホールドをして、測った状態にする
fn measure_holds(sim: &mut Sim) {
    run_to_breath_start(sim);
    run_to_breath_start(sim);
    command(sim, EXP_PRESS);
    sim.step(6000).expect("数値の異常");
    command(sim, EXP_RELEASE);
    sim.step(10).expect("数値の異常");
    run_to_breath_start(sim);
    command(sim, INSP_PRESS);
    sim.step(2500).expect("数値の異常");
    command(sim, INSP_RELEASE);
    sim.step(5000).expect("数値の異常");
}

fn ask(sim: &mut Sim, index: usize) {
    command(
        sim,
        &format!(r#"{{"type":"ask_question","index":{index}}}"#),
    );
}

fn values(view: &QuestionView) -> Vec<i64> {
    view.choices.iter().filter_map(|c| c.value).collect()
}

/// 手で計算した値(画面の値から。f64 で計算して表示の刻みに丸める)
fn by_hand(sim: &Sim, index: usize) -> i64 {
    let view = sim.view();
    let breath = view.last_breath.expect("呼吸");
    let cm = |ccm: i32| (f64::from(ccm) / 100.0).round();
    let vt = f64::from(breath.vte_ml);
    let peak = cm(breath.peak_ccm);
    let pplat = cm(view.measured.pplat_ccm.expect("プラトー圧"));
    let total = cm(view.measured.total_peep_ccm.expect("総 PEEP"));
    let set_peep = cm(view.settings.peep_ccm);
    let rate = f64::from(view.trend.expect("回数").rate_total_bpm);
    let flow = (f64::from(view.settings.vt_ml) * 60.0 / f64::from(view.settings.ti_ms)).round();
    let gas = view.blood_gases.last().expect("血液ガス");
    let pao2 = (f64::from(gas.pao2_dmmhg) / 10.0).round();
    let paco2 = (f64::from(gas.paco2_dmmhg) / 10.0).round();
    let fio2 = f64::from(gas.fio2_pct) / 100.0;
    let pbw_dkg = (f64::from(view.pbw_g) / 100.0).floor();
    let c = (vt / (pplat - total)).round();
    let r = ((peak - pplat) / (flow / 60.0)).round();
    let value = match index {
        0 => c,
        1 => r,
        2 => (c * r / 10.0).round(),
        3 => pplat - total,
        4 => (vt * 100.0 / pbw_dkg).round(),
        5 => (pao2 / fio2).round(),
        6 => total - set_peep,
        7 => (vt * rate / 100.0).round(),
        8 => ((vt - 150.0) * rate / 100.0).round(),
        9 => (fio2 * 713.0 - paco2 / 0.8 - pao2).round(),
        10 => (rate / (vt / 1000.0)).round(),
        11 => (3.4 * 14.7 * 10.0 / 2.0_f64).round(),
        _ => unreachable!(),
    };
    value as i64
}

/// 計算の問い: 正解の選択肢が手計算の値と一致・誤答は正解から十分離れて重ならない・負でない・seed で並びだけ変わる
#[test]
fn calc_questions_choices() {
    let scenario = calc_drill();
    let count = 12;
    let mut runs = Vec::new();
    for seed in [1_u64, 2, 3] {
        let mut sim = Sim::new(&scenario.to_string(), seed).expect("読める");
        measure_holds(&mut sim);
        for index in 0..count {
            ask(&mut sim, index);
        }
        let hand: Vec<i64> = (0..count).map(|index| by_hand(&sim, index)).collect();
        let views = sim.view().questions;
        // プレイ中: 正しい値・正誤は指標に無い
        assert!(
            sim.metrics()
                .questions
                .iter()
                .all(|q| q.correct_value.is_none())
        );
        finish(&mut sim);
        let metrics = sim.metrics().questions;
        for index in 0..count {
            let view = &views[index];
            assert_eq!(view.status, Status::Asked, "{index}");
            let list = values(view);
            assert_eq!(list.len(), 5, "{index}: {list:?}");
            let correct = metrics[index].correct_value.expect("正しい値");
            assert_eq!(correct, hand[index], "{index}: 手計算と違う");
            assert_eq!(list.iter().filter(|&&v| v == correct).count(), 1, "{index}");
            for (i, &a) in list.iter().enumerate() {
                for &b in &list[..i] {
                    assert!(far_apart(a, b), "{index}: {a} と {b} が近い {list:?}");
                }
                assert!(a >= 0 || a == correct, "{index}: 負の誤答 {list:?}");
            }
            if seed == 1 {
                let wrong: Vec<i64> = list.iter().copied().filter(|&v| v != correct).collect();
                println!(
                    "{:?}: 正解 {correct}(刻み 10^-{})・誤答 {wrong:?}",
                    view.quantity.expect("計算"),
                    view.scale.unwrap_or(0)
                );
            }
        }
        runs.push(views);
    }
    // seed を変えると、値の組は同じで、並びだけが変わる
    let mut reordered = 0;
    for index in 0..count {
        let (a, b) = (values(&runs[0][index]), values(&runs[1][index]));
        let (mut sa, mut sb) = (a.clone(), b.clone());
        sa.sort();
        sb.sort();
        assert_eq!(sa, sb, "{index}");
        reordered += usize::from(a != b);
        let ids: Vec<&str> = runs[0][index]
            .choices
            .iter()
            .map(|c| c.id.as_str())
            .collect();
        assert_eq!(ids, ["a", "b", "c", "d", "e"]);
    }
    assert!(reordered >= count / 2, "並びが変わったのは {reordered} 問");
}

/// 吸気ポーズがあっても、気道抵抗の問いの吸気流量は「1 回換気量 × 60 ÷ 吸気時間」(ポーズは流量の相の後に足す)
#[test]
fn airway_resistance_ignores_pause_in_flow() {
    let mut scenario = calc_drill();
    set(&mut scenario, "/machine/settings/pause_ms", 300);
    set(&mut scenario, "/machine/settings/rate_bpm", 15);
    let mut sim = Sim::new(&scenario.to_string(), 1).expect("読める");
    measure_holds(&mut sim);
    ask(&mut sim, 1);
    let hand = by_hand(&sim, 1);
    finish(&mut sim);
    let correct = sim.metrics().questions[1].correct_value.expect("正しい値");
    assert_eq!(correct, hand);
}

/// A-aDO2 の式の 713(= 760 − 47)と ÷ 0.8 が、コアの肺胞気式と同じ: PaCO2 40・FiO2 0.21 で PAO2 99.7
#[test]
fn aado2_matches_alveolar_gas_equation() {
    use sim_ventilator::questions::{Given, Quantity, Shown, ShownGas, compute};
    let core_pao2 = 0.21 * sim_ventilator::gas::DRY_MMHG - 40.0 / sim_ventilator::gas::RQ;
    assert!((core_pao2 - 99.73).abs() < 1e-9);
    assert_eq!(format!("{core_pao2:.1}"), "99.7");
    for pao2 in [50, 90, 99] {
        let shown = Shown {
            gas: Some(ShownGas {
                pao2_mmhg: pao2,
                paco2_mmhg: 40,
                fio2_pct: 21,
                sao2_pct: 97,
            }),
            ..Shown::default()
        };
        let computed = compute(Quantity::Aado2, &Given::default(), &shown).expect("出せる");
        assert_eq!(computed.correct, (core_pao2 - pao2 as f64).round() as i64);
        // よくある間違い: 760 を使う・PaCO2 を引かない
        assert_eq!(
            computed.mistakes[0],
            (0.21 * 760.0 - 50.0 - pao2 as f64).round() as i64
        );
        assert_eq!(
            computed.mistakes[1],
            (0.21 * 713.0 - pao2 as f64).round() as i64
        );
    }
}

/// 誤答の作り方: 正解が小さいときは ± 刻み、間違い方が近すぎれば捨てる、いつでも 4 つ
#[test]
fn wrong_values_rules() {
    use sim_ventilator::questions::wrong_values;
    assert_eq!(wrong_values(40, &[]), vec![32, 48, 26, 54]);
    assert_eq!(wrong_values(3, &[]), vec![5, 1, 7, 9]);
    assert_eq!(wrong_values(0, &[0, 1]), vec![2, 4, 6, 8]);
    // 間違い方が正解に近い(5 % 未満)・重なる → 捨てる
    assert_eq!(wrong_values(100, &[101, 60, 60]), vec![60, 80, 120, 65]);
    // 明らかに外れた誤答(0・1000 倍)は採らない
    let wrong = wrong_values(88, &[0, 88_000, 30]);
    assert!(!wrong.contains(&0) && !wrong.contains(&88_000), "{wrong:?}");
    assert_eq!(wrong[0], 30);
    for correct in 0..400 {
        let wrong = wrong_values(correct, &[correct / 2, correct * 2]);
        assert_eq!(wrong.len(), 4, "{correct}");
        assert!(wrong.iter().all(|&w| w >= 0 && far_apart(w, correct)));
    }
}

/// 先に測定が要る: エラーではなく問いの状態になり、測ってから出し直せる(回数は指標に残る)
#[test]
fn calc_question_needs_measurement_first() {
    let scenario = calc_drill();
    let mut sim = sim(&scenario);
    sim.step(10_000).expect("数値の異常");
    ask(&mut sim, 0);
    ask(&mut sim, 6);
    let views = sim.view().questions;
    assert_eq!(
        serde_json::to_value(&views[0].status).expect("JSON"),
        json!({ "state": "needs_measurement", "needs": ["insp_hold"] })
    );
    assert_eq!(
        serde_json::to_value(&views[6].status).expect("JSON"),
        json!({ "state": "needs_measurement", "needs": ["exp_hold"] })
    );
    // 測定の要らない問い(ボンベ)はすぐ出せる。出した問いはもう出せない・出していない問いには答えられない
    ask(&mut sim, 11);
    assert!(
        sim.apply_json(r#"{"type":"ask_question","index":11}"#)
            .is_err()
    );
    assert!(
        sim.apply_json(r#"{"type":"answer_question","index":0,"choice":"a"}"#)
            .is_err()
    );
    assert!(
        sim.apply_json(r#"{"type":"ask_question","index":99}"#)
            .is_err()
    );
    measure_holds(&mut sim);
    ask(&mut sim, 0);
    assert_eq!(sim.view().questions[0].status, Status::Asked);
    // 答える: 選択肢に無い id・2 つ選ぶはエラー。1 回だけ
    assert!(
        sim.apply_json(r#"{"type":"answer_question","index":0,"choice":"z"}"#)
            .is_err()
    );
    assert!(
        sim.apply_json(r#"{"type":"answer_question","index":0,"choice":["a","b"]}"#)
            .is_err()
    );
    assert!(
        sim.apply_json(r#"{"type":"answer_question","index":0}"#)
            .is_err()
    );
    command(
        &mut sim,
        r#"{"type":"answer_question","index":0,"choice":"c"}"#,
    );
    assert!(
        sim.apply_json(r#"{"type":"answer_question","index":0,"choice":"c"}"#)
            .is_err()
    );
    let during = &sim.metrics().questions[0];
    assert_eq!(during.blocked_asks, 1);
    assert_eq!(during.picked, ["c"]);
    assert!(during.picked_value.is_some() && during.correct.is_none());
    finish(&mut sim);
    let after = &sim.metrics().questions[0];
    assert_eq!(
        after.correct,
        Some(after.picked_value == after.correct_value)
    );
}

/// 読み取りと操作の問い。正誤は終えた後だけ。症例(case)には書けない
#[test]
fn read_and_action_questions() {
    let mut scenario = linear(50.0, 10.0, 10.0);
    set(
        &mut scenario,
        "/circuit",
        json!({ "cc_ulpc": 1500, "rexv_cres": 200, "leak": { "k_clpm": 100 }, "leak_site": "exp_limb" }),
    );
    set(
        &mut scenario,
        "/questions",
        json!([
            { "type": "read", "text": "この波形に出ている異常はどれか(すべて)",
              "choices": [{ "id": "leak", "text": "リーク" }, { "id": "auto", "text": "オートトリガー" },
                          { "id": "none", "text": "なし" }, { "id": "low_vt", "text": "1 回換気量の低下" }],
              "answer": ["leak", "low_vt"] },
            { "type": "action", "text": "呼気の枝のゆるみを点検で見つけて直す",
              "condition": { "type": "all_of", "conditions": [
                  { "type": "found", "site": "exp_limb" }, { "type": "fixed", "site": "exp_limb" } ] } },
            { "type": "action", "text": "PEEP を 8〜10 cmH2O にする",
              "condition": { "type": "setting_in_range", "field": "peep_ccm", "min": 800, "max": 1000 } },
            { "type": "action", "text": "吸気ホールドでプラトー圧を測る", "condition": { "type": "insp_hold_done" } }
        ]),
    );
    let mut sim = sim(&scenario);
    sim.step(5_000).expect("数値の異常");
    for index in 0..4 {
        ask(&mut sim, index);
    }
    let view = sim.view().questions;
    assert!(view[0].multiple && view[0].choices.len() == 4);
    assert!(
        view[0]
            .choices
            .iter()
            .all(|c| c.text.is_some() && c.value.is_none())
    );
    // 読み取り: 複数の正解は全部選ぶ
    command(
        &mut sim,
        r#"{"type":"answer_question","index":0,"choice":["low_vt","leak"]}"#,
    );
    // 操作: 点検して見つけ、直してから答える
    command(&mut sim, r#"{"type":"inspect","site":"insp_limb"}"#);
    sim.step(25_000).expect("数値の異常");
    command(&mut sim, r#"{"type":"inspect","site":"exp_limb"}"#);
    sim.step(25_000).expect("数値の異常");
    command(&mut sim, r#"{"type":"fix","site":"exp_limb"}"#);
    sim.step(25_000).expect("数値の異常");
    assert!(
        sim.apply_json(r#"{"type":"answer_question","index":1,"choice":"a"}"#)
            .is_err()
    );
    command(&mut sim, r#"{"type":"answer_question","index":1}"#);
    // 設定を範囲に入れないまま答える → 誤り。ホールドはしていない → 誤り
    set_settings(&mut sim, json!({ "peep_ccm": 700 }));
    command(&mut sim, r#"{"type":"answer_question","index":2}"#);
    command(&mut sim, r#"{"type":"answer_question","index":3}"#);
    assert!(sim.metrics().questions.iter().all(|q| q.correct.is_none()));
    finish(&mut sim);
    let metrics = sim.metrics().questions;
    let outcomes: Vec<Option<bool>> = metrics.iter().map(|q| q.correct).collect();
    assert_eq!(outcomes, [Some(true), Some(true), Some(false), Some(false)]);
    assert_eq!(
        metrics[0].correct_choices.as_deref(),
        Some(&["leak".to_string(), "low_vt".to_string()][..])
    );
    // 症例には書けない・答えに無い id・テスト肺で血液ガスの計算は書けない
    let mut case = fixture("normal");
    set(
        &mut case,
        "/questions",
        json!([{ "type": "action", "text": "x", "condition": { "type": "insp_hold_done" } }]),
    );
    assert!(Sim::new(&case.to_string(), 1).is_err());
    let mut bad = linear(50.0, 10.0, 10.0);
    set(
        &mut bad,
        "/questions",
        json!([{ "type": "read", "text": "x", "choices": [{ "id": "a", "text": "A" }, { "id": "b", "text": "B" }], "answer": "c" }]),
    );
    assert!(Sim::new(&bad.to_string(), 1).is_err());
    set(
        &mut bad,
        "/questions",
        json!([{ "type": "calc", "text": "x", "quantity": "alveolar_ventilation" }]),
    );
    assert!(Sim::new(&bad.to_string(), 1).is_err());
    set(
        &mut bad,
        "/questions",
        json!([{ "type": "calc", "text": "x", "quantity": "rsbi", "dead_space_ml": 150 }]),
    );
    assert!(Sim::new(&bad.to_string(), 1).is_err());
}

/// 始業点検: Y ピースをふさいだ吸気ホールドから回路のコンプライアンスを計算し、リークテストの操作も確かめる。
/// 問いを混ぜてもリプレイで同じになる
#[test]
fn circuit_compliance_from_leak_test() {
    let scenario = json!({
        "id": "vd-904", "version": 1, "sim": "ventilator", "kind": "drill",
        "debrief": { "diagnosis": "テスト用", "explanation": "テスト用", "exam_note": "テスト用" },
        "exam_topics": ["rt3-abg"],
        "patient": { "kind": "test_lung", "compliance_ulpc": 20000, "resistance_cres": 2000 },
        "circuit": { "cc_ulpc": 1500, "rexv_cres": 200 },
        "questions": [
            { "type": "action", "text": "リークテストをする", "condition": { "type": "leak_test_done" } },
            { "type": "calc", "text": "回路のコンプライアンスは", "quantity": "circuit_compliance" }
        ],
        "machine": { "settings": { "mode": "PCV", "pinsp_ccm": 2000, "rate_bpm": 12, "ti_ms": 1000, "peep_ccm": 500 },
                     "alarm_limits": { "paw_high_ccm": 4000 } }
    });
    let mut sim = sim(&scenario);
    ask(&mut sim, 0);
    ask(&mut sim, 1);
    assert_eq!(
        serde_json::to_value(&sim.view().questions[1].status).expect("JSON"),
        json!({ "state": "needs_measurement", "needs": ["leak_test"] })
    );
    command(&mut sim, r#"{"type":"occlude_y","occluded":true}"#);
    run_to_breath_start(&mut sim);
    run_to_breath_start(&mut sim);
    command(&mut sim, INSP_PRESS);
    let events = sim.step(4000).expect("数値の異常");
    command(&mut sim, INSP_RELEASE);
    let mut events = events;
    events.extend(sim.step(20).expect("数値の異常"));
    command(&mut sim, r#"{"type":"occlude_y","occluded":false}"#);
    let hold = events
        .iter()
        .find_map(|event| match event {
            sim_ventilator::Event::InspHoldResult { result, .. } => Some(*result),
            _ => None,
        })
        .expect("吸気ホールドの結果");
    command(&mut sim, r#"{"type":"answer_question","index":0}"#);
    ask(&mut sim, 1);
    let pplat = (f64::from(hold.pplat_ccm) / 100.0).round();
    let hand = (f64::from(hold.delivered_ml) * 10.0 / (pplat - 5.0)).round() as i64;
    command(
        &mut sim,
        r#"{"type":"answer_question","index":1,"choice":"a"}"#,
    );
    finish(&mut sim);
    let metrics = sim.metrics().questions;
    assert_eq!(metrics[0].correct, Some(true));
    assert_eq!(metrics[1].correct_value, Some(hand));
    println!(
        "回路のコンプライアンス: 入れた量 {} mL・プラトー圧 {pplat} → {} (0.1 mL/cmH2O)・選択肢 {:?}",
        hold.delivered_ml,
        hand,
        values(&sim.view().questions[1])
    );
    let outcome =
        sim_ventilator::run_replay(&scenario.to_string(), &sim.replay()).expect("リプレイ");
    assert!(outcome.checkpoints_match);
    assert_eq!(outcome.metrics, sim.metrics());
    assert_eq!(outcome.state_hash, sim.state_hash());
}
