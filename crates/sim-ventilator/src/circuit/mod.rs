//! 気管チューブ・回路・リークと、気管の圧の解。
//!
//! ```text
//! Cc · dPy/dt = q_in − q_ex − q_leak − q + q_w          (Cc は回路のコンプライアンス)
//! q = q_1 + q_2 + q_cuff                                 (気管に量はためない)
//! ```

pub mod leak;
pub mod solve;
pub mod tube;
