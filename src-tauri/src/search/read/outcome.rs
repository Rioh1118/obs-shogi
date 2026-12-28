//! 1つの棋譜を読み取った結果の型。

use thiserror::Error;

use oxshogi::Record;

use crate::search::message::ScreenMessage;

/// 棋譜を読み取れなかった理由。
#[derive(Debug, Error)]
pub enum KifuReadError {
    /// 画面に表示する文。変換済みなので、`for_screen` にもう一度渡さない。ファイル名は含まない
    #[error("{0}")]
    ParseFailed(ScreenMessage),
}

/// 棋譜を読み取れた場合の結果。どちらの場合も、呼び出し側はファイルを `FileTable` に登録する。
pub enum ReadOutcome {
    /// 索引に追加する局面がある
    Indexable {
        record: Box<Record>,
        warns: Vec<ScreenMessage>,
    },
    /// 索引に追加する局面がない
    NothingToIndex {
        warns: Vec<ScreenMessage>,
        /// ファイルに、空白、BOM、NUL ではない内容があるかどうか。`false` の場合は、保存の途中で中断したファイルの可能性がある
        looks_intentional: bool,
    },
}
