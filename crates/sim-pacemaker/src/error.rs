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
}

impl fmt::Display for SimError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            SimError::Scenario(message) => write!(f, "シナリオ: {message}"),
            SimError::Command(message) => write!(f, "操作: {message}"),
            SimError::Replay(message) => write!(f, "リプレイ: {message}"),
        }
    }
}

impl std::error::Error for SimError {}
