//! コアのエラー

use std::fmt;

#[derive(Clone, Debug, PartialEq, Eq)]
pub enum CathError {
    /// 症例の形・値が正しくない
    Case(String),
}

impl fmt::Display for CathError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            CathError::Case(message) => write!(f, "症例: {message}"),
        }
    }
}

impl std::error::Error for CathError {}
