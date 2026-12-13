//! ガス交換と循環(docs/models/ventilator.md「ガス交換」「循環(簡易)」)。式の確かめ・仕様書の確かめの値・教材との比べ。
//! 実測値は `--nocapture` で表示する。

mod common;

use common::*;
use serde_json::json;
use sim_ventilator::gas::GasReading;
use sim_ventilator::machine::alarm::AlarmKind;
use sim_ventilator::{Event, Sim};

fn reading(sim: &Sim) -> GasReading {
    sim.debug_gas_reading().expect("ガス交換が無い")
}

fn step_ms(sim: &mut Sim, ms: u64) -> Vec<Event> {
    sim.step(u32::try_from(ms).unwrap_or(u32::MAX))
        .expect("数値の異常")
}

/// 肺胞換気量の式: 落ち着いた PaCO2 = 0.863 × V̇CO2 ÷ V̇A(± 2 mmHg)。設定を変えて 40 分流した後の PaCO2 と、
/// 最後の 60 秒の肺胞換気量からの値を比べる。換気を少し変えた後(肺胞換気量 約 4.3 L/min)の遅い成分の時定数は
/// 12〜13 分(仕様書の導出)。10〜30 分の `ln(PaCO2 − 落ち着いた値)` の傾きから測る
#[test]
fn paco2_follows_alveolar_ventilation() {
    for rate in [13, 18] {
        let mut sim = sim(&fixture("normal"));
        let start = reading(&sim).paco2_mmhg;
        set_settings(&mut sim, json!({ "rate_bpm": rate }));
        let mut trace = vec![start];
        for _ in 1..=40 {
            step_ms(&mut sim, 60_000);
            trace.push(reading(&sim).paco2_mmhg);
        }
        let metrics = sim.metrics();
        let gas = metrics.gas.expect("ガスの指標");
        let steady = f64::from(gas.steady_paco2_dmmhg.expect("落ち着いた PaCO2")) / 10.0;
        let last = trace[40];
        let tau_min = 20.0 / ((trace[10] - steady) / (trace[30] - steady)).ln();
        // 変化の 63 % に届いた時刻(1 分ごとの値を線形に内挿)
        let target = start + (steady - start) * (1.0 - (-1.0f64).exp());
        let reached = trace
            .windows(2)
            .position(|pair| pair[1] <= target)
            .map(|minute| {
                minute as f64 + (trace[minute] - target) / (trace[minute] - trace[minute + 1])
            });
        println!(
            "回数 12 → {rate}: PaCO2 {start:.1} → 40 分 {last:.1}・式の値 {steady:.1}(V̇A {} mL/min)・遅い成分の時定数 {tau_min:.1} 分・\
             63 % に届く {reached:.1?} 分・5 分ごと {:?}",
            gas.alveolar_ventilation_mlpm,
            trace
                .iter()
                .step_by(5)
                .map(|value| format!("{value:.1}"))
                .collect::<Vec<_>>()
        );
        assert!((last - steady).abs() <= 2.0);
        if rate == 13 {
            assert!((11.5..=14.5).contains(&tau_min), "時定数 {tau_min}");
        }
    }
}

/// 開始の状態は落ち着いた状態。シャント 0・FiO2 21 % なら PaO2 = PAO2 = 0.21 × 713 − PaCO2 ÷ 0.8。
/// 回数を変えた症例(PaCO2 がおよそ 40・60・80)で比べる
#[test]
fn zero_shunt_pao2_equals_alveolar_gas_equation() {
    for rate in [12, 8, 6] {
        let mut scenario = fixture("normal");
        set(
            &mut scenario,
            "/machine/settings",
            json!({ "mode": "VCV", "fio2_pct": 21, "rate_bpm": rate }),
        );
        set(&mut scenario, "/gas", json!({ "shunt_fixed_pct": 0 }));
        let mut sim = sim_linked(&scenario);
        let start = reading(&sim);
        // 1 呼吸の中の上下をならすため、60 秒の間 100 ms ごとの値を平均する
        let (mut paco2, mut pao2) = (0.0, 0.0);
        for _ in 0..600 {
            step_ms(&mut sim, 100);
            let r = reading(&sim);
            assert!(r.shunt.abs() < 1e-12);
            paco2 += r.paco2_mmhg / 600.0;
            pao2 += r.pao2_mmhg / 600.0;
        }
        let pao2_eq = 0.21 * 713.0 - paco2 / 0.8;
        println!(
            "回数 {rate}: PaCO2 {paco2:.1}・PaO2 {pao2:.1}・式 {pao2_eq:.1}(差 {:.1})・開始 PaCO2 {:.1} PaO2 {:.1}・SaO2 {:.3}・pH {:.3}",
            pao2 - pao2_eq,
            start.paco2_mmhg,
            start.pao2_mmhg,
            start.sao2,
            start.ph
        );
        assert!((pao2 - pao2_eq).abs() < 2.0, "{rate}");
        assert!((paco2 - start.paco2_mmhg).abs() < 1.0);
    }
}

/// 無呼吸(回路外れ・努力なし): PaCO2 は始めの 1 分で跳ね(速いため)、その後は約 3 mmHg/分(V̇CO2 ÷ (K1 + K2))で上がる。
/// 肺胞の酸素は下がる。EtCO2 は 30 秒で 0(呼吸を検出しない)になり、EtCO2 の下限のアラームが鳴る
#[test]
fn apnea_raises_paco2() {
    let mut sim = sim(&fixture("normal"));
    let start = reading(&sim);
    sim.debug_set_disconnected(true);
    let mut rows = vec![(0, start.paco2_mmhg, start.pao2_alv_mmhg, start.pao2_mmhg)];
    let mut events = Vec::new();
    for half in 1..=6 {
        events.extend(step_ms(&mut sim, 30_000));
        let r = reading(&sim);
        rows.push((half * 30, r.paco2_mmhg, r.pao2_alv_mmhg, r.pao2_mmhg));
    }
    let printable: Vec<String> = rows
        .iter()
        .map(|row| format!("{} 秒 {:.1}/{:.1}/{:.1}", row.0, row.1, row.2, row.3))
        .collect();
    println!("無呼吸(回路外れ): PaCO2/PAO2/PaO2 {printable:?}");
    let jump = rows[2].1 - rows[0].1;
    let slope = (rows[6].1 - rows[2].1) / 2.0;
    println!("  始めの 1 分の上がり {jump:.1} mmHg・その後 {slope:.2} mmHg/分");
    assert!(jump > slope && jump < 12.0);
    assert!((2.5..=4.0).contains(&slope), "{slope}");
    assert!(rows[6].2 < rows[0].2 - 100.0);
    assert_eq!(sim.debug_gas().and_then(|gas| gas.etco2_dmmhg()), Some(0));
    assert!(events.iter().any(|event| matches!(
        event,
        Event::AlarmStarted {
            alarm: AlarmKind::Etco2Low,
            ..
        }
    )));
}

/// 正常肺で PEEP 0 にしても、シャントは増えすぎない(つぶれる分の既定は 0 %・固定 2 %)。
/// つぶれる分を書いた肺(30 %)は、PEEP を下げると開きが閉じてシャントが増え、PEEP を上げると戻る
#[test]
fn peep_and_recruitment() {
    let mut sim = sim(&fixture("normal"));
    set_settings(&mut sim, json!({ "peep_ccm": 0 }));
    step_ms(&mut sim, 300_000);
    let normal = reading(&sim);
    println!(
        "正常肺 PEEP 0 の 5 分: シャント {:.3}・PaO2 {:.1}",
        normal.shunt, normal.pao2_mmhg
    );
    assert!(normal.shunt < 0.05);

    let mut scenario = fixture("ards-pcv");
    set(
        &mut scenario,
        "/gas",
        json!({ "shunt_fixed_pct": 5, "shunt_recruitable_pct": 30, "popen_ccm": 2500, "pclosed_ccm": 500 }),
    );
    let mut sim = common::sim(&scenario);
    let start = reading(&sim);
    set_settings(&mut sim, json!({ "peep_ccm": 300 }));
    step_ms(&mut sim, 180_000);
    let low = reading(&sim);
    set_settings(&mut sim, json!({ "peep_ccm": 1500 }));
    step_ms(&mut sim, 300_000);
    let high = reading(&sim);
    println!(
        "つぶれる肺: 開始 シャント {:.3} PaO2 {:.1}・PEEP 3 の 3 分 {:.3} {:.1}・PEEP 15 の 5 分 {:.3} {:.1}",
        start.shunt, start.pao2_mmhg, low.shunt, low.pao2_mmhg, high.shunt, high.pao2_mmhg
    );
    assert!(low.shunt > start.shunt + 0.03);
    assert!(high.shunt < low.shunt - 0.05);
    assert!(high.pao2_mmhg > low.pao2_mmhg);
}

/// シャントと開きの係数は、区画ごとに実際に使う値(区画に書いた値、無ければ全体の値)で検査する。
/// 区画と全体に書き分けて、組み合わせが範囲の外になる症例を弾く
#[test]
fn shunt_checks_use_effective_values() {
    let build = |gas: serde_json::Value, compartment: serde_json::Value| {
        let mut scenario = fixture("normal-2c");
        set(&mut scenario, "/gas", gas);
        let mut first = json!({ "w_pct": 55 });
        for (key, value) in compartment.as_object().expect("オブジェクト") {
            first[key] = value.clone();
        }
        set(
            &mut scenario,
            "/lung/compartments",
            json!([first, { "w_pct": 45 }]),
        );
        Sim::new(&scenario.to_string(), 1)
    };
    // 固定(区画)50 % + 開けば減る分(全体)60 % = 110 %
    let error = build(
        json!({ "shunt_recruitable_pct": 60 }),
        json!({ "shunt_fixed_pct": 50 }),
    )
    .expect_err("区画と全体を合わせて 100 % を越える");
    assert!(error.to_string().contains("100 以下"), "{error}");
    // 全部つぶれる経肺圧(区画)9 cmH2O が、全部開く経肺圧(全体)8 cmH2O より高い
    let error = build(json!({ "popen_ccm": 800 }), json!({ "pclosed_ccm": 900 }))
        .expect_err("pclosed が popen より高い");
    assert!(error.to_string().contains("pclosed_ccm"), "{error}");
    // 既定の固定の分(2 %)も数える
    assert!(build(json!({}), json!({ "shunt_recruitable_pct": 99 })).is_err());
    // 合っている組み合わせは通る
    build(json!({ "popen_ccm": 800 }), json!({ "pclosed_ccm": 500 })).expect("通る");
    build(
        json!({ "shunt_recruitable_pct": 30 }),
        json!({ "shunt_fixed_pct": 20 }),
    )
    .expect("通る");
}

/// 片肺挿管: 左は換気されず(`v` が 5 分の時定数で下がる)、5 分でシャントが約 24 %、酸素化が下がる。
/// チューブを引き戻すと、換気が戻って(2 分の時定数)酸素化も戻る
#[test]
fn mainstem_intubation_raises_shunt() {
    let scenario = with_events(
        fixture("normal-2c"),
        json!([{ "id": "tube", "trigger": { "type": "time", "at_ms": 1 },
                 "change": { "type": "mainstem_intubation" } }]),
    );
    let mut sim = sim(&scenario);
    let start = reading(&sim);
    let mut rows = Vec::new();
    for minute in 1..=5 {
        step_ms(&mut sim, 60_000);
        let r = reading(&sim);
        rows.push(format!(
            "{minute} 分 {:.3}/{:.1}/{:.1}",
            r.shunt, r.pao2_mmhg, r.paco2_mmhg
        ));
    }
    let five = reading(&sim);
    sim.apply_json(r#"{"type":"fix","site":"tube_depth"}"#)
        .expect("直せない");
    step_ms(&mut sim, 320_000);
    let back = reading(&sim);
    println!(
        "片肺挿管: 開始 シャント {:.3} PaO2 {:.1}・シャント/PaO2/PaCO2 {rows:?}・引き戻して 5 分 {:.3} {:.1}",
        start.shunt, start.pao2_mmhg, back.shunt, back.pao2_mmhg
    );
    assert!((0.18..=0.30).contains(&five.shunt), "{}", five.shunt);
    assert!(five.pao2_mmhg < start.pao2_mmhg - 50.0);
    assert!(back.shunt < 0.08);
    assert!(back.pao2_mmhg > five.pao2_mmhg + 50.0);
}

/// 循環: PEEP 5 → 15 で胸腔内圧が上がり、心拍出量と平均血圧が下がる(仕様書の確かめ: 正常肺 0.75 倍・0.82 倍、
/// ARDS 0.85 倍・0.89 倍、ARDS で vol 2 なら 0.70 倍・0.78 倍)。開始は基準(1 倍・症例の血圧)
#[test]
fn peep_lowers_cardiac_output() {
    let cases = [
        ("正常肺", fixture("normal"), 100, 0.75, 0.82),
        ("ARDS", fixture("ards-pcv"), 100, 0.85, 0.89),
        ("ARDS vol 2", fixture("ards-pcv"), 200, 0.70, 0.78),
    ];
    for (name, mut scenario, volume_pct, co_expected, map_expected) in cases {
        set(
            &mut scenario,
            "/circulation",
            json!({ "volume_pct": volume_pct }),
        );
        set(&mut scenario, "/machine/settings/peep_ccm", 500);
        let mut sim = sim(&scenario);
        let start = reading(&sim);
        let monitor = sim.view().monitor.expect("モニター");
        assert!((start.co_ratio - 1.0).abs() < 1e-9);
        assert_eq!(monitor.map_mmhg, 80);
        set_settings(&mut sim, json!({ "peep_ccm": 1500 }));
        step_ms(&mut sim, 120_000);
        let r = reading(&sim);
        let map_ratio = r.map_mmhg / 80.0;
        println!(
            "{name}: PEEP 5 → 15 の 2 分 心拍出量 {:.3} 倍(仕様書 {co_expected})・平均血圧 {:.3} 倍(仕様書 {map_expected})・\
             {:.0} mmHg・心拍数 {}",
            r.co_ratio,
            map_ratio,
            r.map_mmhg,
            sim.view().monitor.map_or(0, |m| m.hr_bpm)
        );
        assert!((r.co_ratio - co_expected).abs() <= 0.08, "{name}");
        assert!((map_ratio - map_expected).abs() <= 0.06, "{name}");
    }
}

/// 緊張性気胸: 漏れ始めから 30 秒ごとに 5 分まで、SpO2・EtCO2・平均血圧・心拍出量を並べ、教材(SpO2 99 → 92 → 71 → 63・
/// EtCO2 42 → 43 → 24 → 21・平均血圧 約 130 → 37)と向きと大きさを比べる(合わせ込まない)
#[test]
fn tension_pneumothorax_table() {
    let mut scenario = with_events(
        fixture("normal-2c"),
        json!([{ "id": "px", "trigger": { "type": "time", "at_ms": 10000 },
                 "change": { "type": "tension_pneumothorax", "side": "right", "gpx_ul_per_s_cmh2o": 11000 } }]),
    );
    set(
        &mut scenario,
        "/machine/settings",
        json!({ "mode": "VCV", "vt_ml": 500, "peep_ccm": 500, "fio2_pct": 40 }),
    );
    set(
        &mut scenario,
        "/machine/alarm_limits",
        json!({ "paw_high_ccm": 7000 }),
    );
    set(&mut scenario, "/circulation", json!({ "map_mmhg": 130 }));
    let mut sim = sim(&scenario);
    step_ms(&mut sim, 10_000);
    let mut rows = Vec::new();
    for half in 0..=10u64 {
        if half > 0 {
            step_ms(&mut sim, 30_000);
        }
        let view = sim.view();
        let monitor = view.monitor.expect("モニター");
        let r = reading(&sim);
        rows.push((
            half * 30,
            monitor.spo2_permil,
            view.etco2_dmmhg.unwrap_or(0),
            monitor.map_mmhg,
            r.co_ratio,
            r.shunt,
        ));
    }
    for row in &rows {
        println!(
            "{:>3} 秒: SpO2 {:.1} %・EtCO2 {:.1} mmHg・平均血圧 {} mmHg・心拍出量 {:.2} 倍・シャント {:.3}",
            row.0,
            f64::from(row.1) / 10.0,
            f64::from(row.2) / 10.0,
            row.3,
            row.4,
            row.5
        );
    }
    let first = rows[0];
    let last = rows[10];
    // 向き: SpO2・EtCO2・血圧・心拍出量が下がる
    assert!(last.1 < first.1 - 50, "SpO2");
    assert!(last.2 < first.2 - 50, "EtCO2");
    assert!(last.3 < first.3 / 2, "平均血圧");
    assert!(last.4 < 0.5, "心拍出量");
}

/// CO2 の産生が増える(発熱・敗血症の `patient_change`)と、PaCO2 と EtCO2 が上がる。EtCO2 の上限のアラームが鳴る
#[test]
fn vco2_change_raises_paco2() {
    let scenario = with_events(
        fixture("normal"),
        json!([{ "id": "fever", "trigger": { "type": "time", "at_ms": 1 }, "ramp_ms": 60000,
                 "change": { "type": "patient_change", "vco2_pct": 180 } }]),
    );
    let mut sim = sim(&scenario);
    let start = reading(&sim);
    let events = step_ms(&mut sim, 900_000);
    let r = reading(&sim);
    let etco2 = sim.view().etco2_dmmhg.unwrap_or(0);
    let alarms: Vec<_> = events
        .iter()
        .filter_map(|event| match event {
            Event::AlarmStarted { tick, alarm, .. } => Some((*tick, *alarm)),
            _ => None,
        })
        .collect();
    println!(
        "V̇CO2 180 %: PaCO2 {:.1} → 15 分 {:.1}・EtCO2 {:.1}・pH {:.3}・アラーム {alarms:?}",
        start.paco2_mmhg,
        r.paco2_mmhg,
        f64::from(etco2) / 10.0,
        r.ph
    );
    assert!(r.paco2_mmhg > start.paco2_mmhg + 15.0);
    assert!(
        alarms
            .iter()
            .any(|&(_, alarm)| alarm == AlarmKind::Etco2High)
    );
    // 範囲(50〜250 %)の外はエラー
    let broken = with_events(
        fixture("normal"),
        json!([{ "id": "fever", "trigger": { "type": "time", "at_ms": 1 },
                 "change": { "type": "patient_change", "vco2_pct": 300 } }]),
    );
    assert!(Sim::new(&broken.to_string(), 1).is_err());
}

/// 100 % 酸素の間は、吸気の酸素濃度が 100 %(PaO2 が上がる)
#[test]
fn o2_boost_raises_pao2() {
    let mut sim = sim(&fixture("ards-pcv"));
    let start = reading(&sim);
    sim.apply_json(r#"{"type":"o2_boost","on":true}"#)
        .expect("100 % 酸素");
    step_ms(&mut sim, 110_000);
    let boosted = reading(&sim);
    println!(
        "100 % 酸素: PaO2 {:.1} → {:.1}・PAO2 {:.1} → {:.1}",
        start.pao2_mmhg, boosted.pao2_mmhg, start.pao2_alv_mmhg, boosted.pao2_alv_mmhg
    );
    assert!(boosted.pao2_mmhg > start.pao2_mmhg + 100.0);
}

/// 低い酸素化(FiO2 21 %・シャント 30 %)では SpO2 が下がり、SpO2 の下限のアラームが鳴る。酸素を上げると止む
#[test]
fn spo2_low_alarm() {
    let mut scenario = fixture("normal");
    set(&mut scenario, "/gas", json!({ "shunt_fixed_pct": 30 }));
    set(&mut scenario, "/machine/settings/fio2_pct", 21);
    let mut sim = sim(&scenario);
    let start = sim.view();
    println!(
        "シャント 30 %・FiO2 21 %: SpO2 {:?}・アラーム {:?}",
        start.monitor, start.alarms
    );
    assert!(start.alarms.contains(&AlarmKind::Spo2Low));
    set_settings(&mut sim, json!({ "fio2_pct": 100 }));
    let events = step_ms(&mut sim, 120_000);
    assert!(events.iter().any(|event| matches!(
        event,
        Event::AlarmEnded {
            alarm: AlarmKind::Spo2Low,
            ..
        }
    )));
    println!("FiO2 100 % の 2 分: SpO2 {:?}", sim.view().monitor);
}

/// 努力のある患者をガス交換へつなぐ。CO2 の産生が PSV 8 の換気に合っている(400 mL/min)と、PaCO2 は設定点の近くで
/// 自発呼吸が続く。支えすぎ(200 mL/min)は PaCO2 が下がって駆動が 0 になり、無呼吸 → バックアップ換気に入る
#[test]
fn drive_follows_paco2() {
    for vco2 in [400, 200] {
        let mut scenario = fixture("effort-psv");
        set(&mut scenario, "/gas", json!({ "vco2_mlpm": vco2 }));
        let mut sim = sim_linked(&scenario);
        let start = reading(&sim);
        let mut rows = Vec::new();
        for minute in 1..=5 {
            step_ms(&mut sim, 60_000);
            rows.push(format!(
                "{minute} 分 {:.1}/{:.2}",
                reading(&sim).paco2_mmhg,
                sim.debug_state().drive
            ));
        }
        let metrics = sim.metrics();
        println!(
            "PSV 8・V̇CO2 {vco2}: 開始 PaCO2 {:.1}・PaCO2/駆動 {rows:?}・バックアップ換気 {} 回・自発 {} 回",
            start.paco2_mmhg, metrics.sync.backup_entries, metrics.spontaneous_breaths
        );
        let last = reading(&sim).paco2_mmhg;
        if vco2 == 400 {
            assert!((last - 40.0).abs() < 4.0);
            assert!(metrics.spontaneous_breaths > 50 && metrics.sync.backup_entries == 0);
        } else {
            assert!(start.paco2_mmhg < 30.0 && last < 30.0);
            assert!(metrics.sync.backup_entries >= 1);
            assert!(sim.debug_state().drive < 0.01);
        }
    }
}
