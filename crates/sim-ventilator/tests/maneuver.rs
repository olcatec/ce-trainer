//! 操作者の測定: 吸気ホールド・呼気ホールド・P0.1(docs/models/ventilator.md「ホールド」「測定値」)。

mod common;

use common::*;
use serde_json::{Value, json};
use sim_ventilator::machine::maneuver::{ExpHoldResult, InspHoldResult, ManeuverKind};
use sim_ventilator::{Event, Sim};

const INSP_PRESS: &str = r#"{"type":"insp_hold","pressed":true}"#;
const INSP_RELEASE: &str = r#"{"type":"insp_hold","pressed":false}"#;
const EXP_PRESS: &str = r#"{"type":"exp_hold","pressed":true}"#;
const EXP_RELEASE: &str = r#"{"type":"exp_hold","pressed":false}"#;
const P01: &str = r#"{"type":"measure_p01"}"#;

fn insp_result(events: &[Event]) -> Option<(u64, InspHoldResult)> {
    events.iter().find_map(|event| match *event {
        Event::InspHoldResult { tick, result } => Some((tick, result)),
        _ => None,
    })
}

fn exp_result(events: &[Event]) -> Option<(u64, ExpHoldResult)> {
    events.iter().find_map(|event| match *event {
        Event::ExpHoldResult { tick, result } => Some((tick, result)),
        _ => None,
    })
}

fn p01_result(events: &[Event]) -> Option<(u64, Option<i32>)> {
    events.iter().find_map(|event| match *event {
        Event::P01Result { tick, p01_ccm } => Some((tick, p01_ccm)),
        _ => None,
    })
}

fn palv_cmh2o(sim: &Sim) -> f64 {
    sim.debug_plant()
        .lung
        .mean_palv_cmh2o(sim.debug_state().volumes_l(), 0.0)
}

/// 線形の肺(コンプライアンス 50 mL/cmH2O・気道抵抗 10)の量規定(矩形 0.5 L/s)
fn linear_vcv(pause_ms: u32) -> Value {
    let mut scenario = linear(50.0, 10.0, 10.0);
    set(
        &mut scenario,
        "/machine/settings",
        json!({ "mode": "VCV", "vt_ml": 500, "rate_bpm": 10, "ti_ms": 1000, "pause_ms": pause_ms, "peep_ccm": 500 }),
    );
    scenario
}

/// 線形の肺で、吸気ホールドのプラトー圧・静的コンプライアンス・吸気抵抗が、症例の値(チューブの分を含む)と合う。
/// - プラトー圧 = ホールドの終わりの肺胞内圧
/// - 静的コンプライアンス = 50 mL/cmH2O
/// - 吸気抵抗 = 気道抵抗 10 + チューブ(8.0 mm。`K1 + K2 × 0.5 L/s` = 1.639 + 3.278)= 14.92 cmH2O/(L/s)。
///   弁を閉じた後、回路(1.5 mL/cmH2O)にたまっていた気体が肺へ入って肺の圧が上がるので、その分(`(ピーク − プラトー) × Cc ÷ (C + Cc)` =
///   約 3 %)だけ低く出る
#[test]
fn inspiratory_hold_on_a_linear_lung() {
    let mut sim = sim(&linear_vcv(0));
    run_to_breath_start(&mut sim);
    // 呼気ホールドで総 PEEP を測ってから(内因性 PEEP は無い)、吸気ホールド
    command(&mut sim, EXP_PRESS);
    assert_eq!(sim.view().maneuver, Some(ManeuverKind::ExpHold));
    let mut events = sim.step(8000).expect("数値の異常");
    command(&mut sim, EXP_RELEASE);
    events.extend(sim.step(10).expect("数値の異常"));
    let (_, exp) = exp_result(&events).expect("呼気ホールドの結果");
    println!("呼気ホールド(線形の肺・PEEP 5): {exp:?}");
    // 弁を閉じた刻みに吸気弁に残っている基礎流(遅れの状態。1〜2 mL)が入る分、設定の PEEP より 0.03 cmH2O 高い
    assert!((0..=5).contains(&(exp.total_peep_ccm - 500)) && !exp.unstable);
    assert_eq!(exp.intrinsic_peep_ccm, exp.total_peep_ccm - 500);

    command(&mut sim, INSP_PRESS);
    assert_eq!(sim.view().maneuver, Some(ManeuverKind::InspHold));
    // 吸気(1.0 秒)の終わりから 2 秒ホールドして離す
    let mut events = sim.step(2990).expect("数値の異常");
    command(&mut sim, INSP_RELEASE);
    let palv = palv_cmh2o(&sim);
    events.extend(sim.step(10).expect("数値の異常"));
    let (tick, result) = insp_result(&events).expect("吸気ホールドの結果");
    let ends = {
        let mut later = sim.step(6000).expect("数値の異常");
        events.append(&mut later);
        breath_ends(&events)
    };
    let (_, _, measure) = ends.last().copied().expect("ホールドした呼吸の終わり");
    let pplat = f64::from(result.pplat_ccm) / 100.0;
    let cstat = f64::from(result.cstat_ulpc.expect("静的コンプライアンス")) / 1000.0;
    let rinsp = f64::from(result.rinsp_cres.expect("吸気抵抗")) / 100.0;
    let k1 = 0.734 * 0.8_f64.powf(-3.6);
    let rinsp_expected = 10.0 + k1 + 4.0 * k1 * 0.5;
    let peak = f64::from(measure.peak_ccm) / 100.0;
    let shift = (peak - pplat) * 1.5 / 51.5;
    println!(
        "吸気ホールド(線形の肺 C 50・R 10・8.0 mm・0.5 L/s): プラトー圧 {pplat:.2}(肺胞内圧 {palv:.3})・静的コンプライアンス {cstat:.2} mL/cmH2O(見込み 50)・\
         吸気抵抗 {rinsp:.2}(見込み {rinsp_expected:.2}。回路の気体の分を引くと {:.2})・駆動圧 {}・ピーク圧 {peak:.2}・ホールド {} ms・努力 {}・\
         呼吸の測定値 プラトー圧 {:?}・吸気の量 {}・呼気の量 {}",
        rinsp_expected - shift / 0.5,
        result.driving_ccm,
        result.hold_ms,
        result.unstable,
        measure.pplat_ccm,
        measure.vti_ml,
        measure.vte_ml
    );
    assert!(!result.unstable);
    assert!((pplat - palv).abs() < 0.02, "{pplat} {palv}");
    assert!((cstat - 50.0).abs() < 0.5, "{cstat}");
    // 回路の気体の分(約 3 %)だけ低い。見込みの −5 %〜0 %
    assert!(
        rinsp <= rinsp_expected && rinsp > 0.95 * rinsp_expected,
        "{rinsp} {rinsp_expected}"
    );
    // 駆動圧 = プラトー圧 − 総 PEEP(呼気ホールドで測った値)
    assert_eq!(result.driving_ccm, result.pplat_ccm - exp.total_peep_ccm);
    // 呼吸の測定値・画面・指標にも残る
    assert_eq!(measure.pplat_ccm, Some(result.pplat_ccm));
    let measured = sim.view().measured;
    assert_eq!(measured.pplat_ccm, Some(result.pplat_ccm));
    assert_eq!(measured.cstat_ulpc, result.cstat_ulpc);
    assert_eq!(measured.rinsp_cres, result.rinsp_cres);
    assert_eq!(measured.driving_ccm, Some(result.driving_ccm));
    assert_eq!(sim.metrics().measured.insp_hold_ticks, vec![tick]);
    assert_eq!(sim.metrics().measured.last, measured);
    assert_eq!(sim.view().maneuver, None);
}

/// 吸気ポーズが 0.3 秒以上あれば、その終わりの圧を、呼吸ごとのプラトー圧として出す(0.2 秒では出さない)
#[test]
fn plateau_from_the_inspiratory_pause() {
    for (pause_ms, expected) in [(200, false), (300, true), (500, true)] {
        let mut sim = sim(&linear_vcv(pause_ms));
        let breath = settled_breath(&mut sim, 1);
        // ポーズの終わりの肺の圧: PEEP + 吸気の量 ÷ 50
        let palv = 5.0 + f64::from(breath.measure.vti_ml) / 50.0;
        println!(
            "吸気ポーズ {pause_ms} ms: プラトー圧 {:?}(PEEP + 吸気の量 ÷ C = {palv:.2})・ピーク圧 {}",
            breath.measure.pplat_ccm, breath.measure.peak_ccm
        );
        assert_eq!(breath.measure.pplat_ccm.is_some(), expected);
        if let Some(pplat_ccm) = breath.measure.pplat_ccm {
            assert!((f64::from(pplat_ccm) / 100.0 - palv).abs() < 0.1);
        }
    }
}

/// ホールドは、押したままでも 12 秒で終わる。その後に離しても、何も起きない。
/// 吸気ホールドの後は、ホールドの長さだけ次の強制換気が後ろへずれる(呼気の時間を取る)
#[test]
fn holds_end_by_themselves_after_twelve_seconds() {
    // 吸気ホールド
    let mut sim = sim(&linear_vcv(0));
    run_to_breath_start(&mut sim);
    let start = sim.tick();
    command(&mut sim, INSP_PRESS);
    // ほかの測定は、途中では受け付けない
    assert!(sim.apply_json(EXP_PRESS).is_err());
    assert!(sim.apply_json(P01).is_err());
    let events = sim.step(20_000).expect("数値の異常");
    let (tick, result) = insp_result(&events).expect("吸気ホールドの結果");
    let next = breath_starts(&events).first().copied().expect("次の吸気");
    println!(
        "吸気ホールド(押したまま): 吸気の始まりから {} ms で終わる(吸気 1000 + ホールド {})・次の吸気は {} ms 後({:?})",
        tick - start,
        result.hold_ms,
        next.0 - start,
        next.2
    );
    assert_eq!(result.hold_ms, 12_000);
    assert_eq!(tick - start, 13_000);
    // 周期 6 秒 + ホールド 12 秒
    assert_eq!(next.0 - start, 18_000);
    assert_eq!(sim.view().maneuver, None);
    command(&mut sim, INSP_RELEASE);
    assert!(insp_result(&sim.step(8000).expect("数値の異常")).is_none());

    // 呼気ホールド
    let mut sim = common::sim(&linear_vcv(0));
    run_to_breath_start(&mut sim);
    let start = sim.tick();
    command(&mut sim, EXP_PRESS);
    let events = sim.step(20_000).expect("数値の異常");
    let (tick, result) = exp_result(&events).expect("呼気ホールドの結果");
    let next = breath_starts(&events).first().copied().expect("次の吸気");
    println!(
        "呼気ホールド(押したまま): 吸気の始まりから {} ms で終わる(周期 6000 + ホールド {})・次の吸気は {} ms 後({:?})・{result:?}",
        tick - start,
        result.hold_ms,
        next.0 - start,
        next.2
    );
    assert_eq!(result.hold_ms, 12_000);
    assert_eq!(tick - start, 18_000);
    assert_eq!(next.0, tick);
    command(&mut sim, EXP_RELEASE);
    assert!(exp_result(&sim.step(8000).expect("数値の異常")).is_none());

    // 弁を閉じる前に離せば、取り消し(結果は出ない)
    command(&mut sim, INSP_PRESS);
    command(&mut sim, INSP_RELEASE);
    command(&mut sim, EXP_PRESS);
    command(&mut sim, EXP_RELEASE);
    assert_eq!(sim.view().maneuver, None);
    let events = sim.step(8000).expect("数値の異常");
    assert!(insp_result(&events).is_none() && exp_result(&events).is_none());
    let metrics = sim.metrics().measured;
    assert_eq!(
        (metrics.insp_hold_ticks.len(), metrics.exp_hold_ticks.len()),
        (0, 1)
    );
}

/// 患者の努力があると、ホールドの値に「努力あり」の印が付く(弁を閉じて 0.3 秒より後に、圧が 1 cmH2O より大きく動く)
#[test]
fn holds_are_flagged_when_the_patient_makes_efforts() {
    // 努力 16 /分・強さ 10 cmH2O の患者の量規定
    let mut scenario = effort_steady();
    set(
        &mut scenario,
        "/machine/settings",
        json!({ "mode": "VCV", "vt_ml": 450, "rate_bpm": 12 }),
    );
    let mut with_effort = sim(&scenario);
    run_to_breath_start(&mut with_effort);
    command(&mut with_effort, INSP_PRESS);
    let mut events = with_effort.step(5000).expect("数値の異常");
    command(&mut with_effort, INSP_RELEASE);
    events.extend(with_effort.step(10).expect("数値の異常"));
    let (_, insp) = insp_result(&events).expect("吸気ホールドの結果");
    run_to_breath_start(&mut with_effort);
    command(&mut with_effort, EXP_PRESS);
    let mut events = with_effort.step(8000).expect("数値の異常");
    command(&mut with_effort, EXP_RELEASE);
    events.extend(with_effort.step(10).expect("数値の異常"));
    let (_, exp) = exp_result(&events).expect("呼気ホールドの結果");
    println!("努力のある患者: 吸気ホールド {insp:?}・呼気ホールド {exp:?}");
    assert!(insp.unstable);
    assert!(exp.unstable);
    // 印の付いた総 PEEP は、駆動圧の基準に使わない(設定の PEEP から)
    command(&mut with_effort, INSP_PRESS);
    let mut events = with_effort.step(6000).expect("数値の異常");
    command(&mut with_effort, INSP_RELEASE);
    events.extend(with_effort.step(10).expect("数値の異常"));
    let (_, again) = insp_result(&events).expect("吸気ホールドの結果");
    assert_eq!(again.driving_ccm, again.pplat_ccm - 500);

    // 努力の無い患者では、印は付かない
    let mut scenario = fixture("normal");
    set(
        &mut scenario,
        "/machine/settings",
        json!({ "mode": "VCV", "vt_ml": 450, "rate_bpm": 12 }),
    );
    let mut passive = sim(&scenario);
    run_to_breath_start(&mut passive);
    command(&mut passive, INSP_PRESS);
    let mut events = passive.step(5000).expect("数値の異常");
    command(&mut passive, INSP_RELEASE);
    events.extend(passive.step(10).expect("数値の異常"));
    let (_, insp) = insp_result(&events).expect("吸気ホールドの結果");
    run_to_breath_start(&mut passive);
    command(&mut passive, EXP_PRESS);
    let mut events = passive.step(8000).expect("数値の異常");
    command(&mut passive, EXP_RELEASE);
    events.extend(passive.step(10).expect("数値の異常"));
    let (_, exp) = exp_result(&events).expect("呼気ホールドの結果");
    println!("努力の無い患者: 吸気ホールド {insp:?}・呼気ホールド {exp:?}");
    assert!(!insp.unstable && !exp.unstable);
}

/// P0.1 を 3 回測る(気道抵抗 `resistance_cres` の、強さ 10 cmH2O・立ち上がり 0.2 秒・吸気時間 1.0 秒の努力の患者。PSV 8)
fn measure_p01(resistance_cres: u32) -> (Sim, Vec<(u64, i32)>) {
    let mut scenario = effort_steady();
    set(&mut scenario, "/effort/tau_c_ms", 200);
    set(&mut scenario, "/airway/rin_cres", resistance_cres);
    set(&mut scenario, "/airway/rex_cres", resistance_cres);
    let mut sim = sim(&scenario);
    let mut values = Vec::new();
    for _ in 0..3 {
        run_to_breath_start(&mut sim);
        command(&mut sim, P01);
        assert_eq!(sim.view().maneuver, Some(ManeuverKind::P01));
        let events = sim.step(10_500).expect("数値の異常");
        let (tick, p01) = p01_result(&events).expect("P0.1 の結果");
        values.push((tick, p01.expect("測れる")));
    }
    (sim, values)
}

/// P0.1: 強さ 10 cmH2O・立ち上がり 0.2 秒・吸気時間 1.0 秒の努力で、3.96 cmH2O の近く。
/// 式の値: 努力の始まりから 100 ms の `Pmus` は `10 × (1 − e^(−0.5)) ÷ (1 − e^(−5))` = 3.96。
/// 機械は、圧が PEEP − 0.5 cmH2O に下がった刻み(`Pmus` = 0.5 の所。始まりから 約 10 ms)から 100 ms の下がりを測るので、
/// 式の上でも `Pmus(t0 + 0.1) − Pmus(t0)` = 3.77 になる。さらに、閉じた回路(1.5 mL/cmH2O)が肺と一緒に広がる分だけ小さく出る。
///
/// 気道抵抗が高くて(10)、次の努力までに吐き終わらない患者では、呼気の流量が 2 L/min を下回るのが努力の始まりの後になり、
/// 弁を閉じた時の肺の圧も PEEP より高いので、測り始めがさらに遅れて、値が小さく出る(その値も表示する)
#[test]
fn p01_of_a_known_effort() {
    let (mut sim, values) = measure_p01(300);
    // 式の値
    let scale = 10.0 / (1.0 - (-5.0_f64).exp());
    let pmus = |t: f64| scale * (1.0 - (-t / 0.2).exp());
    let from_onset = pmus(0.1);
    let t0 = -0.2 * (1.0 - 0.5 / scale).ln();
    let from_half = pmus(t0 + 0.1) - pmus(t0);
    let measured = f64::from(values[0].1) / 100.0;
    println!(
        "P0.1(強さ 10・τc 0.2・Ti 1.0・気道抵抗 3): 測定 {:?}(0.01 cmH2O)= {measured:.2} cmH2O・式の値 始まりから 100 ms {from_onset:.3}(差 {:+.2})・\
         PEEP − 0.5 に下がった所から 100 ms {from_half:.3}(差 {:+.2})",
        values.iter().map(|v| v.1).collect::<Vec<_>>(),
        measured - from_onset,
        measured - from_half
    );
    // 3.96 から −0.5〜0 cmH2O(測り始めの遅れと、回路の広がりの分だけ小さい)
    assert!(
        measured <= from_onset && measured > from_onset - 0.5,
        "{measured}"
    );
    // 測り方をそろえた式の値(3.77)からは、−0.25〜0 cmH2O
    assert!(
        measured <= from_half + 0.01 && measured > from_half - 0.25,
        "{measured} {from_half}"
    );
    // ゆらぎの無い努力なので、毎回ほぼ同じ
    assert!(values.iter().all(|v| (v.1 - values[0].1).abs() <= 3));
    assert_eq!(sim.view().measured.p01_ccm, Some(values[2].1));
    assert_eq!(
        sim.metrics().measured.p01_ticks,
        values.iter().map(|v| v.0).collect::<Vec<_>>()
    );
    // 測った後も、患者の吸気は続く(弁を開けた後、トリガーできる)
    let events = sim.step(10_000).expect("数値の異常");
    assert!(breath_starts(&events).len() >= 2);

    // 気道抵抗 10: 吐き終わる前に次の努力が始まる
    let (_, slow) = measure_p01(1000);
    let slow_measured = f64::from(slow[0].1) / 100.0;
    println!(
        "P0.1(同じ努力・気道抵抗 10。吐き終わる前に次の努力): 測定 {:?} = {slow_measured:.2} cmH2O(3.96 との差 {:+.2})",
        slow.iter().map(|v| v.1).collect::<Vec<_>>(),
        slow_measured - from_onset
    );
    assert!(
        slow_measured < measured && slow_measured > 0.75 * from_onset,
        "{slow_measured}"
    );
}

/// 努力が無ければ、P0.1 は 10 秒待って「測れない」
#[test]
fn p01_without_effort_cannot_be_measured() {
    let mut scenario = fixture("normal");
    set(
        &mut scenario,
        "/machine/settings",
        json!({ "mode": "VCV", "vt_ml": 450, "rate_bpm": 12 }),
    );
    let mut sim = sim(&scenario);
    run_to_breath_start(&mut sim);
    let start = sim.tick();
    command(&mut sim, P01);
    let events = sim.step(15_000).expect("数値の異常");
    let (tick, p01) = p01_result(&events).expect("P0.1 の結果");
    let starts = breath_starts(&events);
    println!(
        "P0.1(努力なし): {} ms 後に {p01:?}・その間の吸気 {:?}",
        tick - start,
        starts.iter().map(|s| s.0 - start).collect::<Vec<_>>()
    );
    assert_eq!(p01, None);
    assert_eq!(sim.view().measured.p01_ccm, None);
    assert_eq!(sim.metrics().measured.p01_ticks, vec![tick]);
    assert_eq!(sim.view().maneuver, None);
    // 弁を閉じている間は、吸気を始めない。終わったら、強制換気に戻る
    assert!(starts.iter().all(|s| s.0 >= tick));
    assert!(!starts.is_empty());
}
