//! リプレイ(コアが持つ部分)。形式は docs/specs/replay.md。
//! `.wasm` とシナリオのハッシュは、コアを動かす側が足す。

use serde::{Deserialize, Serialize};

use crate::engine::{Command, Metrics, Sim};
use crate::error::SimError;

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct LoggedCommand {
    /// コアが操作を受け取った刻み
    pub tick: u64,
    pub cmd: Command,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Checkpoint {
    pub tick: u64,
    pub state_hash: String,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct ReplayCore {
    /// 乱数の種(64 ビットの整数を 10 進の文字列で)
    pub seed: String,
    pub commands: Vec<LoggedCommand>,
    pub end_tick: u64,
    pub checkpoints: Vec<Checkpoint>,
}

/// リプレイを計算し直した結果
#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
pub struct ReplayOutcome {
    pub metrics: Metrics,
    pub state_hash: String,
    /// 途中の状態のハッシュが、記録と一致したか
    pub checkpoints_match: bool,
}

pub fn parse_seed(seed: &str) -> Result<u64, SimError> {
    seed.parse()
        .map_err(|_| SimError::Replay(format!("seed が整数ではありません: {seed}")))
}

fn advance_to(sim: &mut Sim, tick: u64) -> Result<(), SimError> {
    while sim.tick() < tick {
        let chunk = u32::try_from(tick - sim.tick()).unwrap_or(u32::MAX);
        let before = sim.tick();
        sim.step(chunk)?;
        sim.take_samples();
        if sim.tick() == before {
            // 終えた後は刻みが進まない。記録の終わりの刻みが、終えた刻みより後になっている
            return Err(SimError::Replay(
                "終えた後の刻みが記録されています".to_string(),
            ));
        }
    }
    Ok(())
}

/// リプレイを最初から流し、指標を計算し直す
pub fn run_replay(scenario_json: &str, replay: &ReplayCore) -> Result<ReplayOutcome, SimError> {
    let mut sim = Sim::new(scenario_json, parse_seed(&replay.seed)?)?;
    let mut previous = 0;
    for logged in &replay.commands {
        if logged.tick < previous || logged.tick > replay.end_tick {
            return Err(SimError::Replay(
                "操作の刻みの順が正しくありません".to_string(),
            ));
        }
        previous = logged.tick;
        advance_to(&mut sim, logged.tick)?;
        sim.apply(logged.cmd.clone())?;
    }
    advance_to(&mut sim, replay.end_tick)?;
    let recomputed = sim.replay();
    Ok(ReplayOutcome {
        metrics: sim.metrics(),
        state_hash: sim.state_hash(),
        checkpoints_match: recomputed.checkpoints == replay.checkpoints,
    })
}
