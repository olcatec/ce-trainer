//! リーク(回路のリーク・カフ漏れ)と、回路が外れた状態(docs/models/ventilator.md「気管チューブ・回路・リーク」)。
//!
//! 表示の流量・換気量は Y ピースからチューブへの流量 `q` なので、カフ漏れ(Y ピースより患者の側)は「吸気の量 − 呼気の量」に出て、
//! 回路のリーク(Y ピースより機械の側)は出ない(吸気弁と呼気弁の流量の差に出る)。

mod common;

use common::*;
use serde_json::{Value, json};
use sim_ventilator::machine::alarm::AlarmKind;
use sim_ventilator::{Event, Sim};

/// 正常肺の圧規定に、カフ漏れ・回路のリークを足す(係数は L/min。0 は足さない)
fn leaky(cuff_k: f64, circuit_k: f64, settings: Value) -> Value {
    let mut scenario = fixture("normal");
    if cuff_k > 0.0 {
        set(
            &mut scenario,
            "/tube/cuff_leak",
            json!({ "k_clpm": (cuff_k * 100.0).round() as u32 }),
        );
    }
    if circuit_k > 0.0 {
        set(
            &mut scenario,
            "/circuit/leak",
            json!({ "k_clpm": (circuit_k * 100.0).round() as u32 }),
        );
    }
    set(&mut scenario, "/machine/settings", settings);
    scenario
}

/// 1 呼吸の、刻みごとの流量の積分(mL)
#[derive(Debug, Default)]
struct Integrals {
    q_y_ml: f64,
    q_in_ml: f64,
    q_ex_ml: f64,
    q_leak_ml: f64,
    q_cuff_ml: f64,
    lung_gain_ml: f64,
    py_gain_cmh2o: f64,
    measure: Option<sim_ventilator::machine::measure::BreathMeasure>,
}

/// 吸気の始まりに止まっている `sim` を、次の吸気の始まりまで進めて、流量を積分する
fn integrate(sim: &mut Sim) -> Integrals {
    let mut sums = Integrals::default();
    let lung_start_l = sim.debug_state().lung_volume_l();
    let py_start = sim.debug_state().py_cmh2o;
    for _ in 0..200_000 {
        let events = sim.step(1).expect("数値の異常");
        let flows = sim.debug_flows();
        // L/s × 1 ms = mL
        sums.q_y_ml += flows.q_y_lps;
        sums.q_in_ml += flows.q_in_lps;
        sums.q_ex_ml += flows.q_ex_lps;
        sums.q_leak_ml += flows.q_leak_lps;
        sums.q_cuff_ml += flows.q_cuff_lps;
        for event in events {
            if let Event::BreathEnd { measure, .. } = event {
                sums.measure = Some(measure);
            }
        }
        if sums.measure.is_some() {
            sums.lung_gain_ml = (sim.debug_state().lung_volume_l() - lung_start_l) * 1000.0;
            sums.py_gain_cmh2o = sim.debug_state().py_cmh2o - py_start;
            return sums;
        }
    }
    panic!("呼吸が終わらない");
}

/// 量の保存: リークがあるとき、差 = リークの積分。
/// - カフ漏れ: Y ピースの流量の積分 = カフ漏れの積分 + 肺の量の増え。表示の「吸気の量 − 呼気の量」= カフ漏れの積分
/// - 回路のリーク: 「吸気弁 − 呼気弁 − Y ピース」の積分 = 回路のリークの積分 + 回路にたまった分(`Cc × Py の増え`)。
///   呼気弁とリークの流量は、半陰の刻みで進めた後の `Py` での値を記録するので、1 呼吸に 0.5 mL 未満まで合う
///   (残りは、肺の側を陽に進めている分。手順 4a では、刻みの始めの `Py` で記録していて 1.6 mL 合わなかった)
/// - リークの表示: リークの量 = 1 呼吸周期の「吸気弁 − 呼気弁」の積分、割合 = リークの量 ÷ (リークの量 + 呼気の量)
#[test]
fn volume_difference_equals_the_leak_integral() {
    // トリガーしないように、感度を鈍くする(リークの分だけ「吸気弁 − 呼気弁」が上がる)
    let settings =
        json!({ "mode": "PCV", "pinsp_ccm": 1200, "rate_bpm": 12, "flow_trigger_mlpm": 15_000 });
    let mut machine_side_without_leak = f64::NAN;
    for (name, cuff_k, circuit_k) in [
        ("リークなし", 0.0, 0.0),
        ("カフ漏れ k 2", 2.0, 0.0),
        ("回路のリーク k 2", 0.0, 2.0),
        ("両方", 2.0, 2.0),
    ] {
        let mut sim = sim(&leaky(cuff_k, circuit_k, settings.clone()));
        run_to_breath_start(&mut sim);
        let sums = integrate(&mut sim);
        let measure = sums.measure.expect("測定値");
        let patient_side = sums.q_y_ml - sums.q_cuff_ml - sums.lung_gain_ml;
        let machine_side =
            sums.q_in_ml - sums.q_ex_ml - sums.q_y_ml - sums.q_leak_ml - 1.5 * sums.py_gain_cmh2o;
        let leaked_ml = sums.q_in_ml - sums.q_ex_ml;
        let leak_pct = 100.0 * leaked_ml / (leaked_ml + f64::from(measure.vte_ml));
        println!(
            "{name}: 吸気の量 {} mL・呼気の量 {} mL(差 {})・カフ漏れの積分 {:.2} mL・回路のリークの積分 {:.2} mL・肺の量の増え {:.3} mL・\
             患者の側の残り {patient_side:.4} mL・機械の側の残り {machine_side:.4} mL・リークの表示 {} mL・{:?} %\
             (吸気弁 − 呼気弁 {leaked_ml:.1} mL・÷ (それ + 呼気の量) {leak_pct:.1} %)",
            measure.vti_ml,
            measure.vte_ml,
            measure.vti_ml - measure.vte_ml,
            sums.q_cuff_ml,
            sums.q_leak_ml,
            sums.lung_gain_ml,
            measure.leak_ml,
            measure.leak_pct
        );
        // 患者の側の流量の積分は、0.01 mL まで合う(浮動小数の和の誤差だけ)
        assert!(patient_side.abs() < 0.01, "{name}: {patient_side}");
        // 機械の側の残りは 0.5 mL 未満。リークが無いときの残りから 0.5 mL より大きくは変わらない
        assert!(machine_side.abs() < 0.5, "{name}: {machine_side}");
        if cuff_k == 0.0 && circuit_k == 0.0 {
            machine_side_without_leak = machine_side;
        }
        assert!(
            (machine_side - machine_side_without_leak).abs() < 0.5,
            "{name}: {machine_side} {machine_side_without_leak}"
        );
        // 表示(整数の mL/min の和)は、丸めの 1 mL まで
        let shown = f64::from(measure.vti_ml - measure.vte_ml);
        assert!(
            (shown - sums.q_cuff_ml - sums.lung_gain_ml).abs() <= 1.0,
            "{name}: {shown}"
        );
        // リークの表示: 量は「吸気弁 − 呼気弁」の積分(丸めの 1 mL まで)、割合は 1 % まで。
        // 回路のリークも出る(手順 4a の「吸気の量 − 呼気の量」では、Y ピースより機械の側のリークは出なかった)
        assert!(
            (f64::from(measure.leak_ml) - leaked_ml).abs() <= 1.0,
            "{name}: {} {leaked_ml}",
            measure.leak_ml
        );
        let shown_pct = f64::from(measure.leak_pct.expect("リークの表示"));
        assert!(
            (shown_pct - leak_pct).abs() <= 1.0,
            "{name}: {shown_pct} {leak_pct}"
        );
        if cuff_k == 0.0 && circuit_k == 0.0 {
            assert_eq!(measure.leak_pct, Some(0));
        } else {
            assert!(shown_pct >= 5.0, "{name}: {shown_pct}");
        }
    }
}

/// 回路の安定: 回路のコンプライアンス 0.5 mL/cmH2O・回路のリークの係数 30 L/min でも、Y ピースの圧が振動しない。
/// 圧規定の吸気(目標 17 cmH2O で 124 L/min 漏れる)と、呼気(5 cmH2O で 67 L/min)の両方を見る。
/// - 流量トリガー: 吸気弁が PEEP を保つ分を足すので、呼気の圧は 4.8〜4.9 cmH2O に保たれる。リークは引かないので、
///   肺が吐き終わって「吸気弁 − 呼気弁」が感度(いちばん鈍い 15 L/min)を越えた所で、オートトリガーになる(仕様書のとおり)
/// - 圧トリガー: 呼気の吸気弁は基礎流だけなので、圧はリークで 0 の近くまで下がっていく(トリガーはしない)
#[test]
fn large_leak_with_small_circuit_compliance_does_not_oscillate() {
    for (trigger_type, name) in [("flow", "流量トリガー"), ("pressure", "圧トリガー")] {
        let mut scenario = leaky(
            0.0,
            30.0,
            json!({
                "mode": "PCV", "pinsp_ccm": 1200, "rate_bpm": 12, "trigger_type": trigger_type,
                "flow_trigger_mlpm": 15_000, "pressure_trigger_ccm": 1000
            }),
        );
        set(&mut scenario, "/circuit/cc_ulpc", 500);
        let mut sim = sim(&scenario);
        run_to_breath_start(&mut sim);
        let ticks = record(&mut sim, 12_000);
        let py: Vec<i32> = ticks.iter().map(|t| t.sensed.py_ccm).collect();
        // 吸気の始まり(記録の 0 と、出来事のあった刻みの次)
        let mut starts = vec![0];
        starts.extend(
            ticks
                .iter()
                .enumerate()
                .filter(|(_, t)| !breath_starts(&t.events).is_empty())
                .map(|(i, _)| i + 1),
        );
        // 隣の刻みとの差が、0.05 cmH2O より大きい幅で正負に入れ替わる所(刻みの速さの振動)の数
        let zigzags = py
            .windows(3)
            .filter(|w| (w[1] - w[0]) * (w[2] - w[1]) < 0 && (w[1] - w[0]).abs() > 5)
            .count();
        // 向きの変わり(0.05 cmH2O より大きい振れ)。呼吸 1 つにつき、上がる・下がるの 2 回と、
        // 立ち上がりの終わりの行き過ぎ(1 往復)の 2 回までが自然
        let turns = reversals(&py, 5);
        let (mut insp_turns, mut exp_turns) = (0, 0);
        let (mut insp_range, mut exp_range) = ((i32::MAX, i32::MIN), (i32::MAX, i32::MIN));
        for pair in starts.windows(2) {
            // 吸気時間は 1.0 秒。吸気の終わりの 0.3 秒と、呼気の 0.2 秒後から次の吸気まで
            let late_insp = &py[pair[0] + 700..pair[0] + 1000];
            let exp = &py[pair[0] + 1200..pair[1] - 1];
            insp_turns += reversals(late_insp, 5);
            exp_turns += reversals(exp, 5);
            for &value in late_insp {
                insp_range = (insp_range.0.min(value), insp_range.1.max(value));
            }
            for &value in exp {
                exp_range = (exp_range.0.min(value), exp_range.1.max(value));
            }
        }
        println!(
            "Cc 0.5・回路のリーク k 30({name}): 12 秒の吸気 {} 回・刻みごとのジグザグ {zigzags}・向きの変わり {turns}・\
             吸気の終わりの 0.3 秒の圧 {insp_range:?}(向きの変わり {insp_turns})・呼気(0.2 秒後から)の圧 {exp_range:?}(向きの変わり {exp_turns})・吸気弁の最大 {} mL/min",
            starts.len(),
            ticks.iter().map(|t| t.sensed.q_in_mlpm).max().unwrap_or(0)
        );
        assert!(starts.len() >= 3, "{name}");
        assert_eq!(zigzags, 0, "{name}: 刻みごとに振動している");
        assert!(
            turns <= 4 * starts.len(),
            "{name}: 圧が振動している({turns})"
        );
        assert_eq!(insp_turns, 0, "{name}");
        assert_eq!(exp_turns, 0, "{name}");
        // 吸気の終わりには、目標(17 cmH2O)に届いている(± 0.2 cmH2O)
        assert!(
            insp_range.0 >= 1680 && insp_range.1 <= 1720,
            "{name}: {insp_range:?}"
        );
    }
}

/// カフ漏れで、流量トリガー 2 L/min ではオートトリガーが出て、感度を鈍くすると消える(努力の無い患者)。
/// カフ漏れの係数 1.5 L/min は、PEEP 5 cmH2O で 約 3.4 L/min(「吸気弁 − 呼気弁」がこの分だけ上がる)
#[test]
fn cuff_leak_auto_triggers_until_the_sensitivity_is_dulled() {
    let scenario = leaky(
        1.5,
        0.0,
        json!({ "mode": "PCV", "pinsp_ccm": 1200, "rate_bpm": 10, "flow_trigger_mlpm": 2000 }),
    );
    let mut sim = sim(&scenario);
    let sharp = sim.step(60_000).expect("数値の異常");
    let sharp_starts = breath_starts(&sharp);
    let sharp_auto = sim.metrics().sync.auto_triggers;
    let by_flow = sharp_starts
        .iter()
        .filter(|(_, _, trigger)| *trigger == sim_ventilator::machine::Trigger::Flow)
        .count();
    let rate = sim.view().trend.map(|t| t.rate_total_bpm);
    // 感度を 5 L/min に鈍くする
    set_settings(&mut sim, json!({ "flow_trigger_mlpm": 5000 }));
    // 変えた直後の 1 呼吸は除いて、次の 60 秒を見る
    run_to_breath_start(&mut sim);
    let before = sim.metrics().sync.auto_triggers;
    let dull = sim.step(60_000).expect("数値の異常");
    let dull_starts = breath_starts(&dull);
    let dull_auto = sim.metrics().sync.auto_triggers - before;
    let dull_by_flow = dull_starts
        .iter()
        .filter(|(_, _, trigger)| *trigger == sim_ventilator::machine::Trigger::Flow)
        .count();
    println!(
        "カフ漏れ k 1.5(設定の回数 10): 流量トリガー 2 L/min の 60 秒 → 吸気 {} 回(流量トリガー {by_flow} 回)・オートトリガー {sharp_auto}・回数 {rate:?}。\
         5 L/min の 60 秒 → 吸気 {} 回(流量トリガー {dull_by_flow} 回)・オートトリガー {dull_auto}・回数 {:?}",
        sharp_starts.len(),
        dull_starts.len(),
        sim.view().trend.map(|t| t.rate_total_bpm)
    );
    assert!(by_flow >= 10, "オートトリガーが出ない: {by_flow}");
    assert!(
        sharp_auto >= 10,
        "オートトリガーが数えられていない: {sharp_auto}"
    );
    assert_eq!(dull_by_flow, 0);
    assert_eq!(dull_auto, 0);
    assert_eq!(dull_starts.len(), 10);
}

/// 吸気ホールドで、リークがあると圧が保たれない(リークが無ければ保たれる)。
/// 圧が動くので、「努力あり」の印も付く(機械には、努力とリークの区別がつかない)
#[test]
fn inspiratory_hold_pressure_falls_with_a_leak() {
    let settings =
        json!({ "mode": "VCV", "vt_ml": 500, "rate_bpm": 10, "flow_trigger_mlpm": 15_000 });
    for (name, cuff_k, circuit_k) in [
        ("リークなし", 0.0, 0.0),
        ("カフ漏れ k 2", 2.0, 0.0),
        ("回路のリーク k 2", 0.0, 2.0),
    ] {
        let mut sim = sim(&leaky(cuff_k, circuit_k, settings.clone()));
        run_to_breath_start(&mut sim);
        command(&mut sim, r#"{"type":"insp_hold","pressed":true}"#);
        // 吸気の終わり(1.0 秒)から、弁が閉じる。0.3 秒後と 3.3 秒後の圧を比べる
        let ticks = record(&mut sim, 4300);
        let (early, late) = (ticks[1300].sensed.py_ccm, ticks[4299].sensed.py_ccm);
        command(&mut sim, r#"{"type":"insp_hold","pressed":false}"#);
        let events = sim.step(10).expect("数値の異常");
        let result = events
            .iter()
            .find_map(|event| match event {
                Event::InspHoldResult { result, .. } => Some(*result),
                _ => None,
            })
            .expect("吸気ホールドの結果");
        println!(
            "吸気ホールド({name}): 0.3 秒後の圧 {early}・3.3 秒後の圧 {late}(下がり {})・結果 {result:?}",
            early - late
        );
        if cuff_k == 0.0 && circuit_k == 0.0 {
            assert!((early - late).abs() <= 2, "{name}");
            assert!(!result.unstable);
        } else {
            // 3 秒で 1 cmH2O より大きく下がる
            assert!(early - late > 100, "{name}: {early} {late}");
            assert!(result.unstable, "{name}");
        }
    }
}

/// 回路が外れた状態: Y ピースの圧は 0。患者は、大気からチューブを通して吸える。機械の送る気体は大気へ逃げる。
/// 気道内圧の下限(2 呼吸)と、分時換気量の下限のアラームが鳴る。つなぎ直すと止む
#[test]
fn disconnected_circuit() {
    // 努力のある患者の量規定(回数 12)
    let mut scenario = effort_steady();
    set(
        &mut scenario,
        "/machine/settings",
        json!({ "mode": "VCV", "vt_ml": 450, "rate_bpm": 12 }),
    );
    let mut sim = sim(&scenario);
    sim.step(5000).expect("数値の異常");
    let limits = sim.view().alarm_limits;
    sim.debug_set_disconnected(true);
    let off_tick = sim.tick();
    let mut events = Vec::new();
    let (mut py_max, mut py_min) = (i32::MIN, i32::MAX);
    let (mut lung_min, mut lung_max) = (f64::MAX, f64::MIN);
    let mut inhaled_lpm_max = 0;
    for step in 0..30_000 {
        events.extend(sim.step(1).expect("数値の異常"));
        // 外した直後の 1 秒(肺が PEEP から大気まで吐く間)は除く
        if step >= 1000 {
            py_max = py_max.max(sim.debug_sensed().py_ccm);
            py_min = py_min.min(sim.debug_sensed().py_ccm);
            lung_min = lung_min.min(sim.debug_state().lung_volume_l());
            lung_max = lung_max.max(sim.debug_state().lung_volume_l());
            inhaled_lpm_max = inhaled_lpm_max.max(sim.debug_sensed().q_lung_mlpm);
        }
    }
    let off = alarm_log(&events);
    let ends = breath_ends(&events);
    let last = ends.last().expect("呼吸").2;
    println!(
        "回路外れ(30 秒): 圧 {py_min}〜{py_max}・肺の量 {:.0}〜{:.0} mL(患者が大気から吸う量 {:.0} mL)・肺への流量の最大 {} mL/min・\
         最後の呼吸 ピーク圧 {}・吸気の量 {}・呼気の量 {}・リーク {:?} %・アラーム {:?}(上下限 {limits:?})",
        lung_min * 1000.0,
        lung_max * 1000.0,
        (lung_max - lung_min) * 1000.0,
        inhaled_lpm_max,
        last.peak_ccm,
        last.vti_ml,
        last.vte_ml,
        last.leak_pct,
        off.iter()
            .map(|(tick, kind, started)| format!("{} {kind:?} {started}", tick - off_tick))
            .collect::<Vec<_>>()
    );
    assert_eq!((py_min, py_max), (0, 0));
    // 患者は大気から吸える(努力 10 cmH2O で 100 mL より多い)
    assert!(lung_max - lung_min > 0.1);
    assert!(inhaled_lpm_max > 5000);
    assert_eq!(last.peak_ccm, 0);
    // 機械の側の Y ピースの流量は、大気へ逃げる送気(患者の向き)だけ。戻ってくる気体は無いので、呼気の量は 0
    // (呼気相に逃げた基礎流・PEEP を保つ分は負の量になるが、表示は 0 で止める。分時換気量も 0)
    assert_eq!(last.vte_ml, 0);
    assert!(last.vti_ml >= 0 && last.leak_ml > 0, "{last:?}");
    assert_eq!(last.leak_pct, Some(100));
    assert_eq!(sim.view().trend.map(|t| t.minute_volume_mlpm), Some(0));
    let started = |kind| {
        off.iter()
            .find(|(_, k, on)| *k == kind && *on)
            .map(|(tick, _, _)| tick - off_tick)
    };
    let paw_low = started(AlarmKind::PawLow).expect("気道内圧の下限が鳴らない");
    let mv_low = started(AlarmKind::MvLow).expect("分時換気量の下限が鳴らない");
    println!("  気道内圧の下限 {paw_low} ms 後・分時換気量の下限 {mv_low} ms 後");
    assert!(sim.view().alarms.contains(&AlarmKind::PawLow));
    assert!(sim.view().alarms.contains(&AlarmKind::MvLow));

    // つなぎ直す
    sim.debug_set_disconnected(false);
    let on_tick = sim.tick();
    let events = sim.step(60_000).expect("数値の異常");
    let on = alarm_log(&events);
    println!(
        "つなぎ直す: アラーム {:?}・60 秒後の圧の測定 {:?}",
        on.iter()
            .map(|(tick, kind, started)| format!("{} {kind:?} {started}", tick - on_tick))
            .collect::<Vec<_>>(),
        sim.view().last_breath.map(|b| (b.peak_ccm, b.vte_ml))
    );
    for kind in [AlarmKind::PawLow, AlarmKind::MvLow] {
        assert!(
            on.iter().any(|(_, k, started)| *k == kind && !started),
            "{kind:?} が止まない"
        );
    }
    assert!(!sim.view().alarms.contains(&AlarmKind::PawLow));
    assert!(!sim.view().alarms.contains(&AlarmKind::MvLow));
}
