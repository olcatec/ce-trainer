//! アラームの一覧と、肺保護の指標(docs/models/ventilator.md「アラーム」「採点」)。
//! 無呼吸のアラーム(バックアップ換気)は `support.rs` で確かめる。

mod common;

use common::*;
use serde_json::{Value, json};
use sim_ventilator::machine::CycledBy;
use sim_ventilator::machine::alarm::{AlarmKind, Priority};
use sim_ventilator::{Event, Sim};

/// 正常肺・努力なしの量規定(1 回換気量 450 mL・回数 12 /分・PEEP 5)
fn base() -> Value {
    let mut scenario = fixture("normal");
    set(
        &mut scenario,
        "/machine/settings",
        json!({ "mode": "VCV", "vt_ml": 450, "rate_bpm": 12, "peep_ccm": 500 }),
    );
    scenario
}

fn set_limits(sim: &mut Sim, change: Value) {
    let mut command = change;
    set(&mut command, "/type", "set_alarm_limits");
    sim.apply_json(&command.to_string())
        .unwrap_or_else(|e| panic!("上下限を変えられない: {e}"));
}

/// `ticks` 刻み進めて、`kind` のアラームの開始・終了(始まりからの刻み・開始か)と、その間に終わった呼吸の刻みを返す
fn watch(sim: &mut Sim, ticks: u32, kind: AlarmKind) -> (Vec<(u64, bool)>, Vec<u64>) {
    let from = sim.tick();
    let events = sim.step(ticks).expect("数値の異常");
    let log = alarm_log(&events)
        .into_iter()
        .filter(|(_, k, _)| *k == kind)
        .map(|(tick, _, started)| (tick - from, started))
        .collect();
    let ends = breath_ends(&events).iter().map(|e| e.0 - from).collect();
    (log, ends)
}

/// 症例に書かなかった上下限は、症例の始めの値から決まる。書いた上下限は、そのまま
#[test]
fn default_limits_come_from_the_start_values() {
    let sim = sim(&base());
    let limits = sim.view().alarm_limits;
    let last = sim.view().last_breath.expect("準備の最後の呼吸");
    let trend = sim.view().trend.expect("分時換気量");
    println!(
        "始めの値: ピーク圧 {} ・呼気の量 {} mL・分時換気量 {} mL/min → 既定の上下限 {limits:?}",
        last.peak_ccm, last.vte_ml, trend.minute_volume_mlpm
    );
    let round = |value: f64, step: f64| ((value / step).round() * step) as u32;
    let mv = f64::from(trend.minute_volume_mlpm);
    let vt = f64::from(last.vte_ml);
    // 気道内圧の上限 = ピーク圧 + 10・下限 = ピーク圧の 70 %(安全対策マニュアルの目安。1 cmH2O に丸める)
    let peak = f64::from(last.peak_ccm);
    assert_eq!(
        limits.paw_high_ccm,
        Some(round(peak + 1000.0, 100.0) as i32)
    );
    assert_eq!(limits.paw_low_ccm, Some(round(peak * 0.7, 100.0) as i32));
    assert_eq!(limits.mv_high_mlpm, Some(round(mv * 1.4, 100.0)));
    assert_eq!(limits.mv_low_mlpm, Some(round(mv * 0.7, 100.0)));
    assert_eq!(limits.vt_high_ml, Some(round(vt * 1.6, 10.0)));
    assert_eq!(limits.vt_low_ml, Some(round(vt * 0.6, 10.0)));
    assert_eq!(limits.rate_high_bpm, Some(35));
    assert_eq!(limits.etco2_high_dmmhg, Some(550));
    assert_eq!(limits.etco2_low_dmmhg, Some(280));
    assert_eq!(limits.spo2_low_permil, Some(900));
    // 落ち着いた症例の始めには、何も鳴っていない
    assert!(sim.view().alarms.is_empty());

    // 症例が書いた項目は、そのまま。書かなかった項目だけ、既定に決まる
    let mut scenario = base();
    set(
        &mut scenario,
        "/machine/alarm_limits",
        json!({ "paw_high_ccm": 3500, "paw_low_ccm": 0, "mv_low_mlpm": 3000, "vt_high_ml": 900, "rate_high_bpm": 30 }),
    );
    let written = common::sim(&scenario).view().alarm_limits;
    println!("症例が書いた上下限: {written:?}");
    assert_eq!(written.paw_high_ccm, Some(3500));
    assert_eq!(written.paw_low_ccm, Some(0));
    assert_eq!(written.mv_low_mlpm, Some(3000));
    assert_eq!(written.vt_high_ml, Some(900));
    assert_eq!(written.rate_high_bpm, Some(30));
    assert_eq!(written.mv_high_mlpm, limits.mv_high_mlpm);
    assert_eq!(written.vt_low_ml, limits.vt_low_ml);
}

/// 気道内圧の上限: 達した刻みに吸気を打ち切り、アラームが鳴る。上限を上げると、その場で止む
#[test]
fn paw_high_cuts_the_inspiration() {
    // 1 回換気量 800 mL(ピーク圧 18 cmH2O 前後。上限をピーク圧より下げても、PEEP より十分上に置けるように)
    let mut scenario = base();
    set(&mut scenario, "/machine/settings/vt_ml", 800);
    set(
        &mut scenario,
        "/machine/alarm_limits",
        json!({ "vt_high_ml": 1500, "mv_high_mlpm": 20_000 }),
    );
    let mut sim = sim(&scenario);
    let normal = settled_breath(&mut sim, 0);
    // 上限を、ピーク圧より 3 cmH2O 低くする(100 の刻みに丸める)
    let limit_ccm = (normal.measure.peak_ccm - 300) / 100 * 100;
    set_limits(&mut sim, json!({ "paw_high_ccm": limit_ccm }));
    let from = sim.tick();
    let events = sim.step(12_000).expect("数値の異常");
    let log = alarm_log(&events);
    let cut: Vec<_> = breath_ends(&events)
        .into_iter()
        .filter(|(_, cycled_by, _)| *cycled_by == CycledBy::PressureLimit)
        .collect();
    let (_, _, measure) = cut[0];
    println!(
        "気道内圧の上限 {limit_ccm}(元のピーク圧 {}・吸気の量 {}): 打ち切った呼吸 {} 回・ピーク圧 {}・吸気の時間 {} ms・吸気の量 {} mL・アラーム {:?}",
        normal.measure.peak_ccm,
        normal.measure.vti_ml,
        cut.len(),
        measure.peak_ccm,
        measure.insp_ms,
        measure.vti_ml,
        log.iter()
            .map(|(t, k, s)| (t - from, *k, *s))
            .collect::<Vec<_>>()
    );
    assert_eq!(cut.len(), 2);
    // 達した刻みに打ち切るので、ピーク圧は上限から 0.5 cmH2O より上には行かない
    assert!(measure.peak_ccm >= limit_ccm && measure.peak_ccm < limit_ccm + 50);
    assert!(measure.insp_ms < normal.measure.insp_ms && measure.vti_ml < normal.measure.vti_ml);
    assert!(log.iter().any(|(_, k, s)| *k == AlarmKind::PawHigh && *s));
    assert_eq!(sim.view().alarms.first(), Some(&AlarmKind::PawHigh));
    assert_eq!(sim.view().alarm_status[0].priority, Priority::High);
    assert_eq!(sim.metrics().pressure_limit_breaths, 2);

    // 上限を元に戻す: 最後の呼吸のピーク圧より上なので、その場で止む
    let changed_tick = sim.tick();
    set_limits(&mut sim, json!({ "paw_high_ccm": 4000 }));
    assert!(!sim.view().alarms.contains(&AlarmKind::PawHigh));
    let events = sim.step(12_000).expect("数値の異常");
    // 変えた時に続いていた呼吸(打ち切った吸気の後の呼気)の次からは、打ち切らない
    assert!(
        breath_ends(&events)
            .iter()
            .skip(1)
            .all(|e| e.1 == CycledBy::Time)
    );
    // (打ち切った 3 呼吸は呼気の量が下限を下回るので、1 回換気量の下限も 1 呼吸だけ鳴る。ここでは上限だけを見る)
    let high: Vec<_> = alarm_log(&events)
        .into_iter()
        .filter(|(_, kind, _)| *kind == AlarmKind::PawHigh)
        .collect();
    assert_eq!(high, vec![(changed_tick, AlarmKind::PawHigh, false)]);
    let alarms = sim.metrics().alarms;
    println!(
        "  指標: 回数 {}・鳴っていた時間 {} ms・上下限の変更 {:?}",
        alarms.paw_high_count, alarms.paw_high_ms, alarms.limit_change_ticks
    );
    assert_eq!(alarms.paw_high_count, 1);
    assert!(alarms.paw_high_ms > 5000 && alarms.paw_high_ms < 12_000);
    assert_eq!(alarms.limit_changes, 2);
    assert_eq!(alarms.limit_change_ticks.len(), 2);
}

/// 気道内圧の下限: 2 呼吸続けてピーク圧が届かないと鳴る。上下限を合わせ直すと、その場で止む
#[test]
fn paw_low_after_two_breaths_and_stops_when_the_limit_is_fixed() {
    let mut sim = sim(&base());
    let normal = settled_breath(&mut sim, 0);
    let above_ccm = (normal.measure.peak_ccm + 300) / 100 * 100;
    set_limits(&mut sim, json!({ "paw_low_ccm": above_ccm }));
    let (log, ends) = watch(&mut sim, 20_000, AlarmKind::PawLow);
    println!(
        "気道内圧の下限 {above_ccm}(ピーク圧 {}): 呼吸の終わり {ends:?}・アラーム {log:?}",
        normal.measure.peak_ccm
    );
    // 変えた後に終わった 2 つ目の呼吸で鳴る
    assert_eq!(log, vec![(ends[1], true)]);
    assert!(sim.view().alarms.contains(&AlarmKind::PawLow));
    // 下限を、ピーク圧より下に直す
    let from = sim.tick();
    set_limits(&mut sim, json!({ "paw_low_ccm": 800 }));
    let events = sim.step(1).expect("数値の異常");
    assert!(alarm_log(&events).contains(&(from, AlarmKind::PawLow, false)));
    assert!(events.contains(&Event::AlarmLimitsChanged { tick: from }));
    assert!(sim.view().alarms.is_empty());
    // 下限 0 は、鳴らない
    set_limits(&mut sim, json!({ "paw_low_ccm": 0 }));
    set_settings(&mut sim, json!({ "vt_ml": 100 }));
    let (log, _) = watch(&mut sim, 30_000, AlarmKind::PawLow);
    assert!(log.is_empty());
}

/// 分時換気量(高・低)と呼吸回数(高): 呼吸の終わりの値で鳴り、範囲に戻った呼吸の終わりで止む
#[test]
fn minute_volume_and_rate_alarms() {
    let mut sim = sim(&base());
    let limits = sim.view().alarm_limits;
    // 高: 回数 12 → 20(分時換気量 5.4 → 9.0 L/min。上限 7.6)
    set_settings(&mut sim, json!({ "rate_bpm": 20 }));
    let (high_on, _) = watch(&mut sim, 60_000, AlarmKind::MvHigh);
    let mv_high = sim.view().trend.map(|t| t.minute_volume_mlpm);
    set_settings(&mut sim, json!({ "rate_bpm": 12 }));
    let (high_off, _) = watch(&mut sim, 90_000, AlarmKind::MvHigh);
    // 低: 回数 12 → 6(2.7 L/min。下限 3.8)
    set_settings(&mut sim, json!({ "rate_bpm": 6 }));
    let (low_on, _) = watch(&mut sim, 90_000, AlarmKind::MvLow);
    let mv_low = sim.view().trend.map(|t| t.minute_volume_mlpm);
    set_settings(&mut sim, json!({ "rate_bpm": 12 }));
    let (low_off, _) = watch(&mut sim, 90_000, AlarmKind::MvLow);
    println!(
        "分時換気量(上限 {:?}・下限 {:?}): 回数 20 → {mv_high:?} mL/min・鳴る {high_on:?}・回数 12 に戻す → {high_off:?}。回数 6 → {mv_low:?}・鳴る {low_on:?}・戻す → {low_off:?}",
        limits.mv_high_mlpm, limits.mv_low_mlpm
    );
    assert!(matches!(high_on[..], [(_, true)]));
    assert!(matches!(high_off[..], [(_, false)]));
    assert!(matches!(low_on[..], [(_, true)]));
    assert!(matches!(low_off[..], [(_, false)]));

    // 呼吸回数: 回数 40(上限 35)。1 回換気量は下げて、分時換気量のアラームと分ける
    set_settings(
        &mut sim,
        json!({ "rate_bpm": 40, "vt_ml": 150, "ti_ms": 500 }),
    );
    let (rate_on, _) = watch(&mut sim, 60_000, AlarmKind::RateHigh);
    let rate = sim.view().trend.map(|t| t.rate_total_bpm);
    // 上限を 45 に上げると、その場で止む
    let from = sim.tick();
    set_limits(&mut sim, json!({ "rate_high_bpm": 45 }));
    let events = sim.step(1).expect("数値の異常");
    println!("呼吸回数(上限 35): 回数 40 → {rate:?} /分・鳴る {rate_on:?}・上限 45 → その場で止む");
    assert!(matches!(rate_on[..], [(_, true)]));
    assert!(alarm_log(&events).contains(&(from, AlarmKind::RateHigh, false)));
    // 上限を 38 に戻すと、その場で鳴る(次の呼吸を待たない)
    let from = sim.tick();
    set_limits(&mut sim, json!({ "rate_high_bpm": 38 }));
    let events = sim.step(1).expect("数値の異常");
    assert!(alarm_log(&events).contains(&(from, AlarmKind::RateHigh, true)));
    let alarms = sim.metrics().alarms;
    assert_eq!(
        (
            alarms.mv_high_count,
            alarms.mv_low_count,
            alarms.rate_high_count
        ),
        (1, 1, 2)
    );
    assert!(alarms.mv_high_ms > 0 && alarms.mv_low_ms > 0 && alarms.rate_high_ms > 0);
}

/// 1 回換気量(高・低): 呼気の量が 3 呼吸続けて外れると鳴り、範囲に戻った呼吸で止む
#[test]
fn tidal_volume_alarms_after_three_breaths() {
    let mut sim = sim(&base());
    let limits = sim.view().alarm_limits;
    run_to_breath_start(&mut sim);
    // 高: 450 → 800 mL(上限 720)。設定は次の吸気から効くので、変えた後に終わる 1 つ目の呼吸は元の量
    set_settings(&mut sim, json!({ "vt_ml": 800 }));
    let (high_on, ends) = watch(&mut sim, 30_000, AlarmKind::VtHigh);
    println!(
        "1 回換気量の上限 {:?}: 800 mL にする → 呼吸の終わり {ends:?}・鳴る {high_on:?}",
        limits.vt_high_ml
    );
    assert_eq!(high_on, vec![(ends[3], true)]);
    assert_eq!(
        sim.view().alarm_status.last().map(|s| s.priority),
        Some(Priority::Medium)
    );
    set_settings(&mut sim, json!({ "vt_ml": 450 }));
    let (high_off, ends) = watch(&mut sim, 30_000, AlarmKind::VtHigh);
    println!("  450 mL に戻す → 呼吸の終わり {ends:?}・止む {high_off:?}");
    assert_eq!(high_off, vec![(ends[1], false)]);

    // 低: 450 → 200 mL(下限 270)
    run_to_breath_start(&mut sim);
    set_settings(&mut sim, json!({ "vt_ml": 200 }));
    let (low_on, ends) = watch(&mut sim, 30_000, AlarmKind::VtLow);
    println!(
        "1 回換気量の下限 {:?}: 200 mL にする → 呼吸の終わり {ends:?}・鳴る {low_on:?}",
        limits.vt_low_ml
    );
    assert_eq!(low_on, vec![(ends[3], true)]);
    // 下限を 150 に下げると、その場で止む
    let from = sim.tick();
    set_limits(&mut sim, json!({ "vt_low_ml": 150 }));
    let events = sim.step(1).expect("数値の異常");
    assert!(alarm_log(&events).contains(&(from, AlarmKind::VtLow, false)));
    let alarms = sim.metrics().alarms;
    assert_eq!((alarms.vt_high_count, alarms.vt_low_count), (1, 1));
}

/// 消音は 120 秒。鳴っているかどうかは変えない(回数と時間は数え続ける)
#[test]
fn silence_lasts_120_seconds() {
    let mut sim = sim(&base());
    // 下限は上限より低くしか置けないので、上限も上げてから下限をピーク圧より上にする
    set_limits(
        &mut sim,
        json!({ "paw_high_ccm": 4000, "paw_low_ccm": 3000 }),
    );
    sim.step(15_000).expect("数値の異常");
    assert!(sim.view().alarms.contains(&AlarmKind::PawLow));
    assert_eq!(sim.view().silence_left_ms, None);
    command(&mut sim, r#"{"type":"silence_alarm"}"#);
    assert_eq!(sim.view().silence_left_ms, Some(120_000));
    sim.step(1000).expect("数値の異常");
    assert_eq!(sim.view().silence_left_ms, Some(119_000));
    assert!(sim.view().alarms.contains(&AlarmKind::PawLow));
    sim.step(118_999).expect("数値の異常");
    assert_eq!(sim.view().silence_left_ms, Some(1));
    sim.step(1).expect("数値の異常");
    assert_eq!(sim.view().silence_left_ms, None);
    // 押し直すと、そこから 120 秒
    command(&mut sim, r#"{"type":"silence_alarm"}"#);
    sim.step(60_000).expect("数値の異常");
    command(&mut sim, r#"{"type":"silence_alarm"}"#);
    assert_eq!(sim.view().silence_left_ms, Some(120_000));
    let alarms = sim.metrics().alarms;
    println!(
        "消音: 回数 {}・気道内圧の下限の鳴っていた時間 {} ms(消音の間も数える)",
        alarms.silences, alarms.paw_low_ms
    );
    assert_eq!(alarms.silences, 3);
    assert_eq!(alarms.paw_low_count, 1);
    assert!(alarms.paw_low_ms > 180_000);
}

/// 上下限の確定は、範囲・刻みに当たれば、何も変えない(設定との関係では弾かない)
#[test]
fn rejected_limits_change_nothing() {
    let mut sim = sim(&base());
    let before = sim.view().alarm_limits;
    let hash = sim.state_hash();
    for (change, why) in [
        // 範囲の外・刻みに合わない
        (
            json!({ "type": "set_alarm_limits", "paw_high_ccm": 9000 }),
            "範囲",
        ),
        (
            json!({ "type": "set_alarm_limits", "vt_low_ml": 255 }),
            "刻み",
        ),
        // 1 つでも通らなければ、ほかの項目も変えない
        (
            json!({ "type": "set_alarm_limits", "rate_high_bpm": 30, "paw_high_ccm": 950 }),
            "まとめて",
        ),
        (json!({ "type": "set_alarm_limits" }), "変える項目が無い"),
        (
            json!({ "type": "set_alarm_limits", "fio2_low_pct": 30 }),
            "知らない項目",
        ),
    ] {
        let result = sim.apply_json(&change.to_string());
        println!(
            "通らない上下限({why}): {:?}",
            result.as_ref().err().map(ToString::to_string)
        );
        assert!(result.is_err(), "{why}");
    }
    assert_eq!(sim.view().alarm_limits, before);
    assert_eq!(sim.state_hash(), hash);
    assert_eq!(sim.metrics().alarms.limit_changes, 0);
    assert!(sim.replay().commands.is_empty());
}

/// 気道内圧の上限とぶつかる設定・上下限も受け付ける(オーナー決定 2026-12-13。学習者が上限を合わせ直す)。
/// 上限 ≤ PEEP になっても止まらず、数値も崩れず、吸気は毎回上限で打ち切られて上限のアラームが鳴る。
/// 上限を合わせ直すと、その場で止み、次の呼吸から元に戻る
#[test]
fn limit_at_or_below_peep_is_accepted_and_alarms() {
    let mut sim = sim(&base());
    // 上限 10(= PEEP 5 + 5)も、PEEP 15(上限より上)も通る
    set_limits(&mut sim, json!({ "paw_high_ccm": 1000 }));
    run_to_breath_start(&mut sim);
    set_settings(&mut sim, json!({ "peep_ccm": 1500 }));
    assert_eq!(
        (
            sim.view().settings.peep_ccm,
            sim.view().alarm_limits.paw_high_ccm
        ),
        (1500, Some(1000))
    );
    let events = sim.step(30_000).expect("数値の異常");
    let ends = breath_ends(&events);
    let cut: Vec<_> = ends
        .iter()
        .filter(|e| e.1 == CycledBy::PressureLimit)
        .collect();
    println!(
        "上限 10・PEEP 15: 30 秒の呼吸 {} 回(打ち切り {} 回)・最後の呼吸 {:?}・アラーム {:?}",
        ends.len(),
        cut.len(),
        ends.last().map(|e| e.2),
        sim.view().alarms
    );
    // 時間で始まる呼吸は回数 12 のまま(1 刻みで打ち切られても、吸気が詰まって続かない)
    assert!((5..=7).contains(&ends.len()), "{}", ends.len());
    // 変えた時の呼吸(PEEP を上げる前に始まった吸気)の後は、すべて上限で打ち切られ、吸気はほとんど入らない
    assert!(ends.iter().skip(1).all(|e| e.1 == CycledBy::PressureLimit));
    assert!(
        cut.iter()
            .skip(1)
            .all(|e| e.2.vti_ml < 50 && e.2.insp_ms < 50)
    );
    assert!(sim.view().alarms.contains(&AlarmKind::PawHigh));
    // 呼気の圧は PEEP 15 に保たれる(呼気の圧は上限で打ち切らない)
    run_to_breath_start(&mut sim);
    sim.step(4000).expect("数値の異常");
    let py_ccm = sim.debug_sensed().py_ccm;
    assert!((py_ccm - 1500).abs() <= 100, "{py_ccm}");

    // 上限を合わせ直す: 最後の呼吸のピーク圧より上なので、その場で止む
    set_limits(&mut sim, json!({ "paw_high_ccm": 3500 }));
    assert!(!sim.view().alarms.contains(&AlarmKind::PawHigh));
    let events = sim.step(20_000).expect("数値の異常");
    let ends = breath_ends(&events);
    assert!(ends.iter().skip(1).all(|e| e.1 == CycledBy::Time));
    let last = ends.last().expect("呼吸の終わり").2;
    assert!((420..=480).contains(&last.vti_ml), "{last:?}");
    assert_eq!(sim.metrics().alarms.paw_high_count, 1);
}

/// 自発呼吸の CPAP(PSV の PS 0)で、上限より高い CPAP にしても止まらない。患者のトリガーの度に上限で打ち切られ、
/// 上限のアラームが鳴る(吸気の終わりから 150 ms のトリガーの受け付けない時間で、呼吸の数は限られる)
#[test]
fn cpap_above_the_limit_keeps_running() {
    let mut scenario = fixture("effort-psv");
    set(
        &mut scenario,
        "/machine/settings",
        json!({ "mode": "PSV", "ps_ccm": 0, "peep_ccm": 500 }),
    );
    let mut sim = sim(&scenario);
    let limit = sim.view().alarm_limits.paw_high_ccm.expect("既定の上限");
    // vt-021 の模範と同じ CPAP 5 → 10。既定の上限(始めのピーク圧 + 10)によっては上限 ≤ CPAP + 5
    set_settings(&mut sim, json!({ "peep_ccm": 1000 }));
    // 上限を CPAP より下げるのも通る
    set_limits(&mut sim, json!({ "paw_high_ccm": 1000 }));
    let events = sim.step(60_000).expect("数値の異常");
    let ends = breath_ends(&events);
    let view = sim.view();
    println!(
        "CPAP 10・上限 10(既定の上限 {limit}): 60 秒の呼吸 {} 回・最後の呼吸 {:?}・アラーム {:?}・回数 {:?}",
        ends.len(),
        ends.last().map(|e| e.2),
        view.alarms,
        view.trend.map(|t| t.rate_total_bpm)
    );
    assert!(!ends.is_empty() && ends.len() < 60 * 1000 / 150);
    assert!(ends.iter().any(|e| e.1 == CycledBy::PressureLimit));
    assert!(view.alarms.contains(&AlarmKind::PawHigh));
    // 合わせ直すと、止んで自発呼吸の CPAP に戻る
    set_limits(&mut sim, json!({ "paw_high_ccm": 2000 }));
    let events = sim.step(30_000).expect("数値の異常");
    let ends = breath_ends(&events);
    assert!(ends.iter().skip(1).all(|e| e.1 != CycledBy::PressureLimit));
    assert!(!sim.view().alarms.contains(&AlarmKind::PawHigh));
}

/// 肺保護の指標: 「最後の 60 秒」(その間に終わった呼吸の平均)と「全体の最悪」(値ごとの最高)。
/// 肺の中の値(プラトー圧に当たる値・総 PEEP・経肺圧)は、同じ刻みの肺の状態から計算した値と合う
#[test]
fn protection_metrics() {
    let mut sim = sim(&base());
    // 落ち着いた 1 呼吸を、1 刻みずつ追う
    run_to_breath_start(&mut sim);
    let lung = sim.debug_plant().lung.clone();
    let total_peep = lung.mean_palv_cmh2o(sim.debug_state().volumes_l(), 0.0);
    let mut plateau = f64::NAN;
    let mut transpulmonary = f64::NAN;
    let measure = loop {
        let was_insp = sim.view().phase == sim_ventilator::machine::Phase::Insp;
        let events = sim.step(1).expect("数値の異常");
        if was_insp && sim.view().phase == sim_ventilator::machine::Phase::Exp {
            let volumes = sim.debug_state().volumes_l();
            plateau = lung.mean_palv_cmh2o(volumes, 0.0);
            transpulmonary = lung.compartments[0].pl_cmh2o(volumes[0]);
        }
        if let Some((_, _, measure)) = breath_ends(&events).first() {
            break *measure;
        }
    };
    sim.step(70_000).expect("数値の異常");
    let metrics = sim.metrics().protection;
    let last = metrics.last.expect("最後の 60 秒");
    let worst = metrics.worst.expect("全体の最悪");
    let pbw_kg = f64::from(sim.view().pbw_g) / 1000.0;
    println!(
        "肺保護(VT 450・回数 12・PEEP 5。予測体重 {pbw_kg:.2} kg): 最後の 60 秒 {last:?}・全体の最悪 {worst:?}。\
         肺の状態から: プラトー圧に当たる値 {plateau:.3}・総 PEEP {total_peep:.3}・経肺圧 {transpulmonary:.3}・呼気の量 {} mL・ピーク圧 {}",
        measure.vte_ml, measure.peak_ccm
    );
    let near =
        |value_ccm: i32, expected: f64| (f64::from(value_ccm) / 100.0 - expected).abs() < 0.02;
    assert!(near(last.plateau_ccm, plateau));
    assert!(near(last.total_peep_ccm, total_peep));
    assert!(near(last.transpulmonary_ccm, transpulmonary));
    assert!(near(last.driving_ccm, plateau - total_peep));
    assert!(near(last.intrinsic_peep_ccm, total_peep - 5.0));
    assert_eq!(last.peak_ccm, measure.peak_ccm);
    // 予測体重あたりの 1 回換気量(0.1 mL/kg)
    let vt_per_pbw = f64::from(measure.vte_ml) / pbw_kg * 10.0;
    assert!(
        (f64::from(last.vt_per_pbw_dmlpkg) - vt_per_pbw).abs() <= 1.0,
        "{vt_per_pbw}"
    );
    // 落ち着いた呼吸だけなので、最悪も同じ(丸めの 0.01 まで)
    assert!((worst.plateau_ccm - last.plateau_ccm).abs() <= 1);
    assert_eq!(worst.vt_per_pbw_dmlpkg, last.vt_per_pbw_dmlpkg);

    // 1 回換気量を 700 mL に上げて 30 秒、450 に戻して 90 秒: 最悪は残り、最後の 60 秒は元に戻る
    set_settings(&mut sim, json!({ "vt_ml": 700 }));
    sim.step(30_000).expect("数値の異常");
    let during = sim.metrics().protection;
    set_settings(&mut sim, json!({ "vt_ml": 450 }));
    sim.step(90_000).expect("数値の異常");
    let after = sim.metrics().protection;
    let (after_last, after_worst) = (
        after.last.expect("最後の 60 秒"),
        after.worst.expect("全体の最悪"),
    );
    println!(
        "  VT 700 を 30 秒: 最後の 60 秒 {:?}。450 に戻して 90 秒: 最後の 60 秒 {after_last:?}・全体の最悪 {after_worst:?}",
        during.last
    );
    assert_eq!(after_last, last);
    assert!(
        after_worst.vt_per_pbw_dmlpkg > 100 && after_worst.plateau_ccm > last.plateau_ccm + 200
    );
    assert!(after_worst.driving_ccm > last.driving_ccm + 200);
    assert_eq!(Some(after_worst), during.worst);
    // 平均は、700 の呼吸と 450 の呼吸の間
    let mixed = during.last.expect("最後の 60 秒");
    assert!(mixed.plateau_ccm > last.plateau_ccm && mixed.plateau_ccm < after_worst.plateau_ccm);
}
