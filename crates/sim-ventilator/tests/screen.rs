//! 画面が要る口(docs/models/ventilator.md「コアの口」の「画面の口」):
//! - `settings_spec`: 範囲の端はコアの検査(`set_settings`・`set_alarm_limits`)を通り、刻み 1 つ外は弾かれる(全項目)。
//!   モードごとの項目に無い設定は、そのモードの動きを変えない
//! - `view.settings_flow_lpm`: 基礎の課題の気道抵抗の問いの正解が使う値と同じ。量規定の矩形の流量以外は無い
//! - `view.measured` のホールドの「圧が安定しない」の印・揺れの幅が、出来事の値と同じ
//! - `view.inspect_sites`: 一覧にある箇所は `inspect` が通り、無い箇所はエラー(全症例)
//! - `view.visible`: 回路の水と外れた接続だけを出し、直すと消える。計らないと分からない異常は出さない
//! - どれも読むだけで、状態のハッシュは変わらない

mod common;

use std::path::Path;

use common::*;
use serde_json::{Value, json};
use sim_ventilator::machine::settings::{Mode, NppvType};
use sim_ventilator::machine::spec::{FieldSpec, mode_fields, settings_spec};
use sim_ventilator::questions::{Given, Quantity, Shown, compute};
use sim_ventilator::scenario::Site;
use sim_ventilator::visible::{VisibleView, WaterLevel, WaterView};
use sim_ventilator::{Event, Sim};

/// 設定を変える(通れば true)。`base` は変えない
fn accepts(base: &Sim, kind: &str, change: &Value) -> bool {
    let mut sim = base.clone();
    let mut command = change.clone();
    set(&mut command, "/type", kind);
    sim.apply_json(&command.to_string()).is_ok()
}

/// 端の値を通すために、ほかの項目を合わせる組(設定どうしの制約に当たらないように)。
/// どれか 1 つで通れば、端は使える。刻み 1 つ外は、どの組でも弾かれること
fn contexts() -> [Value; 7] {
    [
        json!({}),
        // 吸気時間・ポーズの上限は、回数を下げないと周期の 80 % を越える
        json!({ "rate_bpm": 4 }),
        // 回数の上限は、吸気時間を短くしないと周期の 80 % を越える
        json!({ "ti_ms": 300, "pause_ms": 0 }),
        // SIMV の回数の下限 2 は、無呼吸時間を周期より長くする
        json!({ "apnea_ms": 60_000 }),
        // EPAP の上限 20 は、IPAP を 22 以上にする
        json!({ "ipap_ccm": 4000 }),
        // IPAP の下限 5 は、S・S/T では EPAP の下限 4 + 2 に届かない。CPAP だけで使える
        json!({ "nppv_type": "CPAP" }),
        json!({ "nppv_ti_ms": 400 }),
    ]
}

fn with_field(context: &Value, field: &str, value: Value) -> Value {
    let mut change = context.clone();
    set(&mut change, &format!("/{field}"), value);
    change
}

/// モードの基の状態(準備の時間の後)。NPPV はマスクの症例
fn mode_base(mode: Mode) -> Sim {
    if mode == Mode::Nppv {
        return sim(&fixture("nppv"));
    }
    let mut base = sim(&fixture("normal"));
    let mode_name = serde_json::to_value(mode).expect("JSON");
    command(
        &mut base,
        &json!({ "type": "set_settings", "mode": mode_name }).to_string(),
    );
    base
}

/// 範囲の端はコアの検査を通り、刻み 1 つ外(範囲の外・刻みに合わない値)は弾かれる。設定とアラームの上下限の全項目
#[test]
fn spec_edges_pass_and_one_step_out_fails() {
    let spec = settings_spec();
    assert_eq!(spec.modes.len(), Mode::ALL.len());
    let mut checked = 0;
    for mode_spec in &spec.modes {
        let base = mode_base(mode_spec.mode);
        let mode = mode_spec.mode;
        for field in &mode_spec.fields {
            match field {
                FieldSpec::Number {
                    field,
                    min,
                    max,
                    step,
                    ..
                } => {
                    for edge in [*min, *max] {
                        let passed = contexts().iter().any(|context| {
                            accepts(
                                &base,
                                "set_settings",
                                &with_field(context, field, edge.into()),
                            )
                        });
                        assert!(passed, "{mode:?} {field} = {edge} が通らない");
                    }
                    let mut outside = vec![min - step, max + step];
                    if *step > 1 {
                        outside.push(min + step / 2);
                    }
                    for value in outside {
                        for context in contexts() {
                            assert!(
                                !accepts(
                                    &base,
                                    "set_settings",
                                    &with_field(&context, field, value.into())
                                ),
                                "{mode:?} {field} = {value} が通った({context})"
                            );
                        }
                    }
                }
                FieldSpec::Choice { field, options } => {
                    assert!(!options.is_empty());
                    for option in options {
                        let passed = contexts().iter().any(|context| {
                            accepts(
                                &base,
                                "set_settings",
                                &with_field(context, field, option.as_str().into()),
                            )
                        });
                        assert!(passed, "{mode:?} {field} = {option} が通らない");
                    }
                    assert!(!accepts(
                        &base,
                        "set_settings",
                        &with_field(&json!({}), field, "nope".into())
                    ));
                }
            }
            checked += 1;
        }
    }
    let base = sim(&fixture("normal"));
    for item in &spec.alarm_limits {
        let FieldSpec::Number {
            field,
            min,
            max,
            step,
            ..
        } = item
        else {
            panic!("アラームの上下限は数の項目: {item:?}");
        };
        for edge in [*min, *max] {
            assert!(
                accepts(&base, "set_alarm_limits", &with_partner_open(field, edge)),
                "{field} = {edge} が通らない"
            );
        }
        let mut outside = vec![min - step, max + step];
        if *step > 1 {
            outside.push(min + step / 2);
        }
        for value in outside {
            assert!(
                !accepts(&base, "set_alarm_limits", &json!({ *field: value })),
                "{field} = {value} が通った"
            );
        }
        checked += 1;
    }
    assert_eq!(spec.alarm_limits.len(), 14);
    println!("確かめた項目: {checked}");
}

/// アラームの上下限の 1 項目を変える命令。下限は上限より低くしか置けないので、対になる側を端まで開けておく
/// (下限なら対の上限を最大に、上限なら対の下限を 0 = 鳴らないに)
fn with_partner_open(field: &str, value: i64) -> Value {
    let partner = [
        ("paw_low_ccm", "paw_high_ccm", 8000),
        ("paw_high_ccm", "paw_low_ccm", 0),
        ("mv_low_mlpm", "mv_high_mlpm", 60_000),
        ("mv_high_mlpm", "mv_low_mlpm", 0),
        ("vt_low_ml", "vt_high_ml", 3000),
        ("vt_high_ml", "vt_low_ml", 0),
        ("etco2_low_dmmhg", "etco2_high_dmmhg", 1000),
        ("etco2_high_dmmhg", "etco2_low_dmmhg", 0),
        ("hr_low_bpm", "hr_high_bpm", 250),
        ("hr_high_bpm", "hr_low_bpm", 0),
        ("abp_low_mmhg", "abp_high_mmhg", 300),
        ("abp_high_mmhg", "abp_low_mmhg", 0),
    ];
    let mut change = json!({ field: value });
    if let Some((_, other, open)) = partner.iter().find(|(name, _, _)| *name == field) {
        change[*other] = json!(open);
    }
    change
}

/// 30 秒ぶんの波形と出来事
fn trace(scenario: &Value) -> (Vec<f32>, String) {
    let mut sim = sim(scenario);
    let mut samples = Vec::new();
    let mut events = Vec::new();
    for _ in 0..30 {
        events.extend(sim.step(1000).expect("数値の異常"));
        samples.extend(sim.take_samples());
    }
    (samples, format!("{events:?}"))
}

/// モードの症例(吸気努力あり)。NPPV は S/T と S の 2 つ
fn mode_scenarios(mode: Mode) -> Vec<Value> {
    if mode == Mode::Nppv {
        return ["ST", "S"]
            .into_iter()
            .map(|nppv_type| {
                let mut scenario = fixture("nppv");
                set(&mut scenario, "/machine/settings/nppv_type", nppv_type);
                scenario
            })
            .collect();
    }
    let mut scenario = fixture("effort-psv");
    let mode_name = serde_json::to_value(mode).expect("JSON");
    set(
        &mut scenario,
        "/machine/settings",
        json!({ "mode": mode_name, "ps_ccm": 800 }),
    );
    vec![scenario]
}

/// モードごとの項目は、そのモードで効く設定だけを出す: 項目に無い設定を、症例の始めの値で変えても、
/// 波形と出来事は 1 つも変わらない(吸気努力のある患者で、トリガー・終了も通す)
#[test]
fn fields_outside_the_mode_do_not_matter() {
    let spec = settings_spec();
    for mode in Mode::ALL {
        let numbers = sim_ventilator::machine::settings::number_items(mode);
        let shown = mode_fields(mode);
        for scenario in mode_scenarios(mode) {
            let baseline = trace(&scenario);
            let nominal = sim(&scenario).view().settings;
            let nominal = serde_json::to_value(&nominal).expect("JSON");
            let mut changed = Vec::new();
            for item in numbers.iter().filter(|item| !shown.contains(&item.field)) {
                let current = nominal[item.field].as_i64().expect("数");
                let other = if current == item.range.min {
                    item.range.max
                } else {
                    item.range.min
                };
                changed.push((item.field, Value::from(other)));
            }
            let choices = spec
                .modes
                .iter()
                .flat_map(|m| m.fields.iter())
                .filter_map(|f| match f {
                    FieldSpec::Choice { field, options } => Some((*field, options.clone())),
                    FieldSpec::Number { .. } => None,
                });
            for (field, options) in choices {
                if shown.contains(&field) || changed.iter().any(|(f, _)| *f == field) {
                    continue;
                }
                let current = nominal[field].as_str().expect("文字");
                let other = options
                    .iter()
                    .find(|o| o.as_str() != current)
                    .expect("ほかの選択肢");
                changed.push((field, Value::from(other.as_str())));
            }
            for (field, value) in &changed {
                let mut variant = scenario.clone();
                set(
                    &mut variant,
                    &format!("/machine/settings/{field}"),
                    value.clone(),
                );
                assert!(
                    trace(&variant) == baseline,
                    "{mode:?}: 項目に無い {field} = {value} で動きが変わった"
                );
            }
            println!("{mode:?}: 項目に無い {} 個は効かない", changed.len());
        }
    }
}

/// 気道抵抗の問いの症例(線形の肺・矩形の VCV)。吸気時間 1.1 秒で、流量が割り切れない(470 × 60 ÷ 1.1 = 25.6)
fn resistance_drill(settings: Value) -> Value {
    let mut scenario = linear(50.0, 10.0, 10.0);
    set(&mut scenario, "/machine/settings", settings);
    set(
        &mut scenario,
        "/questions",
        json!([{ "type": "calc", "text": "気道抵抗は", "quantity": "airway_resistance" }]),
    );
    scenario
}

/// 呼気ホールドと吸気ホールドをして、その間の出来事を返す
fn measure_holds(sim: &mut Sim) -> Vec<Event> {
    let mut events = run_to_breath_start(sim);
    events.extend(run_to_breath_start(sim));
    command(sim, r#"{"type":"exp_hold","pressed":true}"#);
    events.extend(sim.step(6000).expect("数値の異常"));
    command(sim, r#"{"type":"exp_hold","pressed":false}"#);
    events.extend(sim.step(10).expect("数値の異常"));
    events.extend(run_to_breath_start(sim));
    command(sim, r#"{"type":"insp_hold","pressed":true}"#);
    events.extend(sim.step(2500).expect("数値の異常"));
    command(sim, r#"{"type":"insp_hold","pressed":false}"#);
    events.extend(sim.step(5000).expect("数値の異常"));
    events
}

/// 設定の吸気流量は、気道抵抗の問いの正解が使う値と同じ(ポーズを含めない四捨五入の割り算)
#[test]
fn settings_flow_matches_the_resistance_question() {
    let scenario = resistance_drill(json!({ "mode": "VCV", "vt_ml": 470, "rate_bpm": 15,
        "ti_ms": 1100, "pause_ms": 300, "flow_shape": "square", "peep_ccm": 500 }));
    let mut sim = Sim::new(&scenario.to_string(), 1).expect("読める");
    measure_holds(&mut sim);
    command(&mut sim, r#"{"type":"ask_question","index":0}"#);
    let view = sim.view();
    assert_eq!(view.settings_flow_lpm, Some(26));
    let cmh2o = |ccm: i32| (f64::from(ccm) / 100.0).round() as i64;
    let shown = Shown {
        peak_cmh2o: view.last_breath.map(|b| cmh2o(b.peak_ccm)),
        pplat_cmh2o: view.measured.pplat_ccm.map(cmh2o),
        flow_lpm: view.settings_flow_lpm,
        ..Shown::default()
    };
    let from_view = compute(Quantity::AirwayResistance, &Given::default(), &shown)
        .expect("出せる")
        .correct;
    finish(&mut sim);
    let correct = sim.metrics().questions[0].correct_value.expect("正しい値");
    assert_eq!(from_view, correct);

    // SIMV の量規定も出す。漸減・圧規定・PSV・APRV・NPPV は無い
    let flow_of = |settings: Value, fixture_name: &str| {
        let mut scenario = fixture(fixture_name);
        set(&mut scenario, "/machine/settings", settings);
        common::sim(&scenario).view().settings_flow_lpm
    };
    assert_eq!(
        flow_of(
            json!({ "mode": "SIMV_VC", "vt_ml": 500, "ti_ms": 1000 }),
            "normal"
        ),
        Some(30)
    );
    for settings in [
        json!({ "mode": "VCV", "flow_shape": "decelerating" }),
        json!({ "mode": "PCV" }),
        json!({ "mode": "PSV" }),
        json!({ "mode": "SIMV_PC" }),
        json!({ "mode": "APRV" }),
    ] {
        assert_eq!(flow_of(settings.clone(), "normal"), None, "{settings}");
    }
    assert_eq!(
        flow_of(
            json!({ "mode": "NPPV", "ipap_ccm": 1000, "epap_ccm": 400 }),
            "nppv"
        ),
        None
    );
}

/// ホールドの「圧が安定しない」の印と揺れの幅を、`view.measured` から読める(出来事の値と同じ)。
/// 努力の無い患者は安定し、努力のある患者は安定しない
#[test]
fn hold_stability_in_measured() {
    let passive = resistance_drill(json!({ "mode": "VCV", "vt_ml": 470, "rate_bpm": 15,
        "ti_ms": 1100, "flow_shape": "square", "peep_ccm": 500 }));
    let mut effort = fixture("effort-psv");
    set(&mut effort, "/machine/settings", json!({ "mode": "VCV" }));
    let mut seen_unstable = false;
    for (name, scenario) in [("努力なし", passive), ("努力あり", effort)] {
        let mut sim = sim(&scenario);
        let before = sim.view().measured;
        assert_eq!(
            (before.insp_hold_unstable, before.exp_hold_unstable),
            (None, None)
        );
        let events = measure_holds(&mut sim);
        let insp = events.iter().rev().find_map(|e| match e {
            Event::InspHoldResult { result, .. } => Some(*result),
            _ => None,
        });
        let exp = events.iter().rev().find_map(|e| match e {
            Event::ExpHoldResult { result, .. } => Some(*result),
            _ => None,
        });
        let (insp, exp) = (insp.expect("吸気ホールド"), exp.expect("呼気ホールド"));
        let measured = sim.view().measured;
        assert_eq!(measured.insp_hold_unstable, Some(insp.unstable), "{name}");
        assert_eq!(measured.insp_hold_swing_ccm, Some(insp.swing_ccm), "{name}");
        assert_eq!(measured.exp_hold_unstable, Some(exp.unstable), "{name}");
        assert_eq!(measured.exp_hold_swing_ccm, Some(exp.swing_ccm), "{name}");
        if name == "努力なし" {
            assert!(!insp.unstable && !exp.unstable);
        }
        seen_unstable |= insp.unstable || exp.unstable;
        println!(
            "{name}: 吸気ホールド 揺れ {}・印 {} / 呼気ホールド 揺れ {}・印 {}",
            insp.swing_ccm, insp.unstable, exp.swing_ccm, exp.unstable
        );
    }
    assert!(seen_unstable, "努力のある患者で、安定しない印が出ない");
}

/// テスト肺の症例(始業点検)
fn test_lung() -> Value {
    json!({
        "id": "vd-903", "version": 1, "sim": "ventilator", "kind": "drill",
        "debrief": { "diagnosis": "テスト用", "explanation": "テスト用", "exam_note": "テスト用" },
        "exam_topics": ["rt3-abg"],
        "patient": { "kind": "test_lung", "compliance_ulpc": 20000, "resistance_cres": 2000 },
        "circuit": { "cc_ulpc": 1500, "rexv_cres": 200 },
        "machine": { "settings": { "mode": "VCV", "vt_ml": 500 }, "alarm_limits": { "paw_high_ccm": 4000 } }
    })
}

/// 一覧にある箇所は `inspect` が通り、無い箇所はエラー
fn check_inspect_sites(name: &str, sim: &Sim) -> Vec<Site> {
    let sites = sim.view().inspect_sites;
    for site in Site::ALL {
        let mut probe = sim.clone();
        let json = json!({ "type": "inspect", "site": site }).to_string();
        let accepted = probe.apply_json(&json).is_ok();
        assert_eq!(
            accepted,
            sites.contains(&site),
            "{name}: {site:?} の点検が一覧と合わない(一覧 {sites:?})"
        );
    }
    sites
}

/// 全症例(`scenarios/ventilator/` とテストの症例・テスト肺・マスク)で、点検できる箇所の一覧が `inspect` と合う
#[test]
fn inspect_sites_match_inspect_on_every_scenario() {
    let dir = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../scenarios/ventilator");
    let mut files: Vec<_> = std::fs::read_dir(&dir)
        .expect("症例のフォルダ")
        .filter_map(|entry| entry.ok().map(|entry| entry.path()))
        .filter(|path| path.extension().is_some_and(|ext| ext == "yaml"))
        .collect();
    files.sort();
    assert!(!files.is_empty());
    for path in &files {
        let text = std::fs::read_to_string(path).expect("読める");
        let scenario: Value = serde_saphyr::from_str(&text).expect("YAML");
        let sim = Sim::new(&scenario.to_string(), 1).expect("症例が読める");
        let name = path.file_name().expect("名前").to_string_lossy();
        let sites = check_inspect_sites(&name, &sim);
        let masked = scenario.get("mask").is_some();
        assert_eq!(sites.contains(&Site::Mask), masked, "{name}");
        assert_eq!(sites.contains(&Site::CuffPilot), !masked, "{name}");
    }
    let tube = check_inspect_sites("normal", &sim(&fixture("normal")));
    assert_eq!(tube.len(), 9);
    assert!(!tube.contains(&Site::Mask));
    let mask = check_inspect_sites("nppv", &sim(&fixture("nppv")));
    assert_eq!(
        mask,
        [
            Site::InspLimb,
            Site::WaterTrap,
            Site::Humidifier,
            Site::YPiece,
            Site::Mask,
            Site::GasSupply
        ]
    );
    let lung = check_inspect_sites("テスト肺", &sim(&test_lung()));
    assert!(!lung.contains(&Site::CuffPilot) && !lung.contains(&Site::TubeDepth));
    println!(
        "点検できる箇所: 症例 {} 個・チューブ {tube:?}・テスト肺 {lung:?}",
        files.len()
    );
}

/// 時間のかかる操作(直す)を終えるまで進める
fn fix(sim: &mut Sim, site: &str) {
    command(sim, &json!({ "type": "fix", "site": site }).to_string());
    while sim.view().bedside.is_some() {
        sim.step(500).expect("数値の異常");
    }
}

/// 回路の水(段階)と外れた接続は、点検の前から見える。直すと消える
#[test]
fn visible_water_and_disconnection() {
    let scenario = with_events(
        fixture("normal"),
        json!([
            { "id": "w1", "trigger": { "type": "time", "at_ms": 5000 }, "ramp_ms": 20000,
              "change": { "type": "circuit_water", "amplitude_mlpm": 3500, "freq_dhz": 50, "site": "water_trap" } },
            { "id": "w2", "trigger": { "type": "initial" },
              "change": { "type": "circuit_water", "amplitude_mlpm": 3000, "freq_dhz": 60, "site": "insp_limb" } },
            { "id": "d1", "trigger": { "type": "time", "at_ms": 40000 },
              "change": { "type": "disconnection" } }
        ]),
    );
    let mut sim = sim(&scenario);
    let water = |site: Site, level: WaterLevel| WaterView { site, level };
    assert_eq!(
        sim.view().visible,
        VisibleView {
            water: vec![water(Site::InspLimb, WaterLevel::High)],
            disconnected: vec![],
        }
    );
    sim.step(10_000).expect("数値の異常");
    assert_eq!(
        sim.view().visible.water,
        [
            water(Site::InspLimb, WaterLevel::High),
            water(Site::WaterTrap, WaterLevel::Low)
        ]
    );
    sim.step(20_000).expect("数値の異常");
    assert_eq!(
        sim.view().visible.water,
        [
            water(Site::InspLimb, WaterLevel::High),
            water(Site::WaterTrap, WaterLevel::High)
        ]
    );
    let hash = sim.state_hash();
    let _ = sim.view();
    assert_eq!(
        sim.state_hash(),
        hash,
        "view を読んでもハッシュは変わらない"
    );
    fix(&mut sim, "water_trap");
    assert_eq!(
        sim.view().visible.water,
        [water(Site::InspLimb, WaterLevel::High)]
    );
    fix(&mut sim, "insp_limb");
    assert!(sim.view().visible.water.is_empty());
    while sim.tick() < 41_000 {
        sim.step(500).expect("数値の異常");
    }
    assert_eq!(sim.view().visible.disconnected, [Site::YPiece]);
    fix(&mut sim, "y_piece");
    assert_eq!(sim.view().visible, VisibleView::default());
}

/// 計らないと分からない異常(カフ圧・目詰まり・チューブの深さ・接続のゆるみ・マスクのずれ)は、見た目に出さない
#[test]
fn hidden_abnormalities_are_not_visible() {
    let mut scenario = fixture("normal-2c");
    set(
        &mut scenario,
        "/tube/humidifier",
        json!({ "type": "hme", "rhme_cres": 200 }),
    );
    let scenario = with_events(
        scenario,
        json!([
            { "id": "a", "trigger": { "type": "initial" }, "change": { "type": "cuff_leak", "k_clpm": 200 } },
            { "id": "b", "trigger": { "type": "initial" }, "change": { "type": "filter_clog", "rexv_cres": 1500 } },
            { "id": "c", "trigger": { "type": "initial" }, "change": { "type": "hme_clog", "rhme_cres": 1200 } },
            { "id": "d", "trigger": { "type": "initial" }, "change": { "type": "circuit_leak", "k_clpm": 100, "site": "exp_limb" } },
            { "id": "e", "trigger": { "type": "initial" }, "change": { "type": "mainstem_intubation" } }
        ]),
    );
    let mut sim = sim(&scenario);
    sim.step(5000).expect("数値の異常");
    assert_eq!(sim.view().visible, VisibleView::default());
    // 起きていることは、点検で分かる
    command(&mut sim, r#"{"type":"inspect","site":"exp_filter"}"#);
    while sim.view().bedside.is_some() {
        sim.step(500).expect("数値の異常");
    }
    let result = serde_json::to_value(sim.view().bedside_results).expect("JSON");
    assert_eq!(result[0]["status"], "clogged", "{result}");

    let mut mask = fixture("nppv");
    set(&mut mask, "/machine/settings/nppv_type", "ST");
    let mask = with_events(
        mask,
        json!([{ "id": "m", "trigger": { "type": "initial" }, "change": { "type": "mask_leak", "k_clpm": 1500 } }]),
    );
    let mut sim = common::sim(&mask);
    sim.step(5000).expect("数値の異常");
    assert_eq!(sim.view().visible, VisibleView::default());
    assert_eq!(sim.view().settings.nppv_type, NppvType::St);
}

/// `settings_spec` の JSON の形(画面の型が読む形)
#[test]
fn settings_spec_json() {
    let json = serde_json::to_value(settings_spec()).expect("JSON");
    let modes: Vec<&str> = json["modes"]
        .as_array()
        .expect("配列")
        .iter()
        .map(|m| m["mode"].as_str().expect("文字"))
        .collect();
    assert_eq!(
        modes,
        [
            "VCV", "PCV", "PRVC", "PSV", "SIMV_VC", "SIMV_PC", "APRV", "NPPV"
        ]
    );
    let nppv = &json["modes"][7]["fields"];
    assert_eq!(
        nppv[0],
        json!({ "kind": "choice", "field": "nppv_type", "options": ["S", "ST", "CPAP"] })
    );
    assert_eq!(
        json["alarm_limits"][0],
        json!({ "kind": "number", "field": "paw_high_ccm", "unit": "0.01 cmH2O", "min": 1000, "max": 8000, "step": 100 })
    );
    println!("{}", serde_json::to_string(&json).expect("JSON"));
}
