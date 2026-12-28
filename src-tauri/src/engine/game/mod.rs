//! 対局。対局の状態、時計、USI の手順を隠蔽して、手番、決定した指し手、終局の結果だけを公開する。

mod clock;
pub mod events;
#[cfg(test)]
mod fixtures;
pub(crate) mod input;
pub mod manager;
mod search;
pub mod session;
pub mod stall;
pub mod start;
pub mod types;
