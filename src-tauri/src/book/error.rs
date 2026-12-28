//! 定跡の操作の失敗。画面に表示する文に含めるパスと引用の、長さの上限と制御文字の置換を隠蔽する。

use serde::Serialize;
use std::fmt;
use std::io;

macro_rules! book_error_codes {
    ($( $(#[$meta:meta])* $name:ident ),+ $(,)?) => {
        /// 定跡の操作の失敗の種類。フロントエンドは、文ではなく、この値で処理を分岐する。
        #[derive(Serialize, Debug, Clone, Copy, PartialEq, Eq, ts_rs::TS)]
        #[serde(rename_all = "snake_case")]
        pub(crate) enum BookErrorCode {
            $( $(#[$meta])* $name ),+
        }

        impl BookErrorCode {
            #[cfg(test)]
            pub(crate) const ALL: &'static [BookErrorCode] = &[
                $( BookErrorCode::$name ),+
            ];
        }
    };
}

book_error_codes! {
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

    pub(crate) fn code(&self) -> BookErrorCode {
        self.code
    }

    pub(crate) fn message(&self) -> &str {
        &self.message
    }

    pub(crate) fn path(&self) -> Option<&str> {
        self.path.as_deref()
    }

    /// 失敗したファイルのパスを設定する。パスは [`truncate_path`] で変換する。
    pub(crate) fn with_path(mut self, path: impl Into<String>) -> Self {
        self.path = Some(truncate_path(&path.into()));
        self
    }

    /// OS のエラーを、`NotFound`、`PermissionDenied`、`Io` のどれかに変換して、パスを設定する。
    pub(crate) fn from_io(err: io::Error, path: impl Into<String>) -> Self {
        Self::from(err).with_path(path)
    }
}

/// 失敗とログに含めるパスの、最大の文字数。開けるパスの長さの上限ではない。
pub(crate) const MAX_PATH_CHARS: usize = 4096;

/// 失敗の文またはログに含めるパスを返す。
///
/// 制御文字を `␣` に置換して、[`MAX_PATH_CHARS`] 文字を超える部分を `…` に置換する。
pub(crate) fn truncate_path(raw: &str) -> String {
    visible_and_truncated(raw, MAX_PATH_CHARS)
}

fn visible_and_truncated(raw: &str, budget: usize) -> String {
    let mut out: String = raw
        .chars()
        .take(budget)
        .map(|c| if c.is_control() { '\u{2423}' } else { c })
        .collect();
    if out.chars().count() < raw.chars().count() {
        out.push('…');
    }
    out
}

const MESSAGE_EXCERPT_CHARS: usize = 120;

/// 失敗の文またはログに含める引用を返す。前後の空白を削除して、[`truncate_for_message`] で変換する。
pub(crate) fn excerpt(input: &str) -> String {
    truncate_for_message(input.trim())
}

/// 制御文字を `␣` に置換して、120文字を超える部分を `…` に置換する。
pub(crate) fn truncate_for_message(excerpt: &str) -> String {
    visible_and_truncated(excerpt, MESSAGE_EXCERPT_CHARS)
}

/// 画面に表示する大きさを返す。1,000 バイトを `1.0KB` とする10進の単位を使用する。
pub(crate) fn format_size(bytes: u64) -> String {
    const KB: f64 = 1_000.0;
    const MB: f64 = 1_000_000.0;
    const GB: f64 = 1_000_000_000.0;

    let value = bytes as f64;
    if value >= GB {
        format!("{:.1}GB", value / GB)
    } else if value >= MB {
        format!("{:.1}MB", value / MB)
    } else {
        format!("{:.1}KB", value / KB)
    }
}

impl fmt::Display for BookError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match &self.path() {
            Some(path) => write!(f, "{:?}: {} ({path})", self.code(), self.message()),
            None => write!(f, "{:?}: {}", self.code(), self.message()),
        }
    }
}

impl std::error::Error for BookError {}

impl From<io::Error> for BookError {
    fn from(value: io::Error) -> Self {
        let (code, cause, recovery) = match value.kind() {
            io::ErrorKind::NotFound => (
                BookErrorCode::NotFound,
                "定跡ファイルが見つからない",
                "外付けなら接続を確認し、移動したなら選択し直すこと",
            ),
            io::ErrorKind::PermissionDenied => (
                BookErrorCode::PermissionDenied,
                "定跡ファイルを読む権限が無い",
                "システム設定でこのアプリにアクセスを許可するか、別の場所にコピーすること",
            ),
            _ => (
                BookErrorCode::Io,
                "定跡ファイルを読めない",
                "開き直しても直らなければ、定跡を取得し直すこと",
            ),
        };

        BookError::new(code, format!("{cause}（{value}）。{recovery}"))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn io_errors_tell_the_user_what_to_do_next() {
        for kind in [
            io::ErrorKind::NotFound,
            io::ErrorKind::PermissionDenied,
            io::ErrorKind::UnexpectedEof,
        ] {
            let err = BookError::from(io::Error::new(kind, "boom"));
            assert!(
                err.message().contains("こと"),
                "kind={kind:?} message={}",
                err.message()
            );
        }
    }

    #[test]
    fn io_error_kinds_map_to_their_own_codes() {
        let cases = [
            (io::ErrorKind::NotFound, BookErrorCode::NotFound),
            (
                io::ErrorKind::PermissionDenied,
                BookErrorCode::PermissionDenied,
            ),
            (io::ErrorKind::UnexpectedEof, BookErrorCode::Io),
        ];

        for (kind, expected) in cases {
            let err = BookError::from(io::Error::new(kind, "boom"));
            assert_eq!(err.code(), expected, "kind={kind:?}");
        }
    }

    #[test]
    fn from_io_keeps_the_path() {
        let err = BookError::from_io(
            io::Error::new(io::ErrorKind::PermissionDenied, "boom"),
            "/books/a.db",
        );
        assert_eq!(err.code(), BookErrorCode::PermissionDenied);
        assert_eq!(err.path(), Some("/books/a.db"));
    }

    #[test]
    fn every_code_ends_with_something_the_user_can_do() {
        let dir = test_support::dir::temp_dir("book-ends-with-action");

        for &code in BookErrorCode::ALL {
            let Some(err) = sample(code, &dir) else {
                continue;
            };
            assert_eq!(err.code(), code, "求めた種別と違う実物を作っている");
            assert!(
                ends_with_an_action(err.message()),
                "{code:?}: {}",
                err.message()
            );
        }

        let _ = std::fs::remove_dir_all(&dir);
    }

    fn ends_with_an_action(message: &str) -> bool {
        message.ends_with("こと") || message.ends_with("要らない")
    }

    fn sample(code: BookErrorCode, dir: &std::path::Path) -> Option<BookError> {
        use crate::book::formats::open_reader;
        use crate::book::session::BookState;
        use crate::book::sfen::key::to_book_key;
        use crate::book::types::BookFormat;

        fn err_of<T>(r: Result<T, BookError>) -> BookError {
            match r {
                Ok(_) => panic!("失敗するはずの呼び出しが成功した"),
                Err(e) => e,
            }
        }
        fn write(dir: &std::path::Path, name: &str, body: &[u8]) -> std::path::PathBuf {
            let path = dir.join(name);
            std::fs::write(&path, body).expect("テスト用のファイル");
            path
        }

        Some(match code {
            BookErrorCode::NotFound => err_of(open_reader(
                &dir.join("missing.db"),
                BookFormat::YaneuraouDb,
            )),
            BookErrorCode::InvalidType => {
                let as_dir = dir.join("looks-like.db");
                std::fs::create_dir_all(&as_dir).expect("ディレクトリ");
                err_of(open_reader(&as_dir, BookFormat::YaneuraouDb))
            }
            BookErrorCode::InvalidPath => {
                err_of(crate::book::open::validate_book_path("relative/x.db"))
            }
            BookErrorCode::UnknownExtension => err_of(crate::book::open::open_at(
                &crate::book::open::validate_book_path("/tmp/x.txt").expect("形は正しい"),
            )),
            BookErrorCode::UnsupportedFormat => {
                let path = write(dir, "x.bin", b"");
                err_of(open_reader(&path, BookFormat::AperyBin))
            }
            BookErrorCode::InvalidContent => {
                let path = write(dir, "broken.db", b"not a book\n");
                err_of(open_reader(&path, BookFormat::YaneuraouDb))
            }
            BookErrorCode::InvalidSfen => err_of(to_book_key("garbage")),
            BookErrorCode::InvalidHandle => {
                let state = BookState::new();
                let closing = err_of(state.close(1));
                assert!(
                    ends_with_an_action(closing.message()),
                    "閉じるときの案内: {}",
                    closing.message()
                );
                assert!(
                    closing.message().ends_with("要らない"),
                    "`要らない` の分岐を通っていない: {}",
                    closing.message()
                );
                err_of(state.get(1))
            }
            BookErrorCode::PermissionDenied => {
                return None;
            }
            BookErrorCode::TooLarge => {
                let path = dir.join("huge.db");
                let handle = std::fs::File::create(&path).expect("テスト用のファイル");
                handle
                    .set_len(crate::book::yaneuraou_db::limits::MAX_FILE_BYTES + 1)
                    .expect("大きさを設定できない");
                drop(handle);
                err_of(open_reader(&path, BookFormat::YaneuraouDb))
            }
            BookErrorCode::Io => {
                return None;
            }
            BookErrorCode::Unknown => {
                return None;
            }
        })
    }

    #[test]
    fn an_io_error_ends_with_something_the_user_can_do() {
        for kind in [
            io::ErrorKind::NotFound,
            io::ErrorKind::PermissionDenied,
            io::ErrorKind::Other,
        ] {
            let err = BookError::from(io::Error::new(kind, "os の原文"));
            let message = err.message();
            assert!(message.ends_with("こと"), "{kind:?}: {message}");
            assert!(message.contains("os の原文"), "{kind:?}: {message}");
        }
    }

    #[test]
    fn an_excerpt_stays_within_its_budget() {
        for input in ["\u{7}".repeat(10_000), "a".repeat(10_000)] {
            let out = excerpt(&input);
            assert_eq!(out.chars().count(), MESSAGE_EXCERPT_CHARS + 1, "{out:.40}");
            assert!(out.ends_with('…'), "{out:.40}");
        }
    }

    #[test]
    fn an_excerpt_shows_control_characters() {
        let out = excerpt("8c8d\tnone\t1");

        assert!(!out.contains('\t'), "{out}");
        assert_eq!(out.matches('\u{2423}').count(), 2, "{out}");
    }

    #[test]
    fn a_short_excerpt_is_not_marked_as_truncated() {
        assert_eq!(excerpt("  7g7f  "), "7g7f");
    }
}
