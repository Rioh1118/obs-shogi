//! 定跡を開く前のパスの検査。検査の順序と、シンボリックリンクの解決を隠蔽する。

use std::path::{Path, PathBuf};

use ::fs::path::plain_spelling;

use crate::book::contents::BookContents;
use crate::book::error::{BookError, BookErrorCode};
use crate::book::text::truncate_path;
use crate::book::types::BookFormat;

const PATH_RECOVERY: &str = "定跡ファイルを選択し直してください。";

/// 形式の検査に合格したパス。空ではなく、NUL を含まない絶対パスである。
///
/// ファイルの有無と、パスの長さは検査していない。
#[derive(Debug)]
pub(super) struct BookPath(PathBuf);

impl BookPath {
    /// 定跡のパスの形式を検査する。ファイルシステムにはアクセスしない。
    ///
    /// ワークスペースの中のパスかどうかは検査しない。定跡は任意のフォルダに配置できるためである。
    ///
    /// # エラー
    ///
    /// 空のパス、NUL を含むパス、相対パスは `InvalidPath` を返す。
    pub(super) fn new(raw: &str) -> Result<Self, BookError> {
        let reason = if raw.trim().is_empty() {
            "定跡のパスが空です"
        } else if raw.contains('\0') {
            "定跡のパスに NUL が含まれています"
        } else if !Path::new(raw).is_absolute() {
            "定跡のパスが絶対パスではありません"
        } else {
            return Ok(Self(PathBuf::from(raw)));
        };
        Err(invalid_path(reason).with_path(raw))
    }
}

/// 開く処理が完了した定跡。`BookState` に登録する前の値である。
pub(super) struct OpenedBook {
    /// シンボリックリンクを解決したパス
    pub(super) path: PathBuf,
    pub(super) format: BookFormat,
    pub(super) contents: BookContents,
}

/// 定跡を開く。ファイルを同期で読み取るので、非同期の処理からは `spawn_blocking` の中で呼び出す。
///
/// # エラー
///
/// 失敗の `path` は、`path` に指定したパスである。シンボリックリンクを解決したパスが異なる場合は、
/// `message` に含める。
///
/// - `UnknownExtension`: 拡張子から形式を判定できない。ファイルの有無より先に判定する
/// - `InvalidPath`: シンボリックリンクの解決の前と後で、形式が異なる
/// - その他の種類は、[`BookContents::open`] の失敗と同じである
pub(super) fn open_at(BookPath(path): &BookPath) -> Result<OpenedBook, BookError> {
    open_resolved(path).map_err(|err| err.with_path(path))
}

fn open_resolved(requested: &Path) -> Result<OpenedBook, BookError> {
    let format = BookFormat::from_path(requested).ok_or_else(|| {
        BookError::new(
            BookErrorCode::UnknownExtension,
            format!(
                "拡張子から定跡の形式を判別できません。{}を選択し直してください。",
                BookFormat::readable_names()
            ),
        )
    })?;
    let path = resolve(requested)?;
    check_same_format(format, &path)?;

    let contents = BookContents::open(&path, format).map_err(|err| {
        if path == requested {
            err
        } else {
            err.with_note(&path_note("実体", &path))
        }
    })?;
    Ok(OpenedBook {
        path,
        format,
        contents,
    })
}

fn resolve(requested: &Path) -> Result<PathBuf, BookError> {
    match std::fs::canonicalize(requested) {
        // Windows の `std::fs::canonicalize` は、`\\?\` で開始するパスを返す。
        Ok(path) => Ok(plain_spelling(&path).into_owned()),
        Err(err) => {
            let err = BookError::from(err);
            Err(match std::fs::read_link(requested) {
                Ok(target) => err.with_note(&path_note("リンク先", &target)),
                Err(_) => err,
            })
        }
    }
}

fn check_same_format(requested: BookFormat, resolved: &Path) -> Result<(), BookError> {
    let format = BookFormat::from_path(resolved);
    if format == Some(requested) {
        return Ok(());
    }
    Err(invalid_path(&format!(
        "リンク先 {} の形式が、選択したファイルと異なります（指定 {} / 実体 {}）",
        truncate_path(&resolved.to_string_lossy()),
        requested.display_name(),
        format.map_or("判別できない形式", BookFormat::display_name)
    )))
}

fn invalid_path(reason: &str) -> BookError {
    BookError::new(
        BookErrorCode::InvalidPath,
        format!("{reason}。{PATH_RECOVERY}"),
    )
}

fn path_note(label: &str, path: &Path) -> String {
    format!("（{label} {}）", truncate_path(&path.to_string_lossy()))
}

#[cfg(test)]
mod tests;
