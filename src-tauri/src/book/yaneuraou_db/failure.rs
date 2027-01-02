//! `.db` を読み取れない場合の失敗の文。行番号、引用、次に実行する操作の組み立てを隠蔽する。

use std::io::{self, BufRead, Read, Seek, SeekFrom};

use oxshogi_book::InvalidDbLineError;

use crate::book::error::{BookError, BookErrorCode};
use crate::book::sfen::to_book_key_in_file;
use crate::book::text::{excerpt, format_size};

/// 読み取りに失敗したファイル。引用する行を、先頭からもう一度読み取る。
pub(super) struct DbSource<R> {
    pub(super) reader: R,
    pub(super) file_size: u64,
    pub(super) max_line_bytes: usize,
}

impl<R: BufRead + Seek> DbSource<R> {
    /// `oxshogi_book` の失敗を、画面に表示する失敗に変換する。
    pub(super) fn explain(mut self, err: oxshogi_book::BookError) -> BookError {
        use oxshogi_book::BookError as Read;

        match err {
            Read::Io(err) => err.into(),
            Read::InvalidDbLine { line, reason } => self.explain_line(line, reason),
            Read::NoPositions => invalid(
                "この定跡には局面が1つもありません\
                 （まだ何も記録されていないか、途中で切れています）。別の定跡を開いてください。",
            ),
            Read::Truncated { declared, read } => invalid(format!(
                "定跡ファイルに {declared} 局面と記載されていますが、{read} 局面しか読み込めません。\
                 ファイルが途中で切れている可能性があります。ダウンロードし直すか、別の定跡を開いてください。"
            )),
            Read::TooLarge { read_bytes } => self.too_large_to_expand(read_bytes),
            // `oxshogi_book::BookError` は `#[non_exhaustive]` なので、全部の種類を列挙できない。
            other => unexpected(&other.to_string()),
        }
    }

    fn explain_line(&mut self, line: u64, reason: InvalidDbLineError) -> BookError {
        use InvalidDbLineError as Line;

        match reason {
            Line::TooLong => invalid(format!(
                "{line}行目が長すぎます（{} を超えています）。定跡ファイルでは\
                 ない可能性があります。別のファイルを選択し直してください。",
                format_size(self.max_line_bytes as u64)
            )),
            Line::NotUtf8 => invalid(format!(
                "やねうら王テキスト定跡 (.db) として読み込めません\
                 （{line}行目に文字として読み込めないバイトがあります）。\
                 別の形式のファイルの可能性があります。ダウンロードし直すか、別の定跡を開いてください。"
            )),
            Line::MoveBeforePosition(quoted) => invalid(format!(
                "局面より先に指し手が記載されています（{line}行目: {}）。\
                 途中で切れたファイルの可能性があります。ダウンロードし直すか、別の定跡を開いてください。",
                excerpt(&self.line(line).unwrap_or(quoted))
            )),
            Line::NotABookLine(quoted) => invalid(format!(
                "やねうら王テキスト定跡として読み込めません（{line}行目: {}）。\
                 別の形式のファイルの可能性があります。ダウンロードし直すか、別の定跡を開いてください。",
                excerpt(&self.line(line).unwrap_or(quoted))
            )),
            Line::NotAMove(quoted) => {
                let text = self.line(line).unwrap_or(quoted);
                invalid(format!(
                    "{line}行目が指し手として読み込めません（{}）。別のファイルが連結されて\
                     いる可能性があります。ダウンロードし直すか、別の定跡を開いてください。",
                    excerpt(text.split(' ').next().unwrap_or(&text))
                ))
            }
            Line::InvalidPosition(reason) => self
                .explain_position(line)
                .unwrap_or_else(|| {
                    invalid(format!(
                        "定跡ファイルに読み込めない行があります（{}）。ダウンロードし直すか、別の定跡を開いてください。",
                        excerpt(&reason.to_string())
                    ))
                })
                .with_note(&format!("{line}行目: ")),
            // `oxshogi_book::InvalidDbLineError` は `#[non_exhaustive]` なので、全部の種類を列挙できない。
            other => unexpected(&other.to_string()).with_note(&format!("{line}行目: ")),
        }
    }

    /// 局面の行を読み取れない理由を、検索する局面と同じ文で返す。
    fn explain_position(&mut self, line: u64) -> Option<BookError> {
        let text = self.line(line)?;
        to_book_key_in_file(text.strip_prefix("sfen ")?).err()
    }

    fn too_large_to_expand(&self, read_bytes: u64) -> BookError {
        let read = format_size(read_bytes);
        BookError::new(
            BookErrorCode::TooLarge,
            format!(
                "この定跡は展開するとメモリに収まりません（{} のうち、先頭の {read} を読み込んだ\
                 ところで上限に達しました）。この形式では、{read} 程度までの定跡を開いてください。",
                format_size(self.file_size)
            ),
        )
    }

    /// 1から数えた `number` 行目を返す。もう一度読み取れない場合は `None` を返す。
    pub(super) fn line(&mut self, number: u64) -> Option<String> {
        self.reader.seek(SeekFrom::Start(0)).ok()?;
        let mut raw = Vec::new();
        for _ in 0..number {
            if !self.next_line(&mut raw).ok()? {
                return None;
            }
        }
        let text = String::from_utf8_lossy(&raw);
        let text = if number == 1 {
            text.strip_prefix('\u{feff}').unwrap_or(&text)
        } else {
            &text
        };
        Some(text.trim().to_string())
    }

    /// 次の行を `raw` に格納する。注釈の行は長さの上限を超える場合があるので、超えた部分は格納しない。
    fn next_line(&mut self, raw: &mut Vec<u8>) -> io::Result<bool> {
        raw.clear();
        let limit = self.max_line_bytes as u64 + 1;
        self.reader.by_ref().take(limit).read_until(b'\n', raw)?;
        if raw.len() as u64 == limit && !raw.ends_with(b"\n") {
            self.reader.skip_until(b'\n')?;
        }
        Ok(!raw.is_empty())
    }
}

fn invalid(message: impl Into<String>) -> BookError {
    BookError::new(BookErrorCode::InvalidContent, message)
}

fn unexpected(reason: &str) -> BookError {
    invalid(format!(
        "やねうら王テキスト定跡 (.db) として読み込めません（{}）。ダウンロードし直すか、別の定跡を開いてください。",
        excerpt(reason)
    ))
}
