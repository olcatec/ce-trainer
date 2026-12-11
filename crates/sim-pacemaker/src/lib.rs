//! ペースメーカープログラマの学習シミュレータのコア。
//!
//! 教育用であり、医療機器ではない。モデルの仕様は `docs/models/pacemaker.md`。
//!
//! - 時計は整数の刻み(1 ms)だけ。判定はすべて整数で計算する。
//! - 同じ(シナリオ・seed・操作の記録)なら、必ず同じ結果になる。
//! - 波形(`wave`)は表示用で、採点にも状態のハッシュにも使わない。

pub mod adaptive;
pub mod atria;
pub mod device;
pub mod engine;
pub mod error;
pub mod findings;
pub mod heart;
pub mod replay;
pub mod scenario;
pub mod vpmin;
pub mod wave;

// 乱数とハッシュは、ほかのシミュレータと共有する(crates/sim-common)。使う側の書き方は変えない
pub use sim_common::{hash, rng};

#[cfg(target_arch = "wasm32")]
mod wasm;

pub use engine::{Chamber, Command, ENGINE_VERSION, Event, Metrics, Sim, View};
pub use error::SimError;
pub use replay::{ReplayCore, ReplayOutcome, run_replay};
