//! 人工呼吸器マスター(人工呼吸器の学習シミュレータ)のコア。
//!
//! 教育用であり、医療機器ではない。モデルの仕様は `docs/models/ventilator.md`。
//!
//! - 時計は整数の刻み(1 ms)だけ。力学は 1 刻みを 4 回(0.25 ms)に分けて解く。回数は固定。
//! - 力学(肺・回路)は浮動小数で計算する。判定(相の切り替え・測定・打ち切り)は、毎刻み整数に丸めた測定値と整数の時刻だけで決める。
//! - 指数・対数・べき乗は `libm` を通す(native と WebAssembly で同じ結果にするため)。
//! - 同じ(シナリオ・seed・操作の記録)なら、必ず同じ結果になる。再現は、同じ `.wasm` でだけ約束する。
//! - 波形(`wave`)は表示用で、採点にも状態のハッシュにも使わない。
//!
//! いまあるのは手順 7a まで: 肺・胸壁・気道(呼気の流量の頭打ち・区画ごとの上書き)・気管チューブ・回路・リーク(回路とカフ)・
//! 回路外れの状態、患者の吸気努力と駆動、トリガー、VCV・PCV・PSV/CPAP・SIMV、無呼吸のバックアップ換気、
//! ホールドと P0.1、アラームの一覧(EtCO2・SpO2 を含む)、非同調の数え、肺保護の指標、途中の出来事(`incident`)、
//! 機器の外の操作(`bedside`)、始業点検(テスト肺)、胸部の状態(`chest_view`)、ガス交換と循環(`gas`)、
//! 検査の記録(`records`。血液ガス・レントゲン)、APRV・NPPV、解説と所見(`findings`)、基礎の課題の問い(`questions`)。

pub mod appearance;
pub mod asynchrony;
pub mod bedside;
pub mod chest_view;
pub mod circuit;
pub mod engine;
pub mod error;
pub mod findings;
pub mod gas;
pub mod incident;
pub mod jitter;
pub mod lung;
pub mod machine;
pub mod modifiers;
pub mod patient;
pub mod plant;
pub mod protection;
pub mod questions;
pub mod records;
pub mod replay;
pub mod scenario;
pub mod units;
pub mod visible;
pub mod wave;

// 乱数とハッシュは、ほかのシミュレータと共有する(crates/sim-common)
pub use sim_common::{hash, rng};

#[cfg(target_arch = "wasm32")]
mod wasm;

pub use engine::{
    Command, Debrief, ENGINE_VERSION, Event, Metrics, Projection, Sim, View, WARMUP_MAX_TICKS,
    WARMUP_TICKS, WarmupMark,
};
pub use error::SimError;
pub use replay::{ReplayCore, ReplayOutcome, run_replay};
