//! 定跡の内容。読み取りを実装している形式の一覧、形式ごとの大きさの上限、読み取りの方法を隠蔽する。

use std::path::Path;

use oxshogi_book::{BookEntry, BookKey};

use crate::book::error::{BookError, BookErrorCode};
use crate::book::text::format_size;
use crate::book::types::{BookFormat, BookMove};
use crate::book::yaneuraou_db::{self, YaneuraouDb};
use crate::book::yaneuraou_ybb::{self, YaneuraouYbb};

/// 開いた定跡の内容。複数のスレッドが同時に検索する場合がある。
pub(super) enum BookContents {
    Db(YaneuraouDb),
    Ybb(YaneuraouYbb),
}

impl BookContents {
    /// `path` のファイルを `format` の形式で開く。ファイルを同期で読み取る。
    ///
    /// `path` はシンボリックリンクを解決したパス、`format` は呼び出し側が判定した形式である。
    /// 拡張子から形式を判定し直さない。
    ///
    /// # エラー
    ///
    /// 失敗には、パスを設定しない。
    ///
    /// - `NotFound`、`PermissionDenied`、`Io`: 読み取れない
    /// - `InvalidType`: ファイルではない
    /// - `UnsupportedFormat`: 読み取りを実装していない形式である。大きさより先に判定する
    /// - `TooLarge`: ファイルまたは展開後の大きさが上限を超える
    /// - `InvalidContent`: 内容が形式の規則に一致しない
    pub(super) fn open(path: &Path, format: BookFormat) -> Result<Self, BookError> {
        let meta = std::fs::metadata(path)?;
        if !meta.is_file() {
            return Err(BookError::new(
                BookErrorCode::InvalidType,
                "定跡ファイルではなく、フォルダなどが選択されています。\
                 中の定跡ファイルを選択し直してください。",
            ));
        }
        match format {
            BookFormat::YaneuraouDb => {
                check_file_size(meta.len(), yaneuraou_db::MAX_FILE_BYTES)?;
                YaneuraouDb::open(path, meta.len()).map(Self::Db)
            }
            BookFormat::YaneuraouYbb => YaneuraouYbb::open(path).map(Self::Ybb),
            BookFormat::AperyBin | BookFormat::ShogiGuiSbk => Err(BookError::new(
                BookErrorCode::UnsupportedFormat,
                format!(
                    "{}にはまだ対応していません。{}を選択し直してください。",
                    format.display_name(),
                    BookFormat::readable_names()
                ),
            )),
        }
    }

    /// 検索できる局面の数。
    pub(super) fn position_count(&self) -> u64 {
        match self {
            Self::Db(db) => db.book().len() as u64,
            Self::Ybb(ybb) => ybb.position_count(),
        }
    }

    /// 読み取れなかったフィールドの数。
    pub(super) fn dropped_fields(&self) -> u64 {
        match self {
            Self::Db(db) => db.dropped_fields(),
            Self::Ybb(_) => 0,
        }
    }

    /// `key` の局面の指し手を、定跡に記載されている順に返す。局面が定跡にない場合は、空の `Vec` を返す。
    ///
    /// ファイルを読み取る場合があるので、非同期の処理からは `spawn_blocking` の中で呼び出す。
    ///
    /// # エラー
    ///
    /// 読み取れない場合は OS のエラー、内容が形式の規則に一致しない場合は `InvalidContent` を返す。
    /// どちらの場合も、空の `Vec` を返さない。
    pub(super) fn moves(&self, key: &BookKey) -> Result<Vec<BookMove>, BookError> {
        let moves = match self {
            Self::Db(db) => db.moves(key).to_vec(),
            Self::Ybb(ybb) => ybb
                .find(key)
                .map_err(explain)?
                .map(|entry| entry.moves)
                .unwrap_or_default(),
        };
        Ok(moves.into_iter().map(BookMove::from).collect())
    }
}

/// 手順をたどるための検索。返す項目に、2番目以降の指し手を含めない場合がある。
///
/// `.ybb` のロックは1局面ごとに取得する。たどっている間も、別の局面を検索できる。
impl oxshogi_book::BookReader for &BookContents {
    fn find(&mut self, key: &BookKey) -> Result<Option<BookEntry>, oxshogi_book::BookError> {
        match self {
            BookContents::Db(db) => Ok(db.moves(key).first().map(|first| BookEntry {
                ply: None,
                moves: vec![first.clone()],
            })),
            BookContents::Ybb(ybb) => ybb.find(key),
        }
    }
}

/// [`BookContents`] の検索の失敗を、画面に表示する失敗に変換する。メモリに展開した `.db` の検索は失敗しない。
pub(super) fn explain(err: oxshogi_book::BookError) -> BookError {
    yaneuraou_ybb::explain(err)
}

fn check_file_size(size: u64, limit: u64) -> Result<(), BookError> {
    if size <= limit {
        return Ok(());
    }
    Err(BookError::new(
        BookErrorCode::TooLarge,
        format!(
            "このファイルはこのアプリで開ける大きさを超えています（{} / 上限 {}）。\
             定跡ファイルではない可能性があります。\
             別のファイルを選択し直すか、より小さい定跡を開いてください。",
            format_size(size),
            format_size(limit)
        ),
    ))
}

#[cfg(test)]
mod tests;
