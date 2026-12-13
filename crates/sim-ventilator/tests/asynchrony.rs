//! 非同調の数え(docs/models/ventilator.md「非同調の数え方」)。仕組んだ条件でそれぞれの種類が数えられ、直す設定で消える。
//! 数え方の境目(刻み)は、単体テスト(`asynchrony::tests`)で確かめている。実測値は `--nocapture` で表示する。
//!
//! オートトリガーは、リーク・回路の水を足す手順まで、患者と回路からは出ない。ここでは「呼気の途中で PEEP を上げる」
//! (`tests/trigger.rs`)と、努力の無い患者で確かめる。

mod common;

use common::*;
use serde_json::{Value, json};
use sim_ventilator::Event;
use sim_ventilator::engine::SyncMetrics;

/// 症例を 60 秒流した後の、同調の指標
fn sync_after_60s(scenario: &Value) -> SyncMetrics {
    let mut sim = sim(scenario);
    let events = sim.step(60_000).expect("数値の異常");
    // 種類は、出来事として出さない(吸気の始まり・終わり・アラーム・バックアップ換気だけ)
    for event in &events {
        assert!(matches!(
            event,
            Event::BreathStart { .. }
                | Event::BreathEnd { .. }
                | Event::BackupStarted { .. }
                | Event::BackupEnded { .. }
                | Event::AlarmStarted { .. }
                | Event::AlarmEnded { .. }
        ));
    }
    sim.metrics().sync
}

fn events_total(sync: &SyncMetrics) -> u32 {
    sync.ineffective_efforts
        + sync.double_triggers
        + sync.auto_triggers
        + sync.early_cycles
        + sync.late_cycles
        + sync.flow_starvations
}

/// 非同調指数(0.1 %)= 非同調の数 ÷ (機械の呼吸の数 + 無効な吸気努力の数)
fn assert_index(sync: &SyncMetrics) {
    let denominator = sync.machine_breaths + sync.ineffective_efforts;
    let expected = (denominator > 0)
        .then(|| (2 * events_total(sync) * 1000 + denominator) / (2 * denominator));
    assert_eq!(sync.index_permil, expected, "{sync:?}");
}

/// 同調している呼吸(正常肺・PSV 8・努力 16 /分・10 cmH2O)では、何も数えない
#[test]
fn synchronous_breathing_counts_nothing() {
    let sync = sync_after_60s(&fixture("effort-psv"));
    println!("同調している PSV: {sync:?}");
    assert_eq!(events_total(&sync), 0);
    assert!((15..=17).contains(&sync.machine_breaths));
    assert_eq!(
        (sync.index_permil, sync.last_index_permil),
        (Some(0), Some(0))
    );
    // 努力の無い患者の強制換気でも、何も数えない
    let sync = sync_after_60s(&fixture("normal"));
    assert_eq!((events_total(&sync), sync.machine_breaths), (0, 12));
}

/// 無効な吸気努力: サポートが多すぎて(PS 20)1 回換気量が大きく、吐ききれずに内因性 PEEP が残る所へ、
/// 弱い努力(4 cmH2O・20 /分)が来ても、トリガーに届かない。PS を下げる(8)と、全部の努力でトリガーできる。
/// (線形の肺では、PEEP を足しても内因性 PEEP の分は埋まらない。流量制限を足す手順で、PEEP で直る症例を作る)
#[test]
fn ineffective_efforts_with_too_much_support() {
    let case = |ps_ccm: u32| {
        let mut scenario = linear_with_effort(80.0, 20.0, 20, 800, 400);
        set(
            &mut scenario,
            "/machine/settings",
            json!({ "mode": "PSV", "ps_ccm": ps_ccm, "psv_cycle_pct": 40 }),
        );
        sync_after_60s(&scenario)
    };
    let (too_much, fixed) = (case(2000), case(800));
    println!("無効な吸気努力 PS 20: {too_much:?}");
    println!("  PS 8 に下げる: {fixed:?}");
    assert!(too_much.ineffective_efforts >= 5);
    assert_eq!(too_much.auto_triggers, 0);
    // 努力 20 回のうち、機械の吸気になったのは一部だけ
    assert!(too_much.machine_breaths + too_much.ineffective_efforts >= 19);
    assert_eq!(fixed.ineffective_efforts, 0);
    assert_eq!(fixed.machine_breaths, 20);
    assert_index(&too_much);
    assert_index(&fixed);
}

/// ダブルトリガーと、終了が早い: 機械の吸気時間(0.5 秒)が、神経の吸気時間(1.5 秒)より短い。
/// 吸気が終わっても努力が続くので、同じ努力の間にもう 1 回トリガーされる。吸気時間を合わせる(1.5 秒)と消える
#[test]
fn double_trigger_and_early_cycle_with_short_inspiratory_time() {
    let case = |ti_ms: u32| {
        let mut scenario = linear_with_effort(50.0, 10.0, 10, 1500, 1500);
        set(
            &mut scenario,
            "/machine/settings",
            json!({ "mode": "PCV", "pinsp_ccm": 1000, "rate_bpm": 6, "ti_ms": ti_ms }),
        );
        sync_after_60s(&scenario)
    };
    let (short, matched) = (case(500), case(1500));
    println!("ダブルトリガー 吸気時間 0.5 秒: {short:?}");
    println!("  吸気時間 1.5 秒: {matched:?}");
    // 努力 10 回のそれぞれで、吸気が 2 回。1 回目は、神経の吸気の終わりより 1/3 以上早く終わる
    assert_eq!(short.double_triggers, 10);
    assert_eq!(short.early_cycles, 10);
    assert_eq!(short.machine_breaths, 20);
    assert_eq!(events_total(&matched), 0);
    assert_eq!(matched.machine_breaths, 10);
    assert_index(&short);
    // 20 ÷ 20 = 100 %
    assert_eq!(short.index_permil, Some(1000));
}

/// 終了が遅い: PSV の終了基準が低く(10 %)、時定数が長い(1.2 秒)と、努力が終わった後も機械の吸気が続く。
/// 終了基準を上げる(50 %)と消える
#[test]
fn late_cycle_with_low_cycle_criterion() {
    let case = |cycle_pct: u32| {
        let mut scenario = linear_with_effort(50.0, 20.0, 10, 600, 800);
        set(
            &mut scenario,
            "/machine/settings",
            json!({ "mode": "PSV", "ps_ccm": 1000, "psv_cycle_pct": cycle_pct }),
        );
        sync_after_60s(&scenario)
    };
    let (low, raised) = (case(10), case(50));
    println!("終了が遅い 終了基準 10 %: {low:?}");
    println!("  終了基準 50 %: {raised:?}");
    assert_eq!((low.late_cycles, low.machine_breaths), (10, 10));
    assert_eq!(events_total(&low), 10);
    assert_eq!(events_total(&raised), 0);
    assert_eq!(raised.machine_breaths, 10);
}

/// 流量の不足: 量規定の流量(18 L/min)が、患者の求める流量より少ないと、吸気の中ほどで圧が PEEP + 2 cmH2O を下回る。
/// 流量を上げる(1 回換気量 300 → 500 mL。30 L/min)か、圧規定にすると消える
#[test]
fn flow_starvation_with_low_flow() {
    let case = |settings: Value| {
        let mut scenario = linear_with_effort(50.0, 10.0, 10, 1000, 800);
        set(&mut scenario, "/machine/settings", settings);
        let mut sim = sim(&scenario);
        sim.step(60_000).expect("数値の異常");
        let sync = sim.metrics().sync;
        run_to_breath_start(&mut sim);
        let breath = record_breath(&mut sim);
        (sync, breath.sensed[499].py_ccm)
    };
    let (low, low_mid) = case(json!({ "mode": "VCV", "vt_ml": 300, "rate_bpm": 6, "ti_ms": 1000 }));
    let (more, more_mid) =
        case(json!({ "mode": "VCV", "vt_ml": 500, "rate_bpm": 6, "ti_ms": 1000 }));
    let (pressure, _) =
        case(json!({ "mode": "PCV", "pinsp_ccm": 1000, "rate_bpm": 6, "ti_ms": 1000 }));
    println!("流量の不足 18 L/min: 吸気の中ほどの圧 {low_mid}(PEEP + 2 = 700)・{low:?}");
    println!("  30 L/min: 吸気の中ほどの圧 {more_mid}・{more:?}");
    println!("  圧規定: {pressure:?}");
    assert!(low_mid < 700 && more_mid >= 700);
    // 努力 10 回のそれぞれが補助換気になり、その全部で数える
    assert_eq!((low.flow_starvations, low.machine_breaths), (10, 10));
    assert_eq!(more.flow_starvations, 0);
    assert_eq!(pressure.flow_starvations, 0);
    assert_eq!(events_total(&more), 0);
    assert_eq!(events_total(&pressure), 0);
}

/// 弱い努力(強さ 1 cmH2O 未満)は数えない: 鎮静 10 % で強さ 0.8 cmH2O。トリガーできなくても、無効な吸気努力にしない
#[test]
fn efforts_below_1_cmh2o_are_not_counted() {
    let mut scenario = effort_steady();
    set(&mut scenario, "/effort/pmus1_ccm", 800);
    set(&mut scenario, "/drive/sigma_pct", 10);
    set(
        &mut scenario,
        "/machine/settings",
        json!({ "mode": "PCV", "rate_bpm": 10, "flow_trigger_mlpm": 10_000 }),
    );
    let sync = sync_after_60s(&scenario);
    println!("強さ 0.8 cmH2O の努力: {sync:?}");
    assert_eq!(events_total(&sync), 0);
    assert_eq!(sync.machine_breaths, 10);
    // 鎮静 20 %(強さ 1.6 cmH2O)なら数える
    set(&mut scenario, "/drive/sigma_pct", 20);
    let sync = sync_after_60s(&scenario);
    println!("強さ 1.6 cmH2O の努力: {sync:?}");
    assert!(sync.ineffective_efforts >= 5);
}

/// 「最後」の非同調指数は、終える前の 60 秒: 設定を直してから 60 秒たつと 0 になる。全体の指数には、直す前の分が残る
#[test]
fn last_index_covers_the_final_60_seconds() {
    let mut scenario = linear_with_effort(50.0, 20.0, 10, 600, 800);
    set(
        &mut scenario,
        "/machine/settings",
        json!({ "mode": "PSV", "ps_ccm": 1000, "psv_cycle_pct": 10 }),
    );
    let mut sim = sim(&scenario);
    sim.step(60_000).expect("数値の異常");
    let before = sim.metrics().sync;
    assert_eq!(
        (before.index_permil, before.last_index_permil),
        (Some(1000), Some(1000))
    );
    set_settings(&mut sim, json!({ "psv_cycle_pct": 50 }));
    sim.step(30_000).expect("数値の異常");
    let half = sim.metrics().sync;
    sim.step(40_000).expect("数値の異常");
    let after = sim.metrics().sync;
    println!(
        "非同調指数: 直す前 {:?}/{:?}・直して 30 秒 {:?}/{:?}・70 秒 {:?}/{:?}(全体/最後)",
        before.index_permil,
        before.last_index_permil,
        half.index_permil,
        half.last_index_permil,
        after.index_permil,
        after.last_index_permil
    );
    assert_eq!(after.late_cycles, before.late_cycles);
    assert_eq!(after.last_index_permil, Some(0));
    let last_half = half.last_index_permil.expect("指数が無い");
    assert!((400..=600).contains(&last_half));
    assert_index(&after);
    assert!(after.index_permil.expect("指数が無い") < 500);
}

/// 流量の不足は、仕様書の表のとおり「量規定の吸気の中ほどで、気道内圧が PEEP + 2 cmH2O を下回った」だけで数える
/// (努力との照らし合わせは無い)。そのため、努力の無い患者でも、流量がとても少ない設定(200 mL を 3 秒で = 4 L/min)では数えられる
#[test]
fn flow_starvation_is_counted_from_pressure_alone() {
    let mut scenario = linear(100.0, 5.0, 5.0);
    set(
        &mut scenario,
        "/machine/settings",
        json!({ "mode": "VCV", "vt_ml": 200, "rate_bpm": 6, "ti_ms": 3000 }),
    );
    let mut sim = sim(&scenario);
    sim.step(60_000).expect("数値の異常");
    let sync = sim.metrics().sync;
    run_to_breath_start(&mut sim);
    let breath = record_breath(&mut sim);
    println!(
        "努力の無い患者・4 L/min: 吸気の中ほどの圧 {}(PEEP + 2 = 700)・{sync:?}",
        breath.sensed[1499].py_ccm
    );
    assert!(breath.sensed[1499].py_ccm < 700);
    assert_eq!((sync.flow_starvations, sync.machine_breaths), (6, 6));
}
