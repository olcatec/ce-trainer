//! コアのエラー。

use std::fmt;

#[derive(Clone, Debug, PartialEq, Eq)]
pub enum SimError {
    /// シナリオの形・値が正しくない
    Scenario(String),
    /// 操作の形・値が正しくない、またはいまは受け付けられない
    Command(String),
    /// リプレイの形・値が正しくない
    Replay(String),
    /// 連続量が有限でなくなった(NaN・無限大)か、整数に収まらない。黙って続けずに止める
    Numeric(String),
}

impl fmt::Display for SimError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            SimError::Scenario(message) => write!(f, "シナリオ: {message}"),
            SimError::Command(message) => write!(f, "操作: {message}"),
            SimError::Replay(message) => write!(f, "リプレイ: {message}"),
            SimError::Numeric(message) => write!(f, "数値の異常: {message}"),
        }
    }
}

impl std::error::Error for SimError {}
