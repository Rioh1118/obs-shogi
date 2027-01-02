//! やねうら王のバイナリの定跡（`.ybb`）の検索。ファイルの位置の移動の排他制御と、失敗の文の作成を隠蔽する。

use std::fs::File;
use std::path::Path;

use oxshogi_book::{BookEntry, BookKey, InvalidYbbError};
use parking_lot::Mutex;

use crate::book::error::{BookError, BookErrorCode};

/// 開いた `.ybb` のファイル。検索のたびにファイルを読み取る。同時の検索は、1つずつ順番に実行する。
pub(super) struct YaneuraouYbb {
    file: Mutex<oxshogi_book::YaneuraouYbb<File>>,
    position_count: u64,
}

impl YaneuraouYbb {
    /// `.ybb` を開く。先頭の32バイトだけを読み取るので、索引と指し手の破損は検索の時点で判明する。
    ///
    /// # エラー
    ///
    /// ファイルを読み取れない場合は OS のエラー、先頭の内容が `.ybb` の規則に一致しない場合と、
    /// 索引がファイルの大きさを超える場合は `InvalidContent` を返す。
    pub(super) fn open(path: &Path) -> Result<Self, BookError> {
        let file = oxshogi_book::YaneuraouYbb::new(File::open(path)?).map_err(explain)?;
        Ok(Self {
            position_count: file.position_count(),
            file: Mutex::new(file),
        })
    }

    pub(super) fn position_count(&self) -> u64 {
        self.position_count
    }

    /// `key` の局面を検索する。局面が定跡にない場合は `None` を返す。
    ///
    /// # エラー
    ///
    /// ファイルを読み取れない場合と、索引または指し手が破損している場合に、`oxshogi_book` の失敗を返す。
    /// 画面に表示する失敗には、[`explain`] で変換する。
    pub(super) fn find(&self, key: &BookKey) -> Result<Option<BookEntry>, oxshogi_book::BookError> {
        self.file.lock().find(key)
    }
}

/// `.ybb` の読み取りの失敗を、画面に表示する失敗に変換する。
pub(super) fn explain(err: oxshogi_book::BookError) -> BookError {
    let reason = match err {
        oxshogi_book::BookError::Io(err) => return err.into(),
        oxshogi_book::BookError::InvalidYbb(reason) => match reason {
            InvalidYbbError::ShortHeader => "ファイルの先頭の情報が足りません".to_string(),
            InvalidYbbError::Magic => "ファイルの先頭の識別子が異なります".to_string(),
            InvalidYbbError::UnknownFlags(_) => "対応していないフラグがあります".to_string(),
            InvalidYbbError::IndexOutOfFile => "索引がファイルに収まりません".to_string(),
            InvalidYbbError::Truncated => "ファイルが途中で切れています".to_string(),
            InvalidYbbError::MovesOutOfFile => "指し手の位置がファイルの外です".to_string(),
            InvalidYbbError::InvalidMove(_) => "読み込めない指し手があります".to_string(),
            other => other.to_string(),
        },
        oxshogi_book::BookError::NotSorted { .. } => "索引が順番に並んでいません".to_string(),
        other => other.to_string(),
    };
    BookError::new(
        BookErrorCode::InvalidContent,
        format!(
            "やねうら王バイナリ定跡として読み込めません（{reason}）。ダウンロードし直すか、別の定跡を開いてください。"
        ),
    )
}

#[cfg(test)]
mod tests;
