//! 定跡の形式に共通の検索のインターフェース。形式ごとの読み取りの方法を隠蔽する。

use crate::book::error::BookError;
use crate::book::types::BookFormat;
use crate::book::types::BookMove;
use oxshogi_book::BookKey;
use std::path::PathBuf;

/// 開いた定跡の検索。複数のスレッドが同時に呼び出す場合がある。
///
/// 実装は、内容が破損している場合もパニックを発生させない。
pub(crate) trait BookReader: Send + Sync {
    /// `key` の局面の指し手を、定跡に記載されている順に返す。局面が定跡にない場合は、空の `Vec` を返す。
    ///
    /// ファイルを読み取る場合があるので、非同期の処理からは `spawn_blocking` の中で呼び出す。
    ///
    /// # エラー
    ///
    /// 読み取れない場合は [`BookError::from_io`] の失敗を、内容が形式の規則に一致しない場合は
    /// `InvalidContent` を返す。どちらの場合も、空の `Vec` を返さない。
    fn lookup(&self, key: &BookKey) -> Result<Vec<BookMove>, BookError>;
}

/// 開く処理が完了した定跡。`BookState` に登録する前の値である。
pub(crate) struct OpenedBook {
    /// シンボリックリンクを解決したパス
    pub(crate) path: PathBuf,
    pub(crate) format: BookFormat,
    /// 検索できる局面の数。数を取得できない形式の場合は `None`
    pub(crate) position_count: Option<u64>,
    /// 読み取れなかったフィールドの数。数を取得できない形式の場合は `None`
    pub(crate) dropped_fields: Option<u64>,
    pub(crate) reader: Box<dyn BookReader>,
}
