//! PSV/CPAP・SIMV・無呼吸のバックアップ換気の検証(docs/models/ventilator.md「モード」)。
//! 時刻の表そのもの(判定の刻み・窓の境目・300 ms の待ち)は、機械の単体テスト(`machine::tests`)で、測定値を与えて確かめている。
//! ここでは、患者の吸気努力から式を解いた結果で確かめる。実測値は `--nocapture` で表示する。

mod common;

use common::*;
use serde_json::json;
use sim_ventilator::machine::alarm::AlarmKind;
use sim_ventilator::machine::{BreathKind, CycledBy, Trigger};
use sim_ventilator::{Event, Sim};

/// 落ち着いた後の 1 呼吸(PS の吸気)を記録する
fn settled_support_breath(sim: &mut Sim) -> Breath {
    sim.step(20_000).expect("数値の異常");
    run_to_breath_start(sim);
    record_breath(sim)
}

/// PSV の吸気の終わり ①: 流量が、最大流量の終了基準 % を下回った刻み。終了基準を上げるほど、吸気が短い。
/// 努力が短く(0.6 秒)、時定数が長い(1.2 秒)ので、努力の後も流量がゆっくり下がる
#[test]
fn cycle_criterion_changes_inspiratory_time() {
    let mut lengths = Vec::new();
    for cycle_pct in [10, 25, 50, 70] {
        let mut scenario = linear_with_effort(50.0, 20.0, 8, 600, 500);
        set(
            &mut scenario,
            "/machine/settings",
            json!({ "mode": "PSV", "ps_ccm": 1000, "psv_cycle_pct": cycle_pct }),
        );
        let mut sim = sim(&scenario);
        let breath = settled_support_breath(&mut sim);
        let insp_ms = breath.insp_ms();
        let flows: Vec<i64> = breath.sensed[..insp_ms]
            .iter()
            .map(|s| i64::from(s.q_y_mlpm))
            .collect();
        let peak = flows.iter().max().copied().unwrap_or(0);
        println!(
            "PSV の終了基準 {cycle_pct} %: 吸気 {insp_ms} ms・最大流量 {:.1} L/min・終わりの流量 {:.1} L/min({:.1} %)・吸気量 {} mL",
            peak as f64 / 1000.0,
            flows[insp_ms - 1] as f64 / 1000.0,
            flows[insp_ms - 1] as f64 * 100.0 / peak as f64,
            breath.measure.vti_ml
        );
        assert_eq!(breath.cycled_by, CycledBy::Flow);
        // 最後の刻みで初めて、最大流量の終了基準 % を下回る(整数で比べる)
        assert!(flows[insp_ms - 1] * 100 < peak * cycle_pct);
        assert!(flows[insp_ms - 2] * 100 >= peak * cycle_pct);
        // PS の吸気の間、呼気弁は閉じている。圧は PEEP + PS(15 cmH2O)に保たれる
        assert!(breath.sensed[..insp_ms].iter().all(|s| s.q_ex_mlpm == 0));
        assert!((breath.sensed[insp_ms / 2].py_ccm - 1500).abs() <= 30);
        lengths.push(insp_ms);
    }
    assert!(
        lengths.windows(2).all(|pair| pair[0] > pair[1] + 50),
        "{lengths:?}"
    );
}

/// PSV の吸気の終わり ②: 流量が下がらなければ、最大吸気時間 3.0 秒。
/// 気道抵抗 50・コンプライアンス 100(時定数 5.5 秒)・終了基準 10 %・呼気の努力なし
#[test]
fn max_inspiratory_time() {
    let mut scenario = linear_with_effort(100.0, 50.0, 6, 500, 600);
    set(&mut scenario, "/effort/pexp_ccm", 0);
    set(
        &mut scenario,
        "/machine/settings",
        json!({ "mode": "PSV", "ps_ccm": 1000, "psv_cycle_pct": 10 }),
    );
    let mut sim = sim(&scenario);
    let breath = settled_support_breath(&mut sim);
    let insp_ms = breath.insp_ms();
    let peak = breath.sensed[..insp_ms]
        .iter()
        .map(|s| s.q_y_mlpm)
        .max()
        .unwrap_or(0);
    println!(
        "PSV の最大吸気時間: 吸気 {insp_ms} ms({:?})・最大流量 {peak} mL/min・終わりの流量 {} mL/min",
        breath.cycled_by,
        breath.sensed[insp_ms - 1].q_y_mlpm
    );
    assert_eq!((breath.cycled_by, insp_ms), (CycledBy::MaxTime, 3000));
    assert!(i64::from(breath.sensed[insp_ms - 1].q_y_mlpm) * 10 >= i64::from(peak));
}

/// 吸気の終了が遅いときの呼気の努力(`Pexp`): 機械の吸気が、神経の吸気の終わりから 0.3 秒を越えて続くと、
/// 患者が吐こうとして流量が落ち、吸気が早く終わる。
///
/// 仕様書は「圧での吸気の終了(③)がここから出る」としているが、いまの式では ① が先に成り立つ:
/// 呼気弁を閉じた回路では、圧が目標 + 2 cmH2O を越えるより先に、Y ピースの流量が終了基準 % を下回る。
/// ③ は、測定値を与える単体テスト(`machine::tests::support_cycles_by_pressure`)でだけ確かめている
#[test]
fn expiratory_effort_ends_a_late_inspiration_by_flow() {
    let mut results = Vec::new();
    for (pexp_ccm, cycle_pct) in [(0, 10), (300, 10), (800, 10), (800, 25)] {
        let mut scenario = linear_with_effort(100.0, 50.0, 6, 500, 600);
        set(&mut scenario, "/effort/pexp_ccm", pexp_ccm);
        set(
            &mut scenario,
            "/machine/settings",
            json!({ "mode": "PSV", "ps_ccm": 1000, "psv_cycle_pct": cycle_pct }),
        );
        let mut sim = sim(&scenario);
        sim.step(20_000).expect("数値の異常");
        run_to_breath_start(&mut sim);
        let start_tick = sim.tick();
        let (effort_start, effort_ti_end) = sim.debug_effort().expect("努力が無い");
        let ticks = record(&mut sim, 3200);
        let breath_end = run_to_breath_start(&mut sim);
        let (cycled_by, measure) = breath_ends(&breath_end)
            .first()
            .map(|&(_, cycled_by, measure)| (cycled_by, measure))
            .expect("呼吸が終わらない");
        let n = measure.insp_ms as usize;
        let highest = ticks[200..n]
            .iter()
            .map(|t| t.sensed.py_ccm)
            .max()
            .unwrap_or(0);
        let lowest_pmus = ticks[..n]
            .iter()
            .map(|t| t.pmus_cmh2o)
            .fold(f64::INFINITY, f64::min);
        println!(
            "呼気の努力 Pexp {} cmH2O・終了基準 {cycle_pct} %: 吸気 {n} ms({cycled_by:?})・0.2 秒より後の圧の最高 {highest}(目標 1500)・Pmus の最低 {lowest_pmus:.2} cmH2O・努力 {}〜{}(吸気の始まり {start_tick})",
            pexp_ccm / 100,
            effort_start,
            effort_ti_end
        );
        results.push((pexp_ccm, cycled_by, n, highest, lowest_pmus));
    }
    // 呼気の努力が無ければ、Pmus は負にならず、最大吸気時間まで続く
    assert_eq!((results[0].1, results[0].2), (CycledBy::MaxTime, 3000));
    assert!(results[0].4 >= 0.0);
    // 既定の 3 cmH2O: Pmus は −3 cmH2O まで下がる。この条件では、流量が 10 % を下回らず、最大吸気時間まで続く
    assert_eq!((results[1].1, results[1].2), (CycledBy::MaxTime, 3000));
    assert!((results[1].4 + 3.0).abs() < 0.01);
    // 8 cmH2O: 流量が終了基準を下回って、早く終わる(終了基準が高いほど早い)
    for result in &results[2..] {
        assert_eq!(result.1, CycledBy::Flow, "{result:?}");
        assert!(result.4 < -4.0, "{result:?}");
    }
    assert!(results[3].2 < results[2].2 && results[2].2 < 1000);
    // どの組でも、圧は目標 + 2 cmH2O(17)を越えない(③ は起きない)
    assert!(results.iter().all(|result| result.3 <= 1700), "{results:?}");
}

/// PS 0 が CPAP: 患者のトリガーで吸気になり、圧は PEEP のまま(± 1 cmH2O)。量は努力の分だけ。
/// 自発呼吸のモードなので、RSBI(回数 ÷ 1 回換気量)が出る
#[test]
fn cpap_and_rsbi() {
    let mut scenario = effort_steady();
    set(
        &mut scenario,
        "/machine/settings",
        json!({ "mode": "PSV", "ps_ccm": 0 }),
    );
    let mut sim = sim(&scenario);
    let events = sim.step(60_000).expect("数値の異常");
    let starts = breath_starts(&events);
    assert!(starts.len() >= 15);
    assert!(
        starts
            .iter()
            .all(|&(_, kind, trigger)| (kind, trigger) == (BreathKind::Spontaneous, Trigger::Flow))
    );
    let breath = record_breath(&mut {
        run_to_breath_start(&mut sim);
        sim.clone()
    });
    let insp_ms = breath.insp_ms();
    let (low, high) = breath.sensed[..insp_ms]
        .iter()
        .fold((i32::MAX, i32::MIN), |(low, high), s| {
            (low.min(s.py_ccm), high.max(s.py_ccm))
        });
    let view = sim.view();
    let trend = view.trend.expect("分時換気量が無い");
    let rsbi = trend.rsbi.expect("RSBI が無い");
    println!(
        "CPAP: 吸気 {insp_ms} ms・吸気の間の圧 {low}〜{high}(PEEP 500)・吸気量 {} mL・回数 {}(自発 {})・RSBI {rsbi}",
        breath.measure.vti_ml, trend.rate_total_bpm, trend.rate_spont_bpm
    );
    assert!(low >= 400 && high <= 600);
    assert_eq!(trend.rate_total_bpm, 16);
    assert_eq!(trend.rate_spont_bpm, 16);
    // RSBI = 回数 ÷ 1 回換気量(L)
    let expected = f64::from(trend.rate_total_bpm) * 1000.0 / f64::from(breath.measure.vte_ml);
    assert!(
        (f64::from(rsbi) - expected).abs() <= 1.5,
        "{rsbi} と {expected:.1}"
    );
    let metrics = sim.metrics();
    assert_eq!(metrics.rsbi, Some(rsbi));
    assert_eq!(metrics.spontaneous_breaths, metrics.breaths);
    // 強制換気のモードでは、RSBI を出さない
    let mut mandatory = common::sim(&fixture("normal"));
    mandatory.step(20_000).expect("数値の異常");
    assert_eq!(mandatory.view().trend.and_then(|trend| trend.rsbi), None);
    assert_eq!(mandatory.metrics().spontaneous_breaths, 0);
}

/// VCV・PCV でも、患者のトリガーで吸気が始まる(補助換気)。トリガーが無ければ、時間で始まる(強制換気)。
/// 補助換気の後の次の時間は、その吸気の始まりから 1 周期
#[test]
fn assist_control_follows_the_patient() {
    for mode in ["VCV", "PCV"] {
        // 努力 16 /分 > 設定の回数 10: 全部が補助換気で、回数は患者の 16
        let mut scenario = effort_steady();
        set(
            &mut scenario,
            "/machine/settings",
            json!({ "mode": mode, "rate_bpm": 10 }),
        );
        let mut sim = sim(&scenario);
        let events = sim.step(60_000).expect("数値の異常");
        let starts = breath_starts(&events);
        println!(
            "{mode} 回数 10・努力 16 /分: 吸気 {} 回(60 秒)",
            starts.len()
        );
        assert_eq!(starts.len(), 16);
        assert!(
            starts
                .iter()
                .all(|&(_, kind, _)| kind == BreathKind::Assisted)
        );
        assert!(starts.windows(2).all(|pair| pair[1].0 - pair[0].0 == 3750));
        // 努力 8 /分 < 設定の回数 12(周期 5 秒): 努力(7.5 秒ごと)の間に、時間の強制換気が入る
        let mut scenario = effort_steady();
        set(&mut scenario, "/effort/f0_bpm", 8);
        set(
            &mut scenario,
            "/machine/settings",
            json!({ "mode": mode, "rate_bpm": 12 }),
        );
        let mut sim = common::sim(&scenario);
        let events = sim.step(60_000).expect("数値の異常");
        let starts = breath_starts(&events);
        let assisted = starts
            .iter()
            .filter(|s| s.1 == BreathKind::Assisted)
            .count();
        let mandatory = starts
            .iter()
            .filter(|s| s.1 == BreathKind::Mandatory)
            .count();
        println!("{mode} 回数 12・努力 8 /分: 補助 {assisted}・強制 {mandatory}");
        assert_eq!(assisted, 8);
        assert!(mandatory >= 4);
        for pair in starts.windows(2) {
            // 時間で始まる吸気は、前の吸気の始まりからちょうど 1 周期
            if pair[1].1 == BreathKind::Mandatory {
                assert_eq!(pair[1].0 - pair[0].0, 5000);
                assert_eq!(pair[1].2, Trigger::Time);
            } else {
                assert!(pair[1].0 - pair[0].0 < 5000);
            }
        }
    }
}

/// SIMV: 1 周期に強制換気は 1 回(窓の中のトリガーで前倒しの補助換気・無ければ予定時刻に時間で)。
/// 窓の外のトリガーは PS の自発呼吸。前倒ししても、次の予定時刻は動かない
#[test]
fn simv_one_mandatory_breath_per_period() {
    for mode in ["SIMV_VC", "SIMV_PC"] {
        // 回数 6(周期 10 秒・窓は予定時刻の手前 3 秒)。努力は 16 /分(3.75 秒ごと)
        let mut scenario = effort_steady();
        set(
            &mut scenario,
            "/machine/settings",
            json!({ "mode": mode, "rate_bpm": 6, "ps_ccm": 800 }),
        );
        let mut sim = sim(&scenario);
        // 準備の時間の間も予定は 10 秒ごと(刻み 0 が予定時刻)
        let events = sim.step(120_000).expect("数値の異常");
        let starts = breath_starts(&events);
        let mut per_period = [0_u32; 13];
        let (mut assisted, mut timed, mut spontaneous) = (0, 0, 0);
        for &(tick, kind, trigger) in &starts {
            // 予定時刻 10000 × k の強制換気は、(10000 × (k − 1), 10000 × k] に始まる
            let period = tick.div_ceil(10_000) as usize;
            let into_window = 10_000 * period as u64 - tick;
            match kind {
                BreathKind::Assisted => {
                    assisted += 1;
                    per_period[period] += 1;
                    assert_ne!(trigger, Trigger::Time);
                    // 窓(予定時刻の手前 3 秒)の中で判定された(吸気の始まりは、判定の 30 ms 後)
                    assert!(into_window <= 3000 - 30, "{tick}");
                }
                BreathKind::Mandatory => {
                    timed += 1;
                    per_period[period] += 1;
                    assert_eq!((trigger, into_window), (Trigger::Time, 0), "{tick}");
                }
                BreathKind::Spontaneous => {
                    spontaneous += 1;
                    assert_ne!(trigger, Trigger::Time);
                }
                BreathKind::Backup => panic!("バックアップ換気に入った"),
            }
        }
        println!(
            "{mode} 回数 6・努力 16 /分(120 秒): 前倒しの補助 {assisted}・時間の強制 {timed}・PS の自発 {spontaneous}・周期ごとの強制換気 {:?}",
            &per_period[1..]
        );
        // 刻み 0 の予定の分(準備の時間のうちに前倒しされたか、刻み 0 に始まる)は、ここでは数えない
        assert!(
            per_period[1..=12].iter().all(|&count| count == 1),
            "{per_period:?}"
        );
        assert!(spontaneous >= 15 && assisted >= 8);
        let metrics = sim.metrics();
        assert_eq!(metrics.sync.backup_entries, 0);
        assert!(metrics.spontaneous_breaths >= 15);
        // 呼吸回数: 総数は患者の 16、うち自発は 16 − 6 = 10
        let trend = sim.view().trend.expect("分時換気量が無い");
        println!(
            "  回数 総数 {}・自発 {}",
            trend.rate_total_bpm, trend.rate_spont_bpm
        );
        assert_eq!(trend.rate_total_bpm, 16);
        assert!((9..=11).contains(&trend.rate_spont_bpm));
        assert_eq!(trend.rsbi, None);
    }
}

/// SIMV で努力が無ければ、予定時刻どおりの強制換気だけ(無呼吸時間は周期より長いので、バックアップ換気には入らない)。
/// 無呼吸時間が周期以下になる設定は、エラーで戻す
#[test]
fn simv_without_effort_and_its_constraint() {
    let mut scenario = fixture("normal");
    set(
        &mut scenario,
        "/machine/settings",
        json!({ "mode": "SIMV_PC", "rate_bpm": 6 }),
    );
    let mut sim = sim(&scenario);
    let events = sim.step(60_000).expect("数値の異常");
    let starts = breath_starts(&events);
    let ticks: Vec<u64> = starts.iter().map(|s| s.0).collect();
    assert_eq!(ticks, vec![10_000, 20_000, 30_000, 40_000, 50_000, 60_000]);
    assert!(
        starts
            .iter()
            .all(|&(_, kind, trigger)| (kind, trigger) == (BreathKind::Mandatory, Trigger::Time))
    );
    // 回数 2(周期 30 秒)は、無呼吸時間 20 秒以下にならないのでエラー。無呼吸時間を 35 秒にすれば通る
    let low_rate = r#"{"type":"set_settings","rate_bpm":2}"#;
    assert!(sim.apply_json(low_rate).is_err());
    set_settings(&mut sim, json!({ "rate_bpm": 2, "apnea_ms": 35_000 }));
    let events = sim.step(60_000).expect("数値の異常");
    let ticks: Vec<u64> = breath_starts(&events).iter().map(|s| s.0).collect();
    println!("SIMV 回数 6 → 2: 吸気の始まり {ticks:?}");
    // 回数は次の吸気の始まりから効く。予定の格子は、いまの予定(70000)から 30 秒ごと
    assert_eq!(ticks, vec![70_000, 100_000]);
    assert!(sim.metrics().sync.backup_entries == 0);
}

/// バックアップ換気の出入りと、`kinds` の種類のアラームの開始・終了。
/// アラームの一覧を足してからは、同じ場面でほかの種類(分時換気量の下限など)も鳴るので、確かめる種類だけを取り出す
fn alarm_events(events: &[Event], kinds: &[AlarmKind]) -> Vec<String> {
    events
        .iter()
        .filter_map(|event| match event {
            Event::BackupStarted { tick } => Some(format!("{tick} backup_started")),
            Event::BackupEnded { tick } => Some(format!("{tick} backup_ended")),
            Event::AlarmStarted { tick, alarm, .. } if kinds.contains(alarm) => {
                Some(format!("{tick} alarm_started {alarm:?}"))
            }
            Event::AlarmEnded { tick, alarm } if kinds.contains(alarm) => {
                Some(format!("{tick} alarm_ended {alarm:?}"))
            }
            _ => None,
        })
        .collect()
}

/// 人工呼吸器のアラームだけ(患者のモニターの EtCO2・SpO2 を除く)
fn ventilator_alarms(alarms: &[AlarmKind]) -> Vec<AlarmKind> {
    alarms
        .iter()
        .copied()
        .filter(|kind| {
            !matches!(
                kind,
                AlarmKind::Etco2High | AlarmKind::Etco2Low | AlarmKind::Spo2Low
            )
        })
        .collect()
}

/// 全部の種類のアラームの開始・終了(表示用)
fn all_alarm_events(events: &[Event]) -> Vec<String> {
    alarm_events(events, &AlarmKind::ALL)
}

/// 無呼吸のバックアップ換気: 努力が止まる(駆動 0。PaCO2 が設定点より 4 mmHg 低い)と、最後の吸気の始まりから
/// 無呼吸時間(20 秒)でアラームを出し、バックアップ換気(圧規定・回数 12・吸気圧 15・吸気時間 1.2 秒)に入る。
/// 努力が戻り、患者のトリガーが 3 回続いて、呼気の量が「1 回換気量の下限」以上なら、元に戻る
#[test]
fn apnea_backup_and_return() {
    let mut sim = sim(&effort_steady());
    // 症例に書かなかった 1 回換気量の下限は、症例の始めの値(準備の時間の最後の呼吸)の 0.6 倍(10 mL の刻み)
    let view = sim.view();
    let start_vte_ml = view.last_breath.expect("最後の呼吸が無い").vte_ml;
    let vt_low_ml = view.alarm_limits.vt_low_ml.expect("下限が決まっていない");
    println!("1 回換気量の下限の既定: 始めの呼気量 {start_vte_ml} mL → {vt_low_ml} mL");
    assert_eq!(
        i64::from(vt_low_ml),
        (i64::from(start_vte_ml) * 6 + 50) / 100 * 10
    );
    assert!(!view.backup && view.alarms.is_empty());

    let events = sim.step(10_000).expect("数値の異常");
    let last_start = breath_starts(&events).last().expect("吸気が無い").0;
    // 努力を止める(PaCO2d 36 mmHg → 駆動 0)
    sim.debug_set_drive_inputs(360, 970);
    let events = sim.step(40_000).expect("数値の異常");
    let starts = breath_starts(&events);
    let alarms = alarm_events(&events, &[AlarmKind::Apnea]);
    println!(
        "無呼吸: 最後の吸気の始まり {last_start}・その後 {starts:?}・{:?}",
        all_alarm_events(&events)
    );
    // 努力が止まる前に始まっていた努力の分(1 回)の後は、吸気が無い。最後の吸気の始まりから 20 秒でバックアップ換気
    let spontaneous: Vec<_> = starts
        .iter()
        .filter(|s| s.1 == BreathKind::Spontaneous)
        .collect();
    assert!(spontaneous.len() <= 1);
    let last_start = spontaneous.last().map_or(last_start, |s| s.0);
    let backups: Vec<u64> = starts
        .iter()
        .filter(|s| s.1 == BreathKind::Backup)
        .map(|s| s.0)
        .collect();
    assert_eq!(backups[0], last_start + 20_000);
    assert!(backups.windows(2).all(|pair| pair[1] - pair[0] == 5000));
    assert!(
        starts
            .iter()
            .filter(|s| s.1 == BreathKind::Backup)
            .all(|s| s.2 == Trigger::Time)
    );
    assert_eq!(
        alarms,
        vec![
            format!("{} alarm_started Apnea", backups[0]),
            format!("{} backup_started", backups[0]),
        ]
    );
    let view = sim.view();
    assert!(view.backup);
    assert!(view.alarms.contains(&AlarmKind::Apnea));
    // バックアップ換気の吸気: 1.2 秒・PEEP + 15 cmH2O
    let ends = breath_ends(&sim.clone().step(10_000).expect("数値の異常"));
    let backup_breath = ends.last().expect("呼吸が無い").2;
    println!("バックアップ換気の呼吸: {backup_breath:?}");
    assert_eq!(backup_breath.insp_ms, 1200);
    assert!((backup_breath.peak_ccm - 2000).abs() <= 60);
    assert!(i64::from(backup_breath.vte_ml) >= i64::from(vt_low_ml));

    // 努力が戻る(PaCO2d 40 mmHg)。患者のトリガーのバックアップ換気が 3 回続き、3 回目の呼気の量が下限に届いた刻みに戻る
    let before_return = sim.tick();
    sim.debug_set_drive_inputs(400, 970);
    let events = sim.step(30_000).expect("数値の異常");
    let starts = breath_starts(&events);
    let alarms = alarm_events(&events, &[AlarmKind::Apnea]);
    println!(
        "努力が戻る(刻み {before_return}): {:?}・{:?}",
        &starts[..starts.len().min(7)],
        all_alarm_events(&events)
    );
    let triggered: Vec<&(u64, BreathKind, Trigger)> = starts
        .iter()
        .filter(|s| s.1 == BreathKind::Backup && s.2 != Trigger::Time)
        .collect();
    assert_eq!(triggered.len(), 3);
    let returned = events
        .iter()
        .find_map(|event| match event {
            Event::BackupEnded { tick } => Some(*tick),
            _ => None,
        })
        .expect("元に戻らない");
    // 3 回目の吸気(1.2 秒)の後の呼気の間
    assert!(returned > triggered[2].0 + 1200 && returned < triggered[2].0 + 3750);
    assert_eq!(
        alarms,
        vec![
            format!("{returned} backup_ended"),
            format!("{returned} alarm_ended Apnea")
        ]
    );
    // 戻った後は、PS の自発呼吸
    let after: Vec<_> = starts.iter().filter(|s| s.0 > returned).collect();
    assert!(after.len() >= 3);
    assert!(after.iter().all(|s| s.1 == BreathKind::Spontaneous));
    let view = sim.view();
    println!("戻った後に鳴っているアラーム: {:?}", view.alarms);
    assert!(!view.backup && !view.alarms.contains(&AlarmKind::Apnea));
    let metrics = sim.metrics();
    println!("指標: {:?} {:?}", metrics.sync, metrics.alarms);
    assert_eq!(metrics.sync.backup_entries, 1);
    assert_eq!(metrics.alarms.apnea_count, 1);
    assert_eq!(metrics.alarms.apnea_ms, returned - backups[0]);
    assert_eq!(
        (metrics.alarms.vt_low_count, metrics.alarms.vt_low_ms),
        (0, 0)
    );
}

/// 鎮静で努力が無い(σ 0)PSV は、準備の時間のうちにバックアップ換気に入っている。
/// 開始の画面には「バックアップ換気・無呼吸のアラーム」が出ている。準備の間の出来事と指標は残らないが、
/// 刻み 0 で鳴っているアラームと入っているバックアップ換気は、刻み 0 の開始の出来事として出し直し、回数に数える
#[test]
fn paralysed_patient_starts_in_backup() {
    let mut scenario = effort_steady();
    set(&mut scenario, "/drive/sigma_pct", 0);
    let mut sim = sim(&scenario);
    let view = sim.view();
    assert!(view.backup);
    // 患者のモニターのアラーム(EtCO2・SpO2)は、換気の量で決まるので、ここでは見ない
    assert_eq!(ventilator_alarms(&view.alarms), vec![AlarmKind::Apnea]);
    let events = sim.step(30_000).expect("数値の異常");
    let starts = breath_starts(&events);
    assert_eq!(starts.len(), 6);
    assert!(
        starts
            .iter()
            .all(|&(_, kind, trigger)| (kind, trigger) == (BreathKind::Backup, Trigger::Time))
    );
    assert_eq!(
        alarm_events(&events, &[AlarmKind::Apnea]),
        vec!["0 alarm_started Apnea", "0 backup_started"]
    );
    let metrics = sim.metrics();
    assert_eq!(metrics.sync.backup_entries, 1);
    assert_eq!(metrics.alarms.apnea_count, 1);
    // 鳴っていた時間は、開始の後の分だけ数える
    assert_eq!(metrics.alarms.apnea_ms, 30_000);
    assert_eq!(metrics.sync.machine_breaths, 6);
    assert_eq!(metrics.sync.index_permil, Some(0));
}

/// 1 回換気量の下限のアラーム: 呼気の量が 3 呼吸続けて下限を下回ると鳴り、下限以上の呼吸で止む。
/// 下限に届かない間は、バックアップ換気から戻らない
#[test]
fn low_tidal_volume_alarm() {
    let mut scenario = effort_steady();
    // 症例が決めた下限 600 mL。PS 0(CPAP)の呼気量は、それより少ない
    set(
        &mut scenario,
        "/machine/alarm_limits",
        // 気道内圧の上限は、PS を上げても打ち切らない高さに(既定は CPAP のピーク圧 + 10)
        json!({ "vt_low_ml": 600, "paw_high_ccm": 4000 }),
    );
    set(
        &mut scenario,
        "/machine/settings",
        json!({ "mode": "PSV", "ps_ccm": 0 }),
    );
    let mut sim = sim(&scenario);
    assert_eq!(sim.view().alarm_limits.vt_low_ml, Some(600));
    // 準備の時間のうちに鳴り始めている(症例に下限を書いたときだけ。刻み 0 の開始として出し直す)。
    // 症例に書かなかった上下限は、準備の時間の終わりに決まるので、開始の時点ではまだ鳴っていない
    assert_eq!(
        ventilator_alarms(&sim.view().alarms),
        vec![AlarmKind::VtLow]
    );
    let events = sim.step(20_000).expect("数値の異常");
    let vte_ml = breath_ends(&events).last().expect("呼吸が無い").2.vte_ml;
    assert!(vte_ml < 600);
    println!("CPAP の 20 秒: {:?}", all_alarm_events(&events));
    assert_eq!(
        alarm_events(&events, &[AlarmKind::VtLow]),
        vec!["0 alarm_started VtLow"]
    );
    assert_eq!(sim.metrics().alarms.vt_low_count, 1);
    // PS を上げると、呼気量が下限を越えた最初の呼吸の終わりに止む
    set_settings(&mut sim, json!({ "ps_ccm": 1500 }));
    let events = sim.step(20_000).expect("数値の異常");
    let alarms = alarm_events(&events, &[AlarmKind::VtLow]);
    let ends = breath_ends(&events);
    let first_enough = ends
        .iter()
        .find(|end| end.2.vte_ml >= 600)
        .expect("届かない");
    println!(
        "1 回換気量の下限: CPAP の呼気量 {vte_ml} mL・PS 15 で {} mL・{alarms:?}",
        first_enough.2.vte_ml
    );
    assert_eq!(
        alarms,
        vec![format!("{} alarm_ended VtLow", first_enough.0)]
    );
    // PS を戻すと、3 呼吸続けて下回った所で鳴る
    set_settings(&mut sim, json!({ "ps_ccm": 0 }));
    let events = sim.step(30_000).expect("数値の異常");
    let alarms = alarm_events(&events, &[AlarmKind::VtLow]);
    let low: Vec<u64> = breath_ends(&events)
        .iter()
        .filter(|end| end.2.vte_ml < 600)
        .map(|end| end.0)
        .collect();
    println!(
        "  PS 0 に戻す: {alarms:?}・下回った呼吸の終わり {:?}",
        &low[..4]
    );
    assert_eq!(alarms, vec![format!("{} alarm_started VtLow", low[2])]);
    let metrics = sim.metrics();
    // 刻み 0 の開始と、PS を戻した後の 2 回
    assert_eq!(metrics.alarms.vt_low_count, 2);
    assert!(metrics.alarms.vt_low_ms > 20_000);
}

/// 出来事・指標・画面の状態の JSON の形(足した項目)
#[test]
fn json_shape_of_events_metrics_and_view() {
    let mut sim = sim(&effort_steady());
    let events = sim.step(8000).expect("数値の異常");
    let start = events
        .iter()
        .find(|event| matches!(event, Event::BreathStart { .. }))
        .expect("吸気が無い");
    assert_eq!(
        serde_json::to_value(start).expect("JSON にできない"),
        json!({ "type": "breath_start", "tick": 67, "kind": "spontaneous", "trigger": "flow" })
    );
    let end = events
        .iter()
        .find(|event| matches!(event, Event::BreathEnd { .. }))
        .expect("呼吸の終わりが無い");
    let end = serde_json::to_value(end).expect("JSON にできない");
    assert_eq!(end["type"], "breath_end");
    assert_eq!(end["cycled_by"], "flow");
    assert!(end["measure"]["vte_ml"].is_number());
    for (event, expected) in [
        (
            Event::BackupStarted { tick: 5 },
            json!({ "type": "backup_started", "tick": 5 }),
        ),
        (
            Event::BackupEnded { tick: 6 },
            json!({ "type": "backup_ended", "tick": 6 }),
        ),
        (
            Event::AlarmStarted {
                tick: 7,
                alarm: AlarmKind::Apnea,
                during_suction: false,
            },
            json!({ "type": "alarm_started", "tick": 7, "alarm": "apnea", "during_suction": false }),
        ),
        (
            Event::AlarmEnded {
                tick: 8,
                alarm: AlarmKind::VtLow,
            },
            json!({ "type": "alarm_ended", "tick": 8, "alarm": "vt_low" }),
        ),
    ] {
        assert_eq!(
            serde_json::to_value(&event).expect("JSON にできない"),
            expected
        );
    }
    let metrics = serde_json::to_value(sim.metrics()).expect("JSON にできない");
    assert_eq!(
        metrics["sync"],
        json!({
            "ineffective_efforts": 0, "double_triggers": 0, "auto_triggers": 0,
            "early_cycles": 0, "late_cycles": 0, "flow_starvations": 0,
            "machine_breaths": 3, "index_permil": 0, "last_index_permil": 0, "backup_entries": 0
        })
    );
    assert_eq!(
        metrics["alarms"],
        json!({
            "paw_high_count": 0, "paw_high_ms": 0, "paw_low_count": 0, "paw_low_ms": 0,
            "mv_high_count": 0, "mv_high_ms": 0, "mv_low_count": 0, "mv_low_ms": 0,
            "apnea_count": 0, "apnea_ms": 0, "vt_high_count": 0, "vt_high_ms": 0,
            "vt_low_count": 0, "vt_low_ms": 0, "rate_high_count": 0, "rate_high_ms": 0,
            "spo2_low_count": 0, "spo2_low_ms": 0, "etco2_high_count": 0, "etco2_high_ms": 0,
            "etco2_low_count": 0, "etco2_low_ms": 0,
            "hr_high_count": 0, "hr_high_ms": 0, "hr_low_count": 0, "hr_low_ms": 0,
            "abp_high_count": 0, "abp_high_ms": 0, "abp_low_count": 0, "abp_low_ms": 0,
            "limit_changes": 0, "limit_change_ticks": [], "silences": 0
        })
    );
    // 終わった呼吸は 3 つ(準備運転の間に始まって 67 ms で終わる 1 つを含む)
    assert_eq!(metrics["breaths"], 3);
    assert_eq!(metrics["spontaneous_breaths"], 3);
    assert!(metrics["rsbi"].is_number());
    let settings = &metrics["final_settings"];
    assert_eq!(settings["mode"], "PSV");
    assert_eq!(settings["trigger_type"], "flow");
    for key in [
        "ps_ccm",
        "flow_trigger_mlpm",
        "pressure_trigger_ccm",
        "psv_cycle_pct",
        "apnea_ms",
    ] {
        assert!(settings[key].is_number(), "{key}");
    }
    let view = serde_json::to_value(sim.view()).expect("JSON にできない");
    assert_eq!(view["backup"], false);
    assert_eq!(view["alarms"], json!([]));
    assert_eq!(view["alarm_limits"]["vt_low_ml"], 400);
    assert!(view["trend"]["rsbi"].is_number());
    // 操作: 足した設定項目をまとめて確定できる
    let command = r#"{"type":"set_settings","mode":"SIMV_PC","ps_ccm":1200,"trigger_type":"pressure","pressure_trigger_ccm":300,"flow_trigger_mlpm":5000,"psv_cycle_pct":40,"apnea_ms":30000}"#;
    assert!(sim.apply_json(command).is_ok());
    assert_eq!(sim.view().settings.apnea_ms, 30_000);
}
