//! 途中の出来事(docs/models/ventilator.md「途中の出来事」): 片肺挿管・緊張性気胸・痰・気管支攣縮・カフ漏れ・回路のリーク・
//! 回路の水・人工鼻の目詰まり。出来事で始まり、表示と診察・点検に出て、対応すると戻ることを確かめる。

mod common;

use common::*;
use serde_json::{Value, json};
use sim_ventilator::bedside::{AddedSound, BedsideResult, BreathSound, Motion, Status, Trachea};
use sim_ventilator::machine::maneuver::{ExpHoldResult, InspHoldResult};
use sim_ventilator::machine::measure::BreathMeasure;
use sim_ventilator::{Event, Sim};

/// 症例に出来事を書く
fn with_events(mut scenario: Value, events: Value) -> Value {
    set(&mut scenario, "/events", events);
    scenario
}

/// 次の吸気で吸気ホールドをして(吸気の終わりから 0.5 秒)、結果を返す
fn insp_hold(sim: &mut Sim) -> InspHoldResult {
    run_to_breath_start(sim);
    command(sim, r#"{"type":"insp_hold","pressed":true}"#);
    let ti_ms = sim.view().settings.ti_ms;
    let mut events = sim.step(ti_ms + 500).expect("数値の異常");
    command(sim, r#"{"type":"insp_hold","pressed":false}"#);
    events.extend(sim.step(20).expect("数値の異常"));
    events
        .into_iter()
        .find_map(|event| match event {
            Event::InspHoldResult { result, .. } => Some(result),
            _ => None,
        })
        .expect("吸気ホールドの結果")
}

/// 次の吸気が始まるはずの所で呼気ホールドをして(2 秒)、結果を返す
fn exp_hold(sim: &mut Sim) -> ExpHoldResult {
    run_to_breath_start(sim);
    command(sim, r#"{"type":"exp_hold","pressed":true}"#);
    let mut events = sim.step(9000).expect("数値の異常");
    command(sim, r#"{"type":"exp_hold","pressed":false}"#);
    events.extend(sim.step(20).expect("数値の異常"));
    events
        .into_iter()
        .find_map(|event| match event {
            Event::ExpHoldResult { result, .. } => Some(result),
            _ => None,
        })
        .expect("呼気ホールドの結果")
}

/// 時間のかかる操作をして、結果が出るまで進める
fn bedside(sim: &mut Sim, json: &str) -> BedsideResult {
    command(sim, json);
    for _ in 0..100 {
        for event in sim.step(1000).expect("数値の異常") {
            if let Event::BedsideResult { result, .. } = event {
                return result;
            }
        }
    }
    panic!("{json} の結果が出ない");
}

fn auscultate(sim: &mut Sim) -> (BreathSound, BreathSound, AddedSound) {
    match bedside(sim, r#"{"type":"examine","exam":"auscultation"}"#) {
        BedsideResult::Auscultation {
            right, left, added, ..
        } => (right, left, added),
        other => panic!("{other:?}"),
    }
}

fn chest_motion(sim: &mut Sim) -> (Motion, Motion, Trachea) {
    match bedside(sim, r#"{"type":"examine","exam":"chest_motion"}"#) {
        BedsideResult::ChestMotion {
            right,
            left,
            trachea,
            ..
        } => (right, left, trachea),
        other => panic!("{other:?}"),
    }
}

fn inspect(sim: &mut Sim, site: &str) -> (Status, Option<i32>, Option<i32>) {
    let json = format!(r#"{{"type":"inspect","site":"{site}"}}"#);
    match bedside(sim, &json) {
        BedsideResult::Inspect {
            status,
            value,
            reference,
            ..
        } => (status, value, reference),
        other => panic!("{other:?}"),
    }
}

fn fix(sim: &mut Sim, site: &str) -> bool {
    let json = format!(r#"{{"type":"fix","site":"{site}"}}"#);
    match bedside(sim, &json) {
        BedsideResult::Fix { changed, .. } => changed,
        other => panic!("{other:?}"),
    }
}

/// `breaths` 呼吸を流して、最後の呼吸の測定値
fn last_breath(sim: &mut Sim, breaths: usize) -> BreathMeasure {
    let mut last = None;
    for _ in 0..breaths {
        for (_, _, measure) in breath_ends(&run_to_breath_start(sim)) {
            last = Some(measure);
        }
    }
    last.expect("呼吸")
}

fn cmh2o(ccm: i32) -> f64 {
    f64::from(ccm) / 100.0
}

/// 片肺挿管: 左の区画が閉じ、1 回換気量が右だけに入る。プラトー圧が約 4.5 cmH2O 上がる(仕様書の導出)。
/// 聴診で左が聞こえず、チューブの深さが 5 cm 深い。引き戻すと戻り、正しく報告すると終わる
#[test]
fn mainstem_intubation() {
    let scenario = with_events(
        fixture("normal-2c"),
        json!([{ "id": "tube", "trigger": { "type": "time", "at_ms": 40000 },
                 "change": { "type": "mainstem_intubation" } }]),
    );
    let mut sim = sim(&scenario);
    let before = insp_hold(&mut sim);
    let (right0, left0, added0) = auscultate(&mut sim);
    assert!(sim.tick() < 40_000);
    sim.step(u32::try_from(50_000 - sim.tick()).unwrap_or(0))
        .expect("数値の異常");
    let after = insp_hold(&mut sim);
    let peak_after = last_breath(&mut sim, 2).peak_ccm;
    let sounds = auscultate(&mut sim);
    let motion = chest_motion(&mut sim);
    let depth = inspect(&mut sim, "tube_depth");
    let cuff = inspect(&mut sim, "cuff_pilot");
    assert!(sim.chest_view().is_err());
    let chest = sim.debug_chest();
    println!(
        "片肺挿管: プラトー圧 {:.2} → {:.2}(+{:.2})・ピーク圧 → {:.2}・聴診 前 {right0:?}/{left0:?}/{added0:?} → {sounds:?}・\
         胸の動き {motion:?}・チューブの深さ {depth:?}・カフ {cuff:?}・チューブの先 {:?}",
        cmh2o(before.pplat_ccm),
        cmh2o(after.pplat_ccm),
        cmh2o(after.pplat_ccm - before.pplat_ccm),
        cmh2o(peak_after),
        chest.tube
    );
    let rise = cmh2o(after.pplat_ccm - before.pplat_ccm);
    assert!((3.5..=5.5).contains(&rise), "{rise}");
    assert_eq!(
        (right0, left0, added0),
        (BreathSound::Normal, BreathSound::Normal, AddedSound::None)
    );
    assert_eq!(
        sounds,
        (BreathSound::Normal, BreathSound::Absent, AddedSound::None)
    );
    assert_eq!(motion, (Motion::Normal, Motion::Absent, Trachea::Midline));
    assert_eq!(depth, (Status::Value, Some(270), Some(220)));
    assert_eq!(cuff, (Status::Value, Some(2500), None));
    assert!(chest.tube.is_some_and(|tip| tip.right_mainstem));
    assert!(!chest.zones[1].ventilated);

    // 引き戻すと戻る
    assert!(fix(&mut sim, "tube_depth"));
    let back = insp_hold(&mut sim);
    println!("引き戻した後: プラトー圧 {:.2}", cmh2o(back.pplat_ccm));
    assert!((back.pplat_ccm - before.pplat_ccm).abs() <= 30);
    assert_eq!(auscultate(&mut sim).1, BreathSound::Normal);
    // 引き戻した後でも、報告すると終わる(見分けて報告するまで)
    command(
        &mut sim,
        r#"{"type":"report","finding":"mainstem_intubation"}"#,
    );
    assert!(sim.view().finished);
    let debrief = sim.debrief().expect("解説");
    let record = &debrief.incidents.incidents[0];
    println!("解説: {:?}・報告 {:?}", record, debrief.incidents.reports);
    assert_eq!(record.kind, "mainstem_intubation");
    assert_eq!(record.started_tick, Some(40_000));
    assert!(record.found_tick.is_some() && record.resolved_tick.is_some());
    assert!(debrief.incidents.reports[0].correct);
    assert!(debrief.chest.tube.is_some_and(|tip| !tip.right_mainstem));
}

/// 緊張性気胸の症例: 正常肺・2 区画・VCV。右の胸腔に、経肺圧に比例して空気が漏れる
fn pneumothorax(gpx: u32) -> Value {
    with_events(
        fixture("normal-2c"),
        json!([{ "id": "px", "trigger": { "type": "time", "at_ms": 10000 },
                 "change": { "type": "tension_pneumothorax", "side": "right", "gpx_ul_per_s_cmh2o": gpx } }]),
    )
}

/// 緊張性気胸: 進むにつれて、ピーク圧・プラトー圧・胸腔内圧が上がる。設定を変えても空気は減らず(一方向)、
/// 報告するまで終わらない。片肺挿管との見分けに使える値(聴診・胸の動き・気管の偏り・チューブの深さ)を出す。
/// 仕様書のオーナー決定(約 4 分でピーク圧 約 20 → 約 48)の速さとの比べを出力する
#[test]
fn tension_pneumothorax_progresses() {
    let mut sim = sim(&pneumothorax(3000));
    let mut rows = Vec::new();
    for minute in 0..=4u64 {
        let target = 10_000 + minute * 60_000;
        if sim.tick() < target {
            sim.step(u32::try_from(target - sim.tick()).unwrap_or(0))
                .expect("数値の異常");
        }
        let hold = insp_hold(&mut sim);
        let peak = last_breath(&mut sim, 1).peak_ccm;
        let chest = sim.debug_chest();
        let pes = sim
            .take_samples()
            .chunks(sim_ventilator::wave::CHANNELS)
            .map(|sample| sample[4])
            .fold(f32::NEG_INFINITY, f32::max);
        rows.push((
            minute,
            peak,
            hold.pplat_ccm,
            chest.pleural_rise_ccm[0],
            chest.zones[0].pneumothorax_ml,
            pes,
        ));
    }
    for (minute, peak, pplat, rise, ml, pes) in &rows {
        println!(
            "緊張性気胸 gpx 3000: {minute} 分 ピーク圧 {:.1}・プラトー圧 {:.1}・右の胸腔内圧の上がり {:.1}・胸腔の空気 {ml} mL・食道内圧の最高 {pes:.1}",
            cmh2o(*peak),
            cmh2o(*pplat),
            f64::from(i32::try_from(*rise).unwrap_or(0)) / 100.0
        );
    }
    for pair in rows.windows(2) {
        assert!(pair[1].1 >= pair[0].1 - 10, "ピーク圧 {pair:?}");
        assert!(pair[1].2 >= pair[0].2 - 10, "プラトー圧 {pair:?}");
        assert!(pair[1].3 > pair[0].3, "胸腔内圧 {pair:?}");
    }
    let (first, last) = (rows[0], rows[4]);
    assert!(last.1 > first.1 && last.2 > first.2);
    // 見分けに使える値
    let sounds = auscultate(&mut sim);
    let motion = chest_motion(&mut sim);
    let depth = inspect(&mut sim, "tube_depth");
    println!("緊張性気胸の 4 分後: 聴診 {sounds:?}・胸の動き {motion:?}・チューブの深さ {depth:?}");
    assert_eq!(depth, (Status::Value, Some(220), Some(220)));
    assert_eq!(motion.2, Trachea::DeviatedLeft);
    // 設定を変えても(1 回換気量を下げる)、胸腔の空気は減らない
    let air_before = sim.debug_chest().zones[0].pneumothorax_ml;
    set_settings(&mut sim, json!({ "vt_ml": 300 }));
    sim.step(30_000).expect("数値の異常");
    let air_after = sim.debug_chest().zones[0].pneumothorax_ml;
    println!("1 回換気量 300 にして 30 秒: 胸腔の空気 {air_before} → {air_after} mL");
    assert!(air_after >= air_before);
    // 側を間違えた報告では終わらない。正しく報告すると終わる
    command(
        &mut sim,
        r#"{"type":"report","finding":"tension_pneumothorax","side":"left"}"#,
    );
    assert!(!sim.view().finished);
    command(
        &mut sim,
        r#"{"type":"report","finding":"tension_pneumothorax","side":"right"}"#,
    );
    assert!(sim.view().finished);
    let debrief = sim.debrief().expect("解説");
    let correct: Vec<bool> = debrief
        .incidents
        .reports
        .iter()
        .map(|r| r.correct)
        .collect();
    assert_eq!(correct, vec![false, true]);
    assert!(debrief.chest.zones[0].pneumothorax_ml > 500);
}

/// 痰: チューブが狭まり、ピーク圧だけが上がる(プラトー圧は変わらない)。流量に細かい揺れが出る。
/// 気管吸引で戻り、吸引で回路を外している間のアラームは「吸引中」の印で別に数える
#[test]
fn secretions_and_suction() {
    let scenario = with_events(
        fixture("normal"),
        json!([{ "id": "sputum", "trigger": { "type": "time", "at_ms": 10000 },
                 "change": { "type": "secretions", "deff_dmm": 60 } }]),
    );
    let mut sim = sim(&scenario);
    let before = insp_hold(&mut sim);
    let clean = record_breath(&mut sim);
    sim.step(10_000).expect("数値の異常");
    let after = insp_hold(&mut sim);
    run_to_breath_start(&mut sim);
    let dirty = record_breath(&mut sim);
    let zigzag = |breath: &Breath| {
        let flows: Vec<i32> = breath.sensed.iter().map(|s| s.q_y_mlpm).collect();
        reversals(&flows, 100)
    };
    let sounds = auscultate(&mut sim);
    println!(
        "痰: ピーク圧 {:.2} → {:.2}・吸気の量 {} → {}・プラトー圧 {:.2} → {:.2}・流量の向きの変わり(0.1 L/min より大きい振れ){} → {}・聴診 {sounds:?}",
        clean.peak_cmh2o(),
        dirty.peak_cmh2o(),
        clean.measure.vti_ml,
        dirty.measure.vti_ml,
        cmh2o(before.pplat_ccm),
        cmh2o(after.pplat_ccm),
        zigzag(&clean),
        zigzag(&dirty)
    );
    assert!(dirty.peak_cmh2o() - clean.peak_cmh2o() > 2.0);
    assert!((after.pplat_ccm - before.pplat_ccm).abs() <= 30);
    assert!(zigzag(&dirty) > zigzag(&clean) + 10);
    assert_eq!(sounds.2, AddedSound::CoarseCrackles);

    // 吸引(40 秒。10〜25 秒に回路を外す)
    command(&mut sim, r#"{"type":"suction"}"#);
    assert!(
        sim.apply_json(r#"{"type":"examine","exam":"auscultation"}"#)
            .is_err(),
        "吸引の途中に診察はできない"
    );
    let mut events = Vec::new();
    let mut result = None;
    for _ in 0..45 {
        let step = sim.step(1000).expect("数値の異常");
        for event in &step {
            if let Event::BedsideResult { result: r, .. } = event {
                result = Some(*r);
            }
        }
        events.extend(step);
    }
    let suction_alarms: Vec<_> = events
        .iter()
        .filter_map(|event| match event {
            Event::AlarmStarted {
                alarm,
                during_suction,
                ..
            } => Some((*alarm, *during_suction)),
            _ => None,
        })
        .collect();
    let cleared = last_breath(&mut sim, 3);
    let metrics = sim.metrics();
    println!(
        "吸引: 結果 {result:?}・吸引中のアラーム {suction_alarms:?}・吸引の後のピーク圧 {:.2}・\
         指標 吸引 {} 回・外していた {} ms・吸引中のアラーム {} 回 {} ms・気道内圧の下限の回数 {}",
        cmh2o(cleared.peak_ccm),
        metrics.bedside.suctions,
        metrics.bedside.suction_open_ms,
        metrics.bedside.suction_alarm_count,
        metrics.bedside.suction_alarm_ms,
        metrics.alarms.paw_low_count
    );
    assert!(matches!(
        result,
        Some(BedsideResult::Suction {
            secretion: sim_ventilator::bedside::SuctionYield::Moderate,
            ..
        })
    ));
    assert!((cleared.peak_ccm - clean.measure.peak_ccm).abs() <= 30);
    assert_eq!(metrics.bedside.suctions, 1);
    assert_eq!(metrics.bedside.suction_open_ms, 15_000);
    assert!(!suction_alarms.is_empty() && suction_alarms.iter().all(|(_, during)| *during));
    assert_eq!(
        metrics.bedside.suction_alarm_count as usize,
        suction_alarms.len()
    );
    assert_eq!(metrics.alarms.paw_low_count, 0);
    assert_eq!(auscultate(&mut sim).2, AddedSound::None);
}

/// 気管支攣縮: 気道抵抗が 60 秒かけて上がり、流量の頭打ちが下がる。呼気が延び、流量の頭打ちのある症例で内因性 PEEP が上がる
#[test]
fn bronchospasm_raises_intrinsic_peep() {
    let mut scenario = linear(58.0, 10.0, 10.0);
    set(
        &mut scenario,
        "/airway/flow_limit",
        json!({ "q0_mlps": 80, "g_mlps_per_l": 300 }),
    );
    set(
        &mut scenario,
        "/machine/settings",
        json!({ "mode": "VCV", "vt_ml": 450, "rate_bpm": 16, "ti_ms": 1000, "peep_ccm": 500 }),
    );
    set(
        &mut scenario,
        "/machine/alarm_limits",
        json!({ "paw_high_ccm": 8000 }),
    );
    let scenario = with_events(
        scenario,
        json!([{ "id": "spasm", "trigger": { "type": "time", "at_ms": 20000 },
                 "change": { "type": "bronchospasm", "resistance_pct": 300, "q0_pct": 50, "g_pct": 50 } }]),
    );
    let mut sim = sim(&scenario);
    let before = last_breath(&mut sim, 2);
    let hold_before = exp_hold(&mut sim);
    // 始まりから 30 秒(半分まで)と、90 秒(進み切った後)
    sim.step(20_000).expect("数値の異常");
    let middle = last_breath(&mut sim, 1);
    sim.step(60_000).expect("数値の異常");
    let after = last_breath(&mut sim, 3);
    let hold_after = exp_hold(&mut sim);
    let sounds = auscultate(&mut sim);
    println!(
        "気管支攣縮: ピーク圧 {:.1} → {:.1}(途中) → {:.1}・呼気の時定数 {:?} → {:?} ms・内因性 PEEP {:.2} → {:.2}・聴診 {sounds:?}",
        cmh2o(before.peak_ccm),
        cmh2o(middle.peak_ccm),
        cmh2o(after.peak_ccm),
        before.exp_tau_ms,
        after.exp_tau_ms,
        cmh2o(hold_before.intrinsic_peep_ccm),
        cmh2o(hold_after.intrinsic_peep_ccm)
    );
    assert!(middle.peak_ccm > before.peak_ccm && after.peak_ccm > middle.peak_ccm);
    assert!(after.exp_tau_ms > before.exp_tau_ms);
    assert!(hold_after.intrinsic_peep_ccm > hold_before.intrinsic_peep_ccm + 100);
    assert_eq!(sounds.2, AddedSound::Wheeze);
}

/// カフ漏れ・回路のリーク: 出来事で始まり、リークの表示に出て、点検で見つかり、直すと 0 に戻る
#[test]
fn leaks_start_show_and_are_fixed() {
    let scenario = with_events(
        fixture("normal"),
        json!([
            { "id": "cuff", "trigger": { "type": "time", "at_ms": 5000 },
              "change": { "type": "cuff_leak", "k_clpm": 300 } },
            { "id": "limb", "trigger": { "type": "after_resolved", "event": "cuff", "delay_ms": 30000 },
              "change": { "type": "circuit_leak", "k_clpm": 300, "site": "exp_limb" } }
        ]),
    );
    let mut sim = sim(&scenario);
    let start = last_breath(&mut sim, 1);
    sim.step(5000).expect("数値の異常");
    let cuff = last_breath(&mut sim, 2);
    let pilot = inspect(&mut sim, "cuff_pilot");
    assert!(fix(&mut sim, "cuff_pilot"));
    let cuff_fixed = last_breath(&mut sim, 2);
    sim.step(30_000).expect("数値の異常");
    let limb = last_breath(&mut sim, 2);
    let insp_limb = inspect(&mut sim, "insp_limb");
    let exp_limb = inspect(&mut sim, "exp_limb");
    assert!(!fix(&mut sim, "insp_limb"));
    assert!(fix(&mut sim, "exp_limb"));
    let limb_fixed = last_breath(&mut sim, 2);
    println!(
        "リーク: 始め {}/{:?} %・カフ漏れ {} mL/{:?} %(カフ圧 {pilot:?})・直した後 {:?} %・回路のリーク {} mL/{:?} %\
         (吸気の枝 {insp_limb:?}・呼気の枝 {exp_limb:?})・直した後 {:?} %",
        start.leak_ml,
        start.leak_pct,
        cuff.leak_ml,
        cuff.leak_pct,
        cuff_fixed.leak_pct,
        limb.leak_ml,
        limb.leak_pct,
        limb_fixed.leak_pct
    );
    assert_eq!(start.leak_pct, Some(0));
    assert!(cuff.leak_pct.is_some_and(|pct| pct >= 5));
    assert_eq!(pilot, (Status::Value, Some(800), None));
    assert_eq!(cuff_fixed.leak_pct, Some(0));
    assert!(limb.leak_pct.is_some_and(|pct| pct >= 5));
    assert_eq!(insp_limb.0, Status::Normal);
    assert_eq!(exp_limb.0, Status::Loose);
    assert_eq!(limb_fixed.leak_pct, Some(0));
    command(&mut sim, r#"{"type":"finish"}"#);
    let debrief = sim.debrief().expect("解説");
    for record in &debrief.incidents.incidents {
        println!("  {record:?}");
        assert!(record.found_tick.is_some() && record.resolved_tick.is_some());
    }
}

/// 回路の水: 流量トリガー 2 L/min でオートトリガーが数えられ、水を捨てると 0 になる。圧トリガーの既定(2 cmH2O)では誤作動しない
#[test]
fn circuit_water_auto_triggers() {
    let water = json!([{ "id": "water", "trigger": { "type": "initial" },
                         "change": { "type": "circuit_water", "amplitude_mlpm": 4000, "freq_dhz": 60, "site": "water_trap" } }]);
    let count = |trigger: &str| {
        let mut scenario = with_events(fixture("normal"), water.clone());
        set(&mut scenario, "/machine/settings/trigger_type", trigger);
        let mut sim = sim(&scenario);
        sim.step(60_000).expect("数値の異常");
        let auto = sim.metrics().sync.auto_triggers;
        let breaths = sim.metrics().breaths;
        (sim, auto, breaths)
    };
    let (mut flow, flow_auto, flow_breaths) = count("flow");
    let (_, pressure_auto, pressure_breaths) = count("pressure");
    let trap = inspect(&mut flow, "water_trap");
    assert!(fix(&mut flow, "water_trap"));
    let before_fix = flow.metrics().sync.auto_triggers;
    flow.step(60_000).expect("数値の異常");
    let after_fix = flow.metrics().sync.auto_triggers - before_fix;
    println!(
        "回路の水(4 L/min・6 Hz): 流量トリガー 60 秒でオートトリガー {flow_auto}(呼吸 {flow_breaths})・圧トリガー {pressure_auto}(呼吸 {pressure_breaths})・\
         ウォータートラップ {trap:?}・水を捨てた後の 60 秒 {after_fix}"
    );
    assert!(flow_auto >= 5, "{flow_auto}");
    assert_eq!(pressure_auto, 0);
    assert_eq!(trap.0, Status::WaterFull);
    assert_eq!(after_fix, 0);
}

/// 人工鼻の目詰まり: 抵抗が上がり(VCV でピーク圧が上がる)、換えると戻る
#[test]
fn hme_clog_and_replacement() {
    let mut scenario = fixture("ards-pcv");
    set(
        &mut scenario,
        "/machine/settings",
        json!({ "mode": "VCV", "vt_ml": 380, "rate_bpm": 20, "ti_ms": 900, "peep_ccm": 1000 }),
    );
    let scenario = with_events(
        scenario,
        json!([{ "id": "hme", "trigger": { "type": "time", "at_ms": 10000 },
                 "change": { "type": "hme_clog", "rhme_cres": 1500 } }]),
    );
    let mut sim = sim(&scenario);
    let before = last_breath(&mut sim, 2);
    sim.step(10_000).expect("数値の異常");
    let clogged = last_breath(&mut sim, 2);
    let state = inspect(&mut sim, "humidifier");
    assert!(fix(&mut sim, "humidifier"));
    let replaced = last_breath(&mut sim, 4);
    println!(
        "人工鼻の目詰まり(Rhme 2 → 15): ピーク圧 {:.2} → {:.2} → 換えた後 {:.2}・点検 {state:?}",
        cmh2o(before.peak_ccm),
        cmh2o(clogged.peak_ccm),
        cmh2o(replaced.peak_ccm)
    );
    assert!(clogged.peak_ccm - before.peak_ccm > 300);
    assert_eq!(state.0, Status::Clogged);
    assert!((replaced.peak_ccm - before.peak_ccm).abs() <= 30);
}
