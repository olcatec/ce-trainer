//! 決定性・リプレイ・準備の時間・症例の検査・波形・数値の異常。

mod common;

use common::*;
use serde_json::json;
use sim_ventilator::wave::CHANNELS;
use sim_ventilator::{Event, ReplayCore, Sim, SimError, WARMUP_TICKS, run_replay};

/// 設定を何度か変えながら 60 秒流す。刻みごとに呼ぶ単位を変えても、結果は同じ
fn play(sim: &mut Sim, chunk: u32) -> Vec<String> {
    let mut hashes = Vec::new();
    let mut advance = |sim: &mut Sim, ticks: u32| {
        let mut left = ticks;
        while left > 0 {
            let step = left.min(chunk);
            sim.step(step).expect("数値の異常");
            sim.take_samples();
            left -= step;
        }
        hashes.push(sim.state_hash());
    };
    advance(sim, 7_300);
    set_settings(sim, json!({ "vt_ml": 520, "rate_bpm": 16 }));
    advance(sim, 12_345);
    set_settings(
        sim,
        json!({ "mode": "PCV", "pinsp_ccm": 1800, "rise_ms": 200 }),
    );
    advance(sim, 15_001);
    set_settings(sim, json!({ "peep_ccm": 800, "fio2_pct": 60 }));
    advance(sim, 25_354);
    hashes
}

/// 同じ症例・seed・操作で 2 回流すと、状態のハッシュが一致する
#[test]
fn same_inputs_same_hashes() {
    for name in ["normal", "normal-2c", "ards-pcv"] {
        let scenario = fixture(name);
        let mut a = sim(&scenario);
        let mut b = sim(&scenario);
        assert_eq!(a.state_hash(), b.state_hash());
        let hashes_a = play(&mut a, 16);
        let hashes_b = play(&mut b, 1000);
        assert_eq!(hashes_a, hashes_b, "{name}");
        assert_eq!(a.tick(), 60_000);
        assert_eq!(a.metrics(), b.metrics());
        // 途中の状態がそれぞれ違う(ハッシュが状態を見ている)
        let mut unique = hashes_a.clone();
        unique.dedup();
        assert_eq!(unique.len(), hashes_a.len());
    }
}

/// 操作が違えば、ハッシュも違う
#[test]
fn different_commands_different_hash() {
    let scenario = fixture("normal");
    let mut a = sim(&scenario);
    let mut b = sim(&scenario);
    a.step(5000).expect("数値の異常");
    b.step(5000).expect("数値の異常");
    set_settings(&mut a, json!({ "vt_ml": 470 }));
    a.step(10_000).expect("数値の異常");
    b.step(10_000).expect("数値の異常");
    assert_ne!(a.state_hash(), b.state_hash());
}

/// `replay()` を `run_replay` に通すと、途中のハッシュ・最後のハッシュ・指標が一致する
#[test]
fn replay_reproduces_the_run() {
    let scenario = fixture("normal").to_string();
    let mut sim = Sim::new(&scenario, 20261213).expect("症例が読めない");
    play(&mut sim, 33);
    finish(&mut sim);
    let replay = sim.replay();
    assert_eq!(replay.seed, "20261213");
    assert_eq!(replay.end_tick, 60_000);
    assert_eq!(replay.commands.len(), 4);
    assert_eq!(replay.checkpoints.len(), 6);
    assert_eq!(replay.checkpoints[0].tick, 10_000);

    // JSON にして戻しても同じ
    let json = serde_json::to_string(&replay).expect("JSON にできない");
    let parsed: ReplayCore = serde_json::from_str(&json).expect("JSON から戻せない");
    assert_eq!(parsed, replay);

    let outcome = run_replay(&scenario, &parsed).expect("リプレイを流せない");
    assert!(outcome.checkpoints_match);
    assert_eq!(outcome.state_hash, sim.state_hash());
    assert_eq!(outcome.metrics, sim.metrics());
    assert_eq!(outcome.metrics.settings_changes, 3);
    assert_eq!(outcome.metrics.finished_tick, Some(60_000));

    // 操作の刻みを途中の記録(10,000 刻み)の後ろへずらすと、途中のハッシュが合わない
    let mut tampered = replay.clone();
    tampered.commands[0].tick += 5000;
    let outcome = run_replay(&scenario, &tampered).expect("リプレイを流せない");
    assert!(!outcome.checkpoints_match);
    // 同じ呼吸の呼気の中で 1 刻みずらすだけなら、1 回換気量・回数は次の吸気から効くので、状態は変わらない
    let mut shifted = replay.clone();
    shifted.commands[0].tick += 1;
    let outcome = run_replay(&scenario, &shifted).expect("リプレイを流せない");
    assert!(outcome.checkpoints_match);
    assert_eq!(outcome.state_hash, sim.state_hash());
    // 終えた刻みより後を記録したリプレイは、エラー
    let mut too_long = replay.clone();
    too_long.end_tick += 10;
    assert!(matches!(
        run_replay(&scenario, &too_long),
        Err(SimError::Replay(_))
    ));
    let mut bad_seed = replay;
    bad_seed.seed = "abc".to_string();
    assert!(matches!(
        run_replay(&scenario, &bad_seed),
        Err(SimError::Replay(_))
    ));
}

/// 準備の時間: 開始は刻み 0 で、準備の間の出来事・波形・指標・リプレイの記録は残らない。
/// 最後の呼吸の測定値は残っていて、開始の直後から画面に値が出る
#[test]
fn warmup_is_silent_but_leaves_measurements() {
    assert_eq!(WARMUP_TICKS, 60_000);
    let mut sim = sim(&fixture("normal"));
    assert_eq!(sim.tick(), 0);
    assert!(sim.take_samples().is_empty());
    let metrics = sim.metrics();
    assert_eq!((metrics.breaths, metrics.settings_changes), (0, 0));
    assert_eq!(metrics.max_peak_ccm, None);
    let replay = sim.replay();
    assert!(replay.commands.is_empty() && replay.checkpoints.is_empty());
    assert_eq!(replay.end_tick, 0);

    let view = sim.view();
    let last = view.last_breath.expect("最後の呼吸の測定値が無い");
    println!("開始の直後の測定値: {last:?} {:?}", view.trend);
    assert!((450..=470).contains(&last.vti_ml));
    // 呼気相の基礎流(流量トリガーで 4 L/min)が呼気弁(2.0 cmH2O/(L/s))を通るので、呼気の終わりの圧は
    // 設定の PEEP より 0.067 L/s × 2.0 = 0.13 cmH2O 高い
    assert!((508..=518).contains(&last.peep_ccm));
    let trend = view.trend.expect("分時換気量が無い");
    assert_eq!(trend.rate_total_bpm, 12);
    assert!((5300..=5700).contains(&trend.minute_volume_mlpm));

    // 準備の間の出来事は返らない。開始の後の最初の呼吸は、準備の時間から続く周期どおりに終わる
    let events = sim.step(5000).expect("数値の異常");
    let ends: Vec<u64> = events
        .iter()
        .filter_map(|e| match e {
            Event::BreathEnd { tick, .. } => Some(*tick),
            _ => None,
        })
        .collect();
    assert_eq!(ends, vec![5000]);
    assert_eq!(sim.metrics().breaths, 1);
}

/// 開始の状態は落ち着いている: 吐ききれずに残る量がある症例でも、開始の後の呼吸どうしで量が変わらない
#[test]
fn starts_from_a_settled_state() {
    let mut scenario = linear(60.0, 25.0, 25.0);
    set(
        &mut scenario,
        "/machine/settings",
        json!({ "mode": "VCV", "vt_ml": 450, "rate_bpm": 24, "ti_ms": 1000 }),
    );
    set(
        &mut scenario,
        "/machine/alarm_limits",
        json!({ "paw_high_ccm": 6000 }),
    );
    let mut sim = sim(&scenario);
    run_to_breath_start(&mut sim);
    let first = record_breath(&mut sim);
    let later = settled_breath(&mut sim, 6);
    let trapped_ml =
        (first.lung_start_l - sim.debug_plant().lung.compartments[0].static_volume_l(5.0)) * 1000.0;
    println!(
        "開始の直後の呼吸 {:?}・7 呼吸後 {:?}・残っている量 {trapped_ml:.1} mL",
        first.measure, later.measure
    );
    assert!(trapped_ml > 100.0);
    assert!((first.lung_start_l - later.lung_start_l).abs() * 1000.0 < 1.0);
    assert!((first.measure.peak_ccm - later.measure.peak_ccm).abs() <= 3);
    assert_eq!(first.measure.vte_ml, later.measure.vte_ml);
}

/// 波形: 10 ms ごとに 7 チャンネル(気道内圧・流量・換気量・CO2・食道内圧・Pmus・肺胞内圧)
#[test]
fn waveform_samples() {
    let mut sim = sim(&fixture("normal"));
    sim.step(5000).expect("数値の異常");
    let samples = sim.take_samples();
    assert_eq!(samples.len(), 500 * CHANNELS);
    assert!(sim.take_samples().is_empty());
    assert!(samples.iter().all(|v| v.is_finite()));
    let channel =
        |index: usize| -> Vec<f32> { samples.chunks(CHANNELS).map(|s| s[index]).collect() };
    let max = |values: &[f32]| values.iter().cloned().fold(f32::MIN, f32::max);
    let min = |values: &[f32]| values.iter().cloned().fold(f32::MAX, f32::min);
    let (paw, flow, volume) = (channel(0), channel(1), channel(2));
    // 正常肺・460 mL・吸気 1.0 秒(27.6 L/min)・PEEP 5
    assert!(max(&paw) > 12.0 && max(&paw) < 20.0 && min(&paw) > 4.5);
    assert!(max(&flow) > 26.0 && max(&flow) < 31.0 && min(&flow) < -20.0);
    assert!(max(&volume) > 440.0 && max(&volume) < 475.0 && min(&volume) > -5.0);
    // CO2 と Pmus は、まだ 0
    assert!(channel(3).iter().all(|&v| v == 0.0));
    assert!(channel(5).iter().all(|&v| v == 0.0));
    // 食道内圧(胸腔内圧)は肺胞内圧より低く、吸気で上がる。肺胞内圧は気道内圧のピークより低い
    let (pes, palv) = (channel(4), channel(6));
    assert!(pes.iter().zip(&palv).all(|(a, b)| a < b));
    assert!(max(&pes) - min(&pes) > 1.5);
    assert!(max(&palv) < max(&paw) && max(&palv) > 9.0);
}

/// 症例の検査: 知らない項目・範囲の外・区画の取り分はエラー。`debrief` と `exam_topics` は読み飛ばす
#[test]
fn scenario_validation() {
    let load = |scenario: &serde_json::Value| Sim::new(&scenario.to_string(), 1);
    // そのままなら読める(debrief・exam_topics あり)。無くても読める
    assert!(load(&fixture("normal")).is_ok());
    let mut bare = fixture("normal");
    for key in ["debrief", "exam_topics"] {
        bare.as_object_mut().expect("オブジェクト").remove(key);
    }
    assert!(load(&bare).is_ok());
    let mut odd = fixture("normal");
    set(&mut odd, "/debrief", json!([1, { "x": null }]));
    assert!(load(&odd).is_ok());

    let broken: [(&str, serde_json::Value); 18] = [
        ("/unknown", json!(1)),
        ("/efforts", json!({ "f0": 12 })),
        ("/lung/hysteresis", json!(true)),
        // まだ無い設定項目(NPPV の IPAP)
        ("/machine/settings/ipap_ccm", json!(800)),
        ("/sim", json!("pacemaker")),
        ("/kind", json!("exam")),
        ("/version", json!(0)),
        ("/patient/height_cm", json!(100)),
        ("/patient/sex", json!("x")),
        ("/lung/b_ml", json!(100)),
        ("/lung/d_ccm", json!(0)),
        ("/lung/compartments", json!([])),
        (
            "/lung/compartments",
            json!([{ "w_pct": 50 }, { "w_pct": 40 }]),
        ),
        (
            "/lung/compartments",
            json!([{ "w_pct": 40 }, { "w_pct": 30 }, { "w_pct": 30 }]),
        ),
        ("/chest_wall/compliance_ulpc", json!(1000)),
        ("/tube/id_dmm", json!(30)),
        ("/tube/humidifier", json!({ "type": "hme" })),
        ("/circuit/cc_ulpc", json!(5000)),
    ];
    for (pointer, value) in broken {
        let mut scenario = fixture("normal");
        set(&mut scenario, pointer, value.clone());
        assert!(
            matches!(load(&scenario), Err(SimError::Scenario(_))),
            "{pointer} = {value} が通った"
        );
    }
    // 狭くなった内腔の径は、内径より大きくできない
    let mut scenario = fixture("normal");
    set(&mut scenario, "/tube/deff_dmm", 85);
    assert!(matches!(load(&scenario), Err(SimError::Scenario(_))));
    set(&mut scenario, "/tube/deff_dmm", 60);
    assert!(load(&scenario).is_ok());
    assert!(matches!(Sim::new("{", 1), Err(SimError::Scenario(_))));
}

/// 内腔が狭くなる・人工鼻が付くと、同じ量規定の呼吸でピーク圧が上がる
#[test]
fn narrow_tube_and_hme_raise_peak_pressure() {
    let peak = |scenario: &serde_json::Value| {
        let mut sim = sim(scenario);
        settled_breath(&mut sim, 0).measure.peak_ccm
    };
    let base = fixture("normal");
    let mut narrow = base.clone();
    set(&mut narrow, "/tube/deff_dmm", 60);
    let mut hme = base.clone();
    set(
        &mut hme,
        "/tube/humidifier",
        json!({ "type": "hme", "rhme_cres": 300 }),
    );
    let (p_base, p_narrow, p_hme) = (peak(&base), peak(&narrow), peak(&hme));
    println!("ピーク圧: 元 {p_base}・内腔 6.0 mm {p_narrow}・人工鼻 3.0 {p_hme}");
    // 人工鼻 3 cmH2O/(L/s) × 0.46 L/s = 1.38 cmH2O
    assert!((p_hme - p_base - 138).abs() <= 8);
    assert!(p_narrow > p_base + 300);
}

/// 連続量が有限でなくなったら、エラーで止まる。その後は、進めても操作しても同じエラー
#[test]
fn stops_on_non_finite_state() {
    let mut sim = sim(&fixture("normal"));
    sim.step(100).expect("数値の異常");
    sim.debug_corrupt();
    assert!(matches!(sim.step(10), Err(SimError::Numeric(_))));
    let tick = sim.tick();
    assert!(matches!(sim.step(10), Err(SimError::Numeric(_))));
    assert_eq!(sim.tick(), tick);
    assert!(matches!(
        sim.apply_json(r#"{"type":"finish"}"#),
        Err(SimError::Numeric(_))
    ));
}
