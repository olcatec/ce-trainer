//! 心カテマスター(冠動脈造影の学習シミュレータ)のコア。
//!
//! 教育用であり、医療機器ではない。患者の画像は使わず、冠動脈の形・狭窄・造影剤の流れ・拍動を計算で作る。
//! モデルの仕様は `docs/models/cath.md`。
//!
//! - 時間で状態を進めるシミュレーションではない。コマ k の状態は、症例とコマの番号だけから直接計算する。
//! - 正解と採点に使う値(優位・病変の区域と狭窄度・角度・時刻)は整数で持ち、ハッシュはそれだけから作る。
//! - 形・濃さ・動き(浮動小数)は表示用で、採点にもハッシュにも使わない。三角関数などは `libm` を通す。

pub mod anatomy;
pub mod aorta;
pub mod carm;
pub mod case;
mod case_check;
pub mod catheter;
pub mod error;
pub mod geom;
pub mod motion;
pub mod reflux;
pub mod segment;
pub mod truth;
pub mod units;

#[cfg(target_arch = "wasm32")]
mod wasm;

pub use case::Case;
pub use error::CathError;
pub use segment::{Dominance, Segment, Vessel};

/// エンジンの版(リプレイと動画の一覧に記録する)
pub const ENGINE_VERSION: &str = env!("CARGO_PKG_VERSION");
