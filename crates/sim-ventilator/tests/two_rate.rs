//! 終えたときの先読みの、簡素な進め方(代表の区間 + 大きな刻み)と、1 ms だけの先読みのずれ(オーナー決定 2026-12-13)。
//!
//! 症例 24 本(`scenarios/ventilator/vt-*.yaml`)のリプレイの `untreated`・`model`・`common_error` を、終えた時点まで
//! 流し、その状態から 2 つの先読みを流して、採点の値(最後の区間の平均の PaCO2・pH・SpO2)を比べる。
//!
//! - 受け身(最後の区間に努力が無い)run: PaCO2 ±1 mmHg・SpO2 ±0.5 %(5 permil)
//! - 自発呼吸のある run: 1 ms の先読みを seed 3 つ(run の乱数のまま・seed + 1・seed + 2 で引き直す)で流した幅に
//!   ±1 mmHg(SpO2 は ±0.5 %)を足した中に、簡素な先読みが入る
//! - pH: PaCO2 の幅から Henderson–Hasselbalch(症例の緩衝)で出した幅に入る
//!
//! 自発呼吸のある run の採点の値は、1 ms の先読みでも、努力のゆらぎ・非同調・駆動の数十秒の揺れで seed ごとに
//! 1〜6 mmHg ばらつく。1 つの値が、別の 3 つの値の幅(±1 mmHg)の外に出ることは、偏りが無くても数 % の割合で起きる。
//! そこで、幅の外に出た run だけ、控えの判定として、両方の先読みを seed 10 個ずつで流し、平均の差が
//! 1 mmHg + 2 × 平均の差の標準誤差 以内か(SpO2 は 0.5 % + 同じ)を確かめる。控えで通った run は表に印を付けて出す。
//!
//! 1 run に 1 ms の先読み(15 分)を 1〜3 回(控えは 10 回)流すので重い。症例ごとに並列に流す。

use std::path::{Path, PathBuf};
use std::time::{Duration, Instant};

use serde::Deserialize;
use serde_json::Value;
use sim_ventilator::{Projection, Sim};

/// 比べる run
const RUNS: [&str; 3] = ["untreated", "model", "common_error"];
/// PaCO2 の許す幅(0.1 mmHg)と SpO2 の許す幅(0.1 %)
const PACO2_TOL_DMMHG: i32 = 10;
const SPO2_TOL_PERMIL: i32 = 5;

#[derive(Debug, Deserialize)]
struct ReplayFile {
    runs: Vec<Run>,
}

#[derive(Debug, Deserialize)]
struct Run {
    name: String,
    seed: u64,
    end_ms: u64,
    #[serde(default)]
    commands: Vec<TimedCommand>,
}

#[derive(Debug, Deserialize)]
struct TimedCommand {
    at_ms: u64,
    command: Value,
}

fn dir() -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR")).join("../../scenarios/ventilator")
}

fn yaml_to_json(path: &Path) -> Value {
    let text = std::fs::read_to_string(path).unwrap_or_else(|e| panic!("{}: {e}", path.display()));
    serde_saphyr::from_str(&text).unwrap_or_else(|e| panic!("{}: {e}", path.display()))
}

/// `tick` まで進める(終えた後は止まる)
fn advance(sim: &mut Sim, tick: u64) {
    while sim.tick() < tick {
        let before = sim.tick();
        let chunk = u32::try_from(tick - before).unwrap_or(u32::MAX);
        sim.step(chunk).expect("数値");
        sim.take_samples();
        if sim.tick() == before {
            break;
        }
    }
}

/// run を終えた時点まで流す(終えた操作があれば、その時点で止まっている)
fn play(json: &str, run: &Run) -> Sim {
    let mut sim = Sim::new(json, run.seed).expect("症例");
    for timed in &run.commands {
        advance(&mut sim, timed.at_ms);
        sim.apply_json(&timed.command.to_string())
            .unwrap_or_else(|e| panic!("{} ms の操作: {e}", timed.at_ms));
    }
    advance(&mut sim, run.end_ms);
    sim
}

struct Outcome {
    line: String,
    /// 控えの判定(seed 10 個の平均)で通した run の説明
    fallback: Option<String>,
    failures: Vec<String>,
    /// PaCO2 のずれ(0.1 mmHg。基準の幅の外に出た分。受け身は基準との差)
    paco2_gap_dmmhg: i32,
    fast_time: Duration,
}

fn show(p: &Projection) -> String {
    format!(
        "{:?}/{:?}/{}/D{:.2}",
        p.paco2_dmmhg, p.ph_milli, p.spo2_permil, p.window_drive
    )
}

/// 平均と、平均の分散(不偏分散 ÷ 数)
fn mean_and_variance(values: &[f64]) -> (f64, f64) {
    let n = values.len() as f64;
    let mean = values.iter().sum::<f64>() / n;
    let var = values.iter().map(|v| (v - mean) * (v - mean)).sum::<f64>() / (n - 1.0).max(1.0);
    (mean, var / n)
}

/// 控えの判定: 両方の先読みを seed 10 個ずつで流し、平均の差が許す幅 + 2 × 標準誤差 以内か。説明と、通ったかを返す
fn seed_means(sim: &Sim, run: &Run, fast: &Projection, refs: &[Projection]) -> (String, bool) {
    let mut fasts = vec![*fast];
    let mut fines = refs.to_vec();
    for offset in 1..=9 {
        fasts.push(
            sim.debug_project_settled_seeded(Some(run.seed + offset))
                .expect("簡素な先読み"),
        );
    }
    for offset in fines.len() as u64..=9 {
        fines.push(
            sim.debug_project_settled_reference(Some(run.seed + offset))
                .expect("1 ms の先読み"),
        );
    }
    let values = |list: &[Projection], f: fn(&Projection) -> Option<i32>| -> Option<Vec<f64>> {
        list.iter().map(|p| f(p).map(f64::from)).collect()
    };
    let mut passed = true;
    let mut notes = Vec::new();
    for (name, f, tolerance) in [
        (
            "PaCO2",
            (|p: &Projection| p.paco2_dmmhg) as fn(&Projection) -> Option<i32>,
            f64::from(PACO2_TOL_DMMHG),
        ),
        (
            "SpO2",
            |p: &Projection| Some(p.spo2_permil),
            f64::from(SPO2_TOL_PERMIL),
        ),
    ] {
        match (values(&fasts, f), values(&fines, f)) {
            (Some(a), Some(b)) => {
                let (mean_a, var_a) = mean_and_variance(&a);
                let (mean_b, var_b) = mean_and_variance(&b);
                let allowed = tolerance + 2.0 * (var_a + var_b).sqrt();
                let ok = (mean_a - mean_b).abs() <= allowed;
                passed &= ok;
                notes.push(format!(
                    "{name} 平均 簡素 {mean_a:.1}・1 ms {mean_b:.1}(差 {:.1}・許す {allowed:.1})",
                    mean_a - mean_b
                ));
            }
            _ => {
                passed = false;
                notes.push(format!("{name} の有無が seed で違う"));
            }
        }
    }
    (notes.join("・"), passed)
}

/// 値 `value` が [low, high] の外に出た分(中なら 0)
fn outside(value: i32, low: i32, high: i32) -> i32 {
    (low - value).max(value - high).max(0)
}

fn compare(id: &str, run: &Run, sim: &Sim) -> Outcome {
    let started = Instant::now();
    let fast = sim.debug_project_settled().expect("簡素な先読み");
    let fast_time = started.elapsed();
    let reference = sim
        .debug_project_settled_reference(None)
        .expect("1 ms の先読み");
    let passive = fast.window_efforts == 0 && reference.window_efforts == 0;
    let mut refs = vec![reference];
    if !passive {
        for offset in [1, 2] {
            refs.push(
                sim.debug_project_settled_reference(Some(run.seed + offset))
                    .expect("1 ms の先読み"),
            );
        }
    }
    let mut failures = Vec::new();
    let label = format!("{id} / {}", run.name);
    let paco2s: Vec<Option<i32>> = refs.iter().map(|p| p.paco2_dmmhg).collect();
    let mut gap = 0;
    match (
        fast.paco2_dmmhg,
        paco2s.iter().copied().collect::<Option<Vec<i32>>>(),
    ) {
        (Some(value), Some(list)) => {
            let low = list.iter().copied().min().unwrap_or(value) - PACO2_TOL_DMMHG;
            let high = list.iter().copied().max().unwrap_or(value) + PACO2_TOL_DMMHG;
            gap = if passive {
                (value - list[0]).abs()
            } else {
                outside(value, low + PACO2_TOL_DMMHG, high - PACO2_TOL_DMMHG)
            };
            if outside(value, low, high) > 0 {
                failures.push(format!("{label}: PaCO2 {value} が [{low}, {high}] の外"));
            }
            // pH は PaCO2 の幅から出す(PaCO2 が高いほど pH は低い)
            let ph_low = sim.debug_ph_for_paco2(f64::from(high) / 10.0).unwrap_or(0) - 1;
            let ph_high = sim.debug_ph_for_paco2(f64::from(low) / 10.0).unwrap_or(0) + 1;
            if let Some(ph) = fast.ph_milli
                && outside(ph, ph_low, ph_high) > 0
            {
                failures.push(format!("{label}: pH {ph} が [{ph_low}, {ph_high}] の外"));
            }
        }
        (None, list) if list.is_none() || paco2s.iter().all(Option::is_none) => {}
        (fast_value, _) => failures.push(format!(
            "{label}: PaCO2 の有無が違う(簡素 {fast_value:?}・1 ms {paco2s:?})"
        )),
    }
    let spo2s: Vec<i32> = refs.iter().map(|p| p.spo2_permil).collect();
    let spo2_low = spo2s.iter().copied().min().unwrap_or(0) - SPO2_TOL_PERMIL;
    let spo2_high = spo2s.iter().copied().max().unwrap_or(0) + SPO2_TOL_PERMIL;
    if outside(fast.spo2_permil, spo2_low, spo2_high) > 0 {
        failures.push(format!(
            "{label}: SpO2 {} が [{spo2_low}, {spo2_high}] の外",
            fast.spo2_permil
        ));
    }
    let mut fallback = None;
    if !passive && !failures.is_empty() {
        let (note, passed) = seed_means(sim, run, &fast, &refs);
        if passed {
            fallback = Some(format!(
                "{label}: 3 seed の幅の外({})。seed 10 個の {note}",
                failures.join("・")
            ));
            failures.clear();
        } else {
            failures.push(format!("{label}: 控えの判定も外れた: {note}"));
        }
    }
    let line = format!(
        "{label:<24} {:<4} 簡素 {:<22} 1 ms {:<60} 区間 {:>2}・1 ms {:>6} 刻み・{:>5.1} ms",
        if passive { "受身" } else { "自発" },
        show(&fast),
        refs.iter().map(show).collect::<Vec<_>>().join(" "),
        fast.windows,
        fast.fine_ticks,
        fast_time.as_secs_f64() * 1000.0,
    );
    Outcome {
        line,
        fallback,
        failures,
        paco2_gap_dmmhg: gap,
        fast_time,
    }
}

#[test]
fn two_rate_projection_matches_fine_projection() {
    let dir = dir();
    let mut ids: Vec<String> = std::fs::read_dir(dir.join("replays"))
        .expect("replays")
        .filter_map(|entry| entry.ok().map(|entry| entry.path()))
        .filter(|path| path.extension().is_some_and(|ext| ext == "yaml"))
        .filter_map(|path| path.file_stem().map(|s| s.to_string_lossy().into_owned()))
        .filter(|id| id.starts_with("vt-"))
        .collect();
    ids.sort();
    assert!(ids.len() >= 24, "症例 24 本: {}", ids.len());
    let outcomes: Vec<Vec<Outcome>> = std::thread::scope(|scope| {
        let handles: Vec<_> = ids
            .iter()
            .map(|id| {
                let dir = &dir;
                scope.spawn(move || {
                    let json = yaml_to_json(&dir.join(format!("{id}.yaml"))).to_string();
                    let value = yaml_to_json(&dir.join("replays").join(format!("{id}.yaml")));
                    let file: ReplayFile = serde_json::from_value(value).expect("リプレイ");
                    file.runs
                        .iter()
                        .filter(|run| RUNS.contains(&run.name.as_str()))
                        .map(|run| compare(id, run, &play(&json, run)))
                        .collect()
                })
            })
            .collect();
        handles
            .into_iter()
            .map(|handle| handle.join().expect("スレッド"))
            .collect()
    });
    let outcomes: Vec<Outcome> = outcomes.into_iter().flatten().collect();
    for outcome in &outcomes {
        println!("{}", outcome.line);
    }
    for note in outcomes.iter().filter_map(|o| o.fallback.as_ref()) {
        println!("控えの判定で通した: {note}");
    }
    let worst = outcomes
        .iter()
        .max_by_key(|outcome| outcome.paco2_gap_dmmhg)
        .map(|outcome| outcome.line.clone())
        .unwrap_or_default();
    let slowest = outcomes
        .iter()
        .map(|outcome| outcome.fast_time)
        .max()
        .unwrap_or_default();
    println!(
        "{} run・いちばん大きな PaCO2 のずれ: {}\n簡素な先読みのいちばん長い時間(並列で流した値): {slowest:?}",
        outcomes.len(),
        worst
    );
    // 症例ごとに untreated・model・common_error の 3 run
    assert_eq!(outcomes.len(), ids.len() * RUNS.len(), "run の数");
    let failures: Vec<&String> = outcomes.iter().flat_map(|o| &o.failures).collect();
    assert!(
        failures.is_empty(),
        "{} 件のずれ:\n{}",
        failures.len(),
        failures
            .iter()
            .map(|s| s.as_str())
            .collect::<Vec<_>>()
            .join("\n")
    );
}

/// 速さ: 72 run の簡素な先読みと 1 ms の先読みの時間(1 本ずつ流す)。
/// `cargo test --release --test two_rate -- --ignored --nocapture` で表示する
#[test]
#[ignore = "速さを測って表示する(release で)"]
fn projection_speed() {
    let dir = dir();
    let mut rows = Vec::new();
    for index in 1..=24 {
        let id = format!("vt-{index:03}");
        let json = yaml_to_json(&dir.join(format!("{id}.yaml"))).to_string();
        let value = yaml_to_json(&dir.join("replays").join(format!("{id}.yaml")));
        let file: ReplayFile = serde_json::from_value(value).expect("リプレイ");
        for run in file
            .runs
            .iter()
            .filter(|run| RUNS.contains(&run.name.as_str()))
        {
            let sim = play(&json, run);
            let mut fast_time = Duration::MAX;
            let mut fast = None;
            for _ in 0..3 {
                let started = Instant::now();
                fast = sim.debug_project_settled();
                fast_time = fast_time.min(started.elapsed());
            }
            let started = Instant::now();
            let reference = sim.debug_project_settled_reference(None);
            let fine_time = started.elapsed();
            let passive = fast.is_some_and(|p| p.window_efforts == 0);
            println!(
                "{id} / {:<13} {} 簡素 {:>6.1} ms(1 ms {:>6} 刻み)・1 ms だけ {:>6.1} ms",
                run.name,
                if passive { "受身" } else { "自発" },
                fast_time.as_secs_f64() * 1000.0,
                fast.map_or(0, |p| p.fine_ticks),
                fine_time.as_secs_f64() * 1000.0,
            );
            assert!(reference.is_some());
            rows.push((passive, fast_time, fine_time));
        }
    }
    for (label, passive) in [("受身", true), ("自発", false)] {
        let mut fast: Vec<Duration> = rows
            .iter()
            .filter(|r| r.0 == passive)
            .map(|r| r.1)
            .collect();
        let mut fine: Vec<Duration> = rows
            .iter()
            .filter(|r| r.0 == passive)
            .map(|r| r.2)
            .collect();
        fast.sort();
        fine.sort();
        if let (Some(fast_max), Some(fine_max)) = (fast.last(), fine.last()) {
            println!(
                "{label} {} run: 簡素 中央 {:?}・最大 {fast_max:?} / 1 ms だけ 中央 {:?}・最大 {fine_max:?}",
                fast.len(),
                fast[fast.len() / 2],
                fine[fine.len() / 2],
            );
        }
    }
}
