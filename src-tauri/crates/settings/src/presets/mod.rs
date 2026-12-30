//! エンジンのプリセットのファイル（`engine_presets.json`）の読み書きと、旧いバージョンの形式からの変換。
//!
//! 条件と結果の組み合わせは `docs/state-transitions/presets-file.md` に記載している。

mod contents;
pub mod load;
pub mod save;
pub mod types;

#[cfg(test)]
mod tests;
