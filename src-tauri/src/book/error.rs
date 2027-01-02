//! 定跡の操作の失敗。OS の失敗の分類と、画面に表示する文を隠蔽する。

use std::fmt;
use std::io;
use std::path::Path;

use serde::Serialize;

use crate::book::text::truncate_path;

/// 定跡の操作の失敗の種類。フロントエンドは、文ではなく、この値で処理を分岐する。
#[derive(Serialize, Debug, Clone, Copy, PartialEq, Eq, ts_rs::TS)]
#[serde(rename_all = "snake_case")]
pub(crate) enum BookErrorCode {
    /// ファイルがない
    NotFound,
    /// ファイルを読み取る権限がない
    PermissionDenied,
    /// 指定したパスがフォルダなど、ファイルではない
    InvalidType,
    /// 空、NUL を含む、絶対パスではない、またはリンク先の形式が指定と異なる
    InvalidPath,
    /// 拡張子から形式を判定できない
    UnknownExtension,
    /// 形式は判定できるが、読み取りを実装していない
    UnsupportedFormat,
    /// 内容が形式の規則に一致しない
    InvalidContent,
    /// ファイルまたは展開後の大きさが上限を超える。内容の破損ではない
    TooLarge,
    /// 閉じたハンドル、または割り当てていないハンドルを指定した
    InvalidHandle,
    /// 指定した局面を読み取れない
    InvalidSfen,
    /// 権限とファイルの有無以外の原因で、読み取りに失敗した
    Io,
    /// 処理が異常終了した。または、手順を開始する局面を読み取れない
    Unknown,
}

/// 定跡の操作の失敗。Tauri コマンドの `Err` としてフロントエンドに渡す。
///
/// `message` は画面に表示する日本語の文で、利用者が次に実行する操作で文を終了する。
#[derive(Serialize, Debug, Clone, ts_rs::TS)]
#[serde(rename_all = "camelCase")]
pub struct BookError {
    code: BookErrorCode,
    message: String,
    path: Option<String>,
}

impl BookError {
    /// パスのない失敗を返す。ファイルに関する失敗には、[`BookError::with_path`] でパスを設定する。
    pub(crate) fn new(code: BookErrorCode, message: impl Into<String>) -> Self {
        Self {
            code,
            message: message.into(),
            path: None,
        }
    }

    /// 失敗したファイルのパスを設定する。パスは [`truncate_path`] で変換する。
    pub(crate) fn with_path(mut self, path: impl AsRef<Path>) -> Self {
        self.path = Some(truncate_path(&path.as_ref().to_string_lossy()));
        self
    }

    /// `message` の先頭に `note` を追加する。文の最後は、次に実行する操作のままである。
    pub(crate) fn with_note(mut self, note: &str) -> Self {
        self.message.insert_str(0, note);
        self
    }

    #[cfg(test)]
    pub(crate) fn code(&self) -> BookErrorCode {
        self.code
    }

    #[cfg(test)]
    pub(crate) fn message(&self) -> &str {
        &self.message
    }

    #[cfg(test)]
    pub(crate) fn path(&self) -> Option<&str> {
        self.path.as_deref()
    }
}

impl fmt::Display for BookError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(f, "{:?}: {}", self.code, self.message)?;
        match &self.path {
            Some(path) => write!(f, " ({path})"),
            None => Ok(()),
        }
    }
}

impl std::error::Error for BookError {}

impl From<io::Error> for BookError {
    fn from(err: io::Error) -> Self {
        let (code, cause, recovery) = match err.kind() {
            io::ErrorKind::NotFound => (
                BookErrorCode::NotFound,
                "定跡ファイルが見つかりません",
                "外付けのドライブにある場合は接続を確認してください。移動した場合は選択し直してください",
            ),
            io::ErrorKind::PermissionDenied => (
                BookErrorCode::PermissionDenied,
                "定跡ファイルを読み込む権限がありません",
                "システム設定でこのアプリにアクセスを許可するか、別の場所にコピーしてください",
            ),
            _ => (
                BookErrorCode::Io,
                "定跡ファイルを読み込めませんでした",
                "もう一度開いても読み込めない場合は、定跡をダウンロードし直してください",
            ),
        };
        Self::new(code, format!("{cause}（{err}）。{recovery}。"))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn an_io_error_keeps_its_kind_and_ends_with_something_the_user_can_do() {
        for (kind, code) in [
            (io::ErrorKind::NotFound, BookErrorCode::NotFound),
            (
                io::ErrorKind::PermissionDenied,
                BookErrorCode::PermissionDenied,
            ),
            (io::ErrorKind::UnexpectedEof, BookErrorCode::Io),
            (io::ErrorKind::Other, BookErrorCode::Io),
        ] {
            let err = BookError::from(io::Error::new(kind, "os の原文"));

            assert_eq!(err.code(), code, "{kind:?}");
            assert!(err.message().contains("os の原文"), "{}", err.message());
            assert!(err.message().ends_with("ください。"), "{}", err.message());
        }
    }

    #[test]
    fn the_log_shows_the_code_the_message_and_the_path() {
        let err = BookError::new(BookErrorCode::Io, "読めない").with_note("3行目: ");
        assert_eq!(err.to_string(), "Io: 3行目: 読めない");
        assert_eq!(
            err.with_path("/books/a.db").to_string(),
            "Io: 3行目: 読めない (/books/a.db)"
        );
    }
}
