//! 棋譜のファイルを読み取って、oxshogi の `Record` に変換する処理。棋譜の形式と文字コードの違いを隠蔽する。

mod content;
mod encoding;
mod failure;
mod formats;
#[cfg(test)]
mod tests;

use std::fs;

use oxshogi::Record;

use crate::search::message::ScreenMessage;
use crate::search::read::content::says_nothing;
use crate::search::read::encoding::is_blank;
use crate::search::read::failure::{cannot_open, not_indexed};
use crate::search::scan::KifuFile;

/// 棋譜として読み取る大きさの上限。
const SIZE_LIMIT: u64 = 8 * 1024 * 1024;

/// 棋譜を読み取れた場合の結果。
#[derive(Debug)]
pub enum KifuContent {
    /// 索引に追加する局面がある
    Record(Box<Record>),
    /// 索引に追加する局面がない
    Nothing {
        /// ファイルに、空白、BOM、NUL ではない内容があるかどうか。`false` の場合は、保存の途中で中断したファイルの可能性がある
        looks_intentional: bool,
    },
}

/// 1つの棋譜のファイルを読み取る。
///
/// 読み取れた棋譜でも、oxshogi が読み飛ばした行がある場合がある。読み飛ばした行は警告にならない。
///
/// # エラー
///
/// ファイルを開けない場合、大きさが上限を超える場合、棋譜として読み取れない場合に、
/// 画面に表示する文を返す。変換済みなので、`for_screen` にもう一度渡さない。ファイル名は含まない。
pub fn read_kifu(file: &KifuFile) -> Result<KifuContent, ScreenMessage> {
    let opened = fs::File::open(&file.path).map_err(cannot_open)?;
    if let Ok(metadata) = opened.metadata() {
        refuse_too_large(metadata.len())?;
    }
    let bytes = fs::read(&file.path).map_err(cannot_open)?;
    let record = formats::parse(file.format, &bytes)?;

    Ok(if says_nothing(&record) {
        KifuContent::Nothing {
            looks_intentional: !is_blank(&bytes),
        }
    } else {
        KifuContent::Record(Box::new(record))
    })
}

fn refuse_too_large(size: u64) -> Result<(), ScreenMessage> {
    if size <= SIZE_LIMIT {
        return Ok(());
    }
    const MIB: u64 = 1024 * 1024;
    Err(not_indexed(format_args!(
        "棋譜として読むには大きすぎます（{} MiB。上限は {} MiB）。\
         棋譜ではないファイルに棋譜の拡張子が付いていないか確認してください",
        size.div_ceil(MIB),
        SIZE_LIMIT / MIB,
    )))
}
