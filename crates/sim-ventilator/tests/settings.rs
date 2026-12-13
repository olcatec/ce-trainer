//! 設定の操作: 設定どうしの制約・設定が効く時期・終える操作。

mod common;

use common::*;
use serde_json::json;
use sim_ventilator::machine::settings::Mode;
use sim_ventilator::{Command, Event, SimError};

/// 制約に当たる設定はエラーになり、何も変わらない(設定・状態のハッシュ・リプレイの記録・指標)
#[test]
fn rejected_settings_change_nothing() {
    let mut scenario = fixture("normal");
    set(&mut scenario, "/machine/settings", json!({ "mode": "PCV" }));
    let mut sim = sim(&scenario);
    sim.step(1234).expect("数値の異常");
    let rejected = [
        // 吸気時間が周期の 80 % を越える(回数 20 = 周期 3 秒に、吸気 2.5 秒)
        json!({ "rate_bpm": 20, "ti_ms": 2500 }),
        // VCV に変えると、吸気時間 + ポーズで越える(回数 20・吸気 2.0 + ポーズ 0.5 秒)
        json!({ "mode": "VCV", "rate_bpm": 20, "ti_ms": 2000, "pause_ms": 500 }),
        // PEEP + 吸気圧 が 80 を越える(上限のアラームは 40 なので、その前に PEEP の制約にも当たる)
        json!({ "peep_ccm": 3000, "pinsp_ccm": 5500 }),
        // 気道内圧の上限のアラーム(40)が PEEP + 5 以下
        json!({ "peep_ccm": 3500 }),
        // 範囲の外・刻みに合わない
        json!({ "vt_ml": 2500 }),
        json!({ "rise_ms": 75 }),
        json!({ "fio2_pct": 20 }),
        // 無い項目・変える項目なし(NPPV の IPAP は手順 6 で足したので、別の名前にした)
        json!({ "bipap_high_ccm": 800 }),
        // NPPV はマスクの症例だけ
        json!({ "mode": "NPPV" }),
        json!({}),
    ];
    let before = (sim.view(), sim.state_hash(), sim.replay(), sim.metrics());
    for change in rejected {
        let mut command = change.clone();
        set(&mut command, "/type", "set_settings");
        let result = sim.apply_json(&command.to_string());
        assert!(
            matches!(result, Err(SimError::Command(_))),
            "{change} が通った"
        );
        assert_eq!(
            (sim.view(), sim.state_hash(), sim.replay(), sim.metrics()),
            before
        );
    }
    assert!(sim.step(1).expect("数値の異常").is_empty());
}

/// 上限のアラームが高い症例で、PEEP + 吸気圧 > 80 だけに当たる設定もエラーになる
#[test]
fn total_pressure_constraint_alone() {
    let mut scenario = fixture("normal");
    set(&mut scenario, "/machine/settings", json!({ "mode": "PCV" }));
    set(
        &mut scenario,
        "/machine/alarm_limits",
        json!({ "paw_high_ccm": 8000 }),
    );
    let mut sim = sim(&scenario);
    let result = sim.apply_json(r#"{"type":"set_settings","peep_ccm":3000,"pinsp_ccm":5100}"#);
    assert!(matches!(result, Err(SimError::Command(_))));
    assert_eq!(sim.view().settings.peep_ccm, 500);
    // ちょうど 80 は通る
    set_settings(&mut sim, json!({ "peep_ccm": 3000, "pinsp_ccm": 5000 }));
    assert_eq!(sim.view().settings.pinsp_ccm, 5000);
}

/// 症例の最初の設定も、同じ制約で見る
#[test]
fn scenario_settings_are_checked() {
    for settings in [
        json!({ "mode": "VCV", "rate_bpm": 30, "ti_ms": 1700 }),
        json!({ "mode": "PCV", "peep_ccm": 3600 }),
        json!({ "mode": "VCV", "vt_ml": 455 }),
        json!({ "vt_ml": 450 }),
    ] {
        let mut scenario = fixture("normal");
        set(&mut scenario, "/machine/settings", settings.clone());
        let result = sim_ventilator::Sim::new(&scenario.to_string(), 1);
        assert!(
            matches!(result, Err(SimError::Scenario(_))),
            "{settings} が通った"
        );
    }
}

/// 1 回換気量・回数は、次の吸気の始まりから効く(確定した呼吸は、前の設定のまま終わる)
#[test]
fn breath_settings_apply_from_next_inspiration() {
    let mut scenario = fixture("normal");
    set(
        &mut scenario,
        "/machine/settings",
        json!({ "mode": "VCV", "vt_ml": 400, "rate_bpm": 12 }),
    );
    let mut sim = sim(&scenario);
    run_to_breath_start(&mut sim);
    let start = sim.tick();
    // 吸気の途中(0.3 秒)で確定する
    sim.step(300).expect("数値の異常");
    set_settings(
        &mut sim,
        json!({ "vt_ml": 600, "rate_bpm": 20, "ti_ms": 800 }),
    );
    assert_eq!(sim.view().settings.vt_ml, 600);
    let events = run_to_breath_start(&mut sim);
    // この呼吸は、前の設定(400 mL・吸気 1.0 秒・周期 5 秒)のまま
    assert_eq!(sim.tick(), start + 5000);
    let old = events.iter().find_map(|e| match e {
        Event::BreathEnd { measure, .. } => Some(*measure),
        _ => None,
    });
    let old = old.expect("呼吸の終わりが無い");
    assert!((380..=420).contains(&old.vti_ml), "{old:?}");
    assert_eq!(old.insp_ms, 1000);
    // 次の呼吸から、新しい設定(600 mL・吸気 0.8 秒・周期 3 秒)
    let new = record_breath(&mut sim);
    assert!(
        (570..=630).contains(&new.measure.vti_ml),
        "{:?}",
        new.measure
    );
    assert_eq!((new.measure.insp_ms, new.measure.exp_ms), (800, 2200));
    assert_eq!(sim.tick(), start + 8000);
}

/// モードも次の吸気の始まりから。共通の項目は引き継ぐ
#[test]
fn mode_applies_from_next_inspiration() {
    let mut sim = sim(&fixture("normal"));
    run_to_breath_start(&mut sim);
    sim.step(200).expect("数値の異常");
    set_settings(&mut sim, json!({ "mode": "PCV", "pinsp_ccm": 1000 }));
    let events = run_to_breath_start(&mut sim);
    let old = events.iter().find_map(|e| match e {
        Event::BreathEnd { measure, .. } => Some(*measure),
        _ => None,
    });
    // 量規定のまま終わる(正常肺・460 mL)
    assert!((440..=480).contains(&old.expect("呼吸の終わりが無い").vti_ml));
    let new = record_breath(&mut sim);
    // 圧規定: 圧が PEEP 5 + 吸気圧 10 に保たれる
    assert!(
        (1480..=1600).contains(&new.measure.peak_ccm),
        "{:?}",
        new.measure
    );
    assert!((new.sensed[900].py_ccm - 1500).abs() <= 10);
    assert_eq!(sim.view().settings.mode, Mode::Pcv);
    assert_eq!(sim.view().settings.rate_bpm, 12);
}

/// PEEP は、確定した刻みから効く(呼気の途中で下げると、その呼気のうちに下がる)
#[test]
fn peep_applies_immediately() {
    let mut scenario = fixture("normal");
    set(
        &mut scenario,
        "/machine/settings",
        json!({ "mode": "VCV", "peep_ccm": 800 }),
    );
    let mut sim = sim(&scenario);
    run_to_breath_start(&mut sim);
    // 呼気の途中(吸気の始まりから 3 秒)
    sim.step(3000).expect("数値の異常");
    // 呼気の終わりの圧は、設定の PEEP
    assert!((sim.debug_sensed().py_ccm - 800).abs() <= 5);
    set_settings(&mut sim, json!({ "peep_ccm": 400 }));
    sim.step(1500).expect("数値の異常");
    let py_ccm = sim.debug_sensed().py_ccm;
    println!("PEEP 8 → 4: 1.5 秒後の圧 {py_ccm}");
    assert!((py_ccm - 400).abs() <= 10);
    // まだ同じ呼吸の呼気の中
    assert_eq!(sim.view().phase, sim_ventilator::machine::Phase::Exp);
}

/// 終えた後は刻みが進まず、操作も受け付けない
#[test]
fn finish_stops_the_clock() {
    let mut sim = sim(&fixture("normal"));
    sim.step(2500).expect("数値の異常");
    sim.apply(Command::Finish {}).expect("終えられない");
    let hash = sim.state_hash();
    let events = sim.step(1000).expect("数値の異常");
    assert_eq!(events, vec![Event::Finished { tick: 2500 }]);
    assert_eq!(sim.tick(), 2500);
    assert_eq!(sim.state_hash(), hash);
    assert!(sim.view().finished);
    assert_eq!(sim.metrics().finished_tick, Some(2500));
    assert!(matches!(
        sim.apply(Command::Finish {}),
        Err(SimError::Command(_))
    ));
    let change = r#"{"type":"set_settings","peep_ccm":800}"#;
    assert!(matches!(sim.apply_json(change), Err(SimError::Command(_))));
    assert_eq!(sim.replay().end_tick, 2500);
    assert_eq!(sim.replay().commands.len(), 1);
}

/// 操作の JSON の形: 知らない操作・設定の知らない項目・型の違いはエラー。
/// (項目を持たない操作 `finish` に余分な項目を書いても serde は読み飛ばす。sim-pacemaker と同じ)
#[test]
fn command_json_shape() {
    let mut sim = sim(&fixture("normal"));
    for bad in [
        r#"{"type":"insp_hold"}"#,
        r#"{"type":"set_settings","peep_ccm":"8"}"#,
        r#"{"type":"set_settings","peep_ccm":800,"bipap_high_ccm":500}"#,
        r#"{"peep_ccm":800}"#,
        r#"not json"#,
    ] {
        assert!(
            matches!(sim.apply_json(bad), Err(SimError::Command(_))),
            "{bad}"
        );
    }
    assert!(
        sim.apply_json(r#"{"type":"set_settings","flow_shape":"decelerating","fio2_pct":60}"#)
            .is_ok()
    );
    assert_eq!(sim.metrics().settings_changes, 1);
    assert_eq!(
        sim.step(0).expect("数値の異常"),
        vec![Event::SettingsChanged { tick: 0 }]
    );
    assert!(sim.apply_json(r#"{"type":"finish"}"#).is_ok());
}
