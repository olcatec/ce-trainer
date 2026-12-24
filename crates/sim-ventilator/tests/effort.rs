//! 患者の吸気努力と駆動の検証(docs/models/ventilator.md「患者の吸気努力」)。実測値は `--nocapture` で表示する。

mod common;

use common::*;
use serde_json::json;
use sim_ventilator::wave::CHANNELS;
use sim_ventilator::{Sim, run_replay};

/// 努力の波形が式どおり: 収縮は `Pk·(1 − e^(−t/τc))/(1 − e^(−Ti/τc))`、弛緩は `Pk·e^(−(t − Ti)/τr)`。
/// P0.1(最初の 100 ms の `Pmus`)は、Pk 10・τc 0.2 秒・Ti 1.0 秒で 3.96 cmH2O
#[test]
fn effort_waveform_in_the_sim() {
    let mut sim = sim(&effort_steady());
    sim.take_samples();
    let effort_tick = run_to_effort_start(&mut sim);
    assert_eq!(
        sim.debug_effort(),
        Some((effort_tick as i64, effort_tick as i64 + 1000))
    );
    // 努力の最初の刻み(t = 0。Pmus = 0)は、もう進めてある。記録の i 番目は t = i + 1 ms
    assert_eq!(sim.debug_pmus_cmh2o(), 0.0);
    let ticks = record(&mut sim, 1400);
    let norm = 1.0 - (-5.0_f64).exp();
    let mut worst: f64 = 0.0;
    for (index, tick) in ticks.iter().enumerate() {
        let ms = index + 1;
        let expected = if ms < 1000 {
            10.0 * (1.0 - (-(ms as f64) / 200.0).exp()) / norm
        } else {
            10.0 * (-((ms - 1000) as f64) / 80.0).exp()
        };
        worst = worst.max((tick.pmus_cmh2o - expected).abs());
    }
    let p01 = ticks[99].pmus_cmh2o;
    println!(
        "努力の波形: 式との差の最大 {worst:.2e} cmH2O・P0.1 {p01:.3} cmH2O(式 3.961)・Ti の終わり {:.3}・+80 ms {:.3}",
        ticks[999].pmus_cmh2o, ticks[1079].pmus_cmh2o
    );
    assert!(worst < 1e-9);
    assert!((p01 - 3.961).abs() < 1e-3);
    assert!((ticks[999].pmus_cmh2o - 10.0).abs() < 1e-9);
    assert!((ticks[1079].pmus_cmh2o - 10.0 * (-1.0_f64).exp()).abs() < 1e-9);
    // 駆動 1・強さ 10 cmH2O
    let state = sim.debug_state();
    assert_eq!((state.drive, state.pk_cmh2o), (1.0, 10.0));
    // 表示用の波形の Pmus(6 番目)にも出る。食道内圧は、努力で下がる
    let samples = sim.take_samples();
    let channel =
        |index: usize| -> Vec<f32> { samples.chunks(CHANNELS).map(|s| s[index]).collect() };
    let pmus = channel(5);
    let pes = channel(4);
    let highest = pmus.iter().cloned().fold(f32::MIN, f32::max);
    let lowest_pes = pes.iter().cloned().fold(f32::MAX, f32::min);
    println!("波形: Pmus の最高 {highest:.2}・食道内圧の最低 {lowest_pes:.2} cmH2O");
    assert!((highest - 10.0).abs() < 0.1);
    assert!(pmus.iter().all(|&v| v >= 0.0));
    assert!(lowest_pes < -2.0);
}

/// 努力の始まりの刻みと強さ(0.01 cmH2O)の列
fn efforts(sim: &mut Sim, count: usize) -> Vec<(u64, i64)> {
    (0..count)
        .map(|_| {
            let tick = run_to_effort_start(sim);
            (tick, (sim.debug_state().pk_cmh2o * 100.0).round() as i64)
        })
        .collect()
}

/// 呼吸ごとのゆらぎ(± 5 %): 周期は 3750 ms の ± 5 %、強さは 10 cmH2O の ± 5 %。seed で決まる
#[test]
fn jitter_is_seeded() {
    let fixture = fixture("effort-psv");
    let scenario = fixture.to_string();
    let run = |seed: u64| {
        let mut sim = Sim::new(&scenario, seed).expect("症例が読めない");
        pin_drive(&mut sim, &fixture);
        efforts(&mut sim, 40)
    };
    let (a, again, other) = (run(1), run(1), run(2));
    assert_eq!(a, again);
    assert_ne!(a, other);
    let periods: Vec<u64> = a.windows(2).map(|pair| pair[1].0 - pair[0].0).collect();
    let strengths: Vec<i64> = a.iter().map(|effort| effort.1).collect();
    println!(
        "ゆらぎ: 周期 {}〜{} ms・強さ {}〜{}(0.01 cmH2O)",
        periods.iter().min().unwrap_or(&0),
        periods.iter().max().unwrap_or(&0),
        strengths.iter().min().unwrap_or(&0),
        strengths.iter().max().unwrap_or(&0)
    );
    assert!(periods.iter().all(|period| (3562..=3938).contains(period)));
    assert!(strengths.iter().all(|pk| (950..=1050).contains(pk)));
    // 幅のほぼ全体を使っている
    assert!(periods.iter().max().unwrap_or(&0) - periods.iter().min().unwrap_or(&0) > 250);
    assert!(strengths.iter().max().unwrap_or(&0) - strengths.iter().min().unwrap_or(&0) > 60);
    // ゆらぎを 0 にすると、ちょうど式の値で、seed に依らない
    let steady_scenario = effort_steady();
    let steady = steady_scenario.to_string();
    let run = |seed: u64| {
        let mut sim = Sim::new(&steady, seed).expect("症例が読めない");
        pin_drive(&mut sim, &steady_scenario);
        efforts(&mut sim, 5)
    };
    let fixed = run(1);
    assert_eq!(fixed, run(99));
    assert!(fixed.windows(2).all(|pair| pair[1].0 - pair[0].0 == 3750));
    assert!(fixed.iter().all(|effort| effort.1 == 1000));
}

/// 駆動: `D = σ × clamp(1 + kc·(PaCO2d − Pset) + kh·max(0, 90 − SpO2)/10 + D0, 0, 3)`、回数 = f0 × (0.5 + 0.5·D)、
/// 強さ = min(Pmus1 × D, Pcap)。ガス交換を足す手順までは、PaCO2d と SpO2 をテスト用の口から差し替えて確かめる
#[test]
fn drive_changes_rate_and_strength() {
    let mut scenario = effort_steady();
    set(&mut scenario, "/effort/ti_ms", 800);
    set(&mut scenario, "/effort/pcap_ccm", 2200);
    let mut sim = sim(&scenario);
    let measure = |sim: &mut Sim| {
        // 差し替えた値が効くのは、次の努力の始まりから(周期は、その努力の始まりに決める)
        let list = efforts(sim, 4);
        (list[3].0 - list[2].0, list[3].1, sim.debug_state().drive)
    };
    let rows = [
        // (PaCO2d 0.1 mmHg, SpO2 0.1 %, 駆動, 周期 ms, 強さ 0.01 cmH2O)
        (400, 970, 1.0, 3750, 1000),
        // 設定点 + 4 mmHg: 駆動 2・回数 24 /分・強さ 20
        (440, 970, 2.0, 2500, 2000),
        // 設定点 + 8 mmHg 以上: 駆動は上限 3・回数 32 /分。強さは筋力の上限 22 で頭打ち
        (480, 970, 3.0, 1875, 2200),
        (600, 970, 3.0, 1875, 2200),
        // 低酸素: SpO2 80 % で + 0.3
        (400, 800, 1.3, 3261, 1300),
        // 設定点 − 2 mmHg: 駆動 0.5・回数 12 /分・強さ 5
        (380, 970, 0.5, 5000, 500),
    ];
    for (paco2d_dmmhg, spo2_permil, drive, period_ms, pk_ccm) in rows {
        sim.debug_set_drive_inputs(paco2d_dmmhg, spo2_permil);
        let (got_period, got_pk, got_drive) = measure(&mut sim);
        println!(
            "駆動 PaCO2d {} mmHg・SpO2 {} %: D {got_drive:.3}(式 {drive})・周期 {got_period} ms(式 {period_ms})・強さ {got_pk}(式 {pk_ccm})",
            paco2d_dmmhg / 10,
            spo2_permil / 10
        );
        assert!((got_drive - drive).abs() < 1e-9);
        assert_eq!((got_period, got_pk), (period_ms, pk_ccm));
    }
    // 設定点 − 4 mmHg(無呼吸の閾値): 駆動 0 で、努力が出ない。戻すと、その刻みに始まる
    sim.debug_set_drive_inputs(360, 970);
    let last = sim.debug_effort().expect("努力が無い").0;
    sim.step(30_000).expect("数値の異常");
    assert_eq!(sim.debug_effort().map(|effort| effort.0), Some(last));
    assert_eq!(sim.debug_state().drive, 0.0);
    assert!(sim.debug_pmus_cmh2o().abs() < 1e-9);
    let resumed_at = sim.tick();
    sim.debug_set_drive_inputs(400, 970);
    assert_eq!(run_to_effort_start(&mut sim), resumed_at);
}

/// 鎮静 `σ` と上乗せ `D0` は、症例から。開始の PaCO2 が設定点より高い症例は、駆動が高い所から始まる
#[test]
fn drive_parameters_from_the_scenario() {
    let drive_of = |drive: serde_json::Value| {
        let mut scenario = effort_steady();
        set(&mut scenario, "/drive", drive);
        let sim = sim(&scenario);
        sim.debug_state().drive
    };
    assert_eq!(drive_of(json!({})), 1.0);
    assert!((drive_of(json!({ "sigma_pct": 40 })) - 0.4).abs() < 1e-12);
    assert!((drive_of(json!({ "d0_pct": 50 })) - 1.5).abs() < 1e-12);
    assert!((drive_of(json!({ "paco2_dmmhg": 420 })) - 1.5).abs() < 1e-12);
    // 慢性の高 CO2: 設定点を上げれば、同じ PaCO2 でも駆動は 1
    assert_eq!(
        drive_of(json!({ "pset_dmmhg": 550, "paco2_dmmhg": 550 })),
        1.0
    );
    assert!((drive_of(json!({ "spo2_permil": 850 })) - 1.15).abs() < 1e-12);
    assert_eq!(drive_of(json!({ "sigma_pct": 0, "paco2_dmmhg": 800 })), 0.0);
}

/// 設定を変えながら流す(PSV → SIMV → PCV → PSV)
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
    advance(sim, 8_111);
    set_settings(
        sim,
        json!({ "ps_ccm": 1500, "psv_cycle_pct": 10, "flow_trigger_mlpm": 3000 }),
    );
    advance(sim, 14_002);
    set_settings(
        sim,
        json!({ "mode": "SIMV_VC", "rate_bpm": 8, "vt_ml": 420 }),
    );
    advance(sim, 21_777);
    set_settings(
        sim,
        json!({ "mode": "PCV", "trigger_type": "pressure", "pressure_trigger_ccm": 150, "ti_ms": 600 }),
    );
    advance(sim, 13_333);
    set_settings(
        sim,
        json!({ "mode": "PSV", "ps_ccm": 0, "apnea_ms": 10_000 }),
    );
    advance(sim, 12_777);
    hashes
}

/// 努力(ゆらぎつき)のある症例でも、刻みごとに呼ぶ単位を変えて結果が同じ。seed が違えば違う。
/// `replay()` を `run_replay` に通すと、途中のハッシュ・最後のハッシュ・指標が一致する
#[test]
fn deterministic_with_effort() {
    // ガス交換を駆動へつないだまま流す(リプレイは駆動を固定しない)。症例の CO2 の産生(400 mL/min)は、
    // PSV 8 の肺胞換気量(約 8.7 L/min)で PaCO2 が設定点(40 mmHg)の近くになる値
    let scenario = fixture("effort-psv").to_string();
    let mut a = Sim::new(&scenario, 7).expect("症例が読めない");
    let mut b = Sim::new(&scenario, 7).expect("症例が読めない");
    let mut c = Sim::new(&scenario, 7).expect("症例が読めない");
    let mut other = Sim::new(&scenario, 8).expect("症例が読めない");
    // 準備の時間の間もゆらぎを引くので、開始の状態から seed で違う
    assert_eq!(a.state_hash(), b.state_hash());
    assert_ne!(a.state_hash(), other.state_hash());
    let hashes = play(&mut a, 1);
    assert_eq!(hashes, play(&mut b, 7));
    assert_eq!(hashes, play(&mut c, 5000));
    assert_ne!(hashes, play(&mut other, 5000));
    assert_eq!(a.metrics(), c.metrics());
    assert_eq!(a.tick(), 70_000);
    let metrics = a.metrics();
    println!("努力のある症例の 70 秒: {:?}", metrics.sync);
    assert!(metrics.spontaneous_breaths > 5 && metrics.breaths > metrics.spontaneous_breaths);

    finish(&mut a);
    let replay = a.replay();
    assert_eq!((replay.commands.len(), replay.checkpoints.len()), (5, 7));
    let outcome = run_replay(&scenario, &replay).expect("リプレイを流せない");
    assert!(outcome.checkpoints_match);
    assert_eq!(outcome.state_hash, a.state_hash());
    assert_eq!(outcome.metrics, a.metrics());
    // seed を変えたリプレイは、途中のハッシュが合わない
    let mut wrong_seed = replay.clone();
    wrong_seed.seed = "8".to_string();
    let outcome = run_replay(&scenario, &wrong_seed).expect("リプレイを流せない");
    assert!(!outcome.checkpoints_match);
}
