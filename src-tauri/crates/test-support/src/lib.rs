//! テストが共有する材料。**本番の依存に入れない。**
//!
//! 使う側は `[dev-dependencies]` で引く。ここを本番から引くと、
//! テスト用の題材がアプリに同梱される。

pub mod dir;
pub mod kifu;
pub mod names;
