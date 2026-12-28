//! 読み取りを実装している形式の一覧。形式ごとの大きさの上限と、開く方法を隠蔽する。

use crate::book::error::{format_size, BookError, BookErrorCode};
use crate::book::reader::OpenedBook;
use crate::book::types::BookFormat;
use crate::book::yaneuraou_db;
use crate::book::yaneuraou_ybb;
use std::path::Path;

struct Support {
    max_file_bytes: Option<u64>,
    open: fn(&Path, u64) -> Result<OpenedBook, BookError>,
}

fn support(format: BookFormat) -> Option<Support> {
    match format {
        BookFormat::YaneuraouDb => Some(Support {
            max_file_bytes: Some(yaneuraou_db::limits::MAX_FILE_BYTES),
            open: |path, size| {
                let reader = yaneuraou_db::expand::load(path, size)?;
                Ok(OpenedBook {
                    path: path.to_path_buf(),
                    format: BookFormat::YaneuraouDb,
                    position_count: Some(reader.position_count()),
                    dropped_fields: Some(reader.dropped_fields()),
                    reader: Box::new(reader),
                })
            },
        }),
        BookFormat::YaneuraouYbb => Some(Support {
            max_file_bytes: None,
            open: |path, _size| {
                let reader = yaneuraou_ybb::open(path)?;
                Ok(OpenedBook {
                    path: path.to_path_buf(),
                    format: BookFormat::YaneuraouYbb,
                    position_count: Some(reader.position_count()),
                    dropped_fields: Some(0),
                    reader: Box::new(reader),
                })
            },
        }),
        BookFormat::AperyBin | BookFormat::ShogiGuiSbk => None,
    }
}

fn readable_formats() -> impl Iterator<Item = BookFormat> {
    BookFormat::ALL
        .iter()
        .copied()
        .filter(|format| support(*format).is_some())
}

/// 開ける全部の形式の名前を「か」で連結して返す。画面に表示する文に使用する。
pub(crate) fn readable_format_names() -> String {
    readable_formats()
        .map(BookFormat::display_name)
        .collect::<Vec<_>>()
        .join("か")
}

fn check_file_size(size: u64, limit: Option<u64>, path: &str) -> Result<(), BookError> {
    let Some(limit) = limit else {
        return Ok(());
    };
    if size <= limit {
        return Ok(());
    }
    Err(BookError::new(
        BookErrorCode::TooLarge,
        format!(
            "このファイルはこのアプリで開ける大きさを超えている（{} / 上限 {}）。\
             定跡ファイルでないかもしれない。\
             別のファイルを選択し直すか、より小さい定跡を開くこと",
            format_size(size),
            format_size(limit)
        ),
    )
    .with_path(path))
}

/// `path` のファイルを `format` の形式で開く。ファイルを同期で読み取る。
///
/// `path` はシンボリックリンクを解決したパス、`format` は呼び出し側が判定した形式である。
/// 拡張子から形式を判定し直さない。
///
/// # エラー
///
/// - [`BookErrorCode::NotFound`]、[`BookErrorCode::PermissionDenied`]、[`BookErrorCode::Io`]: 読み取れない
/// - `BookErrorCode::InvalidType`: ファイルではない
/// - `BookErrorCode::UnsupportedFormat`: 読み取りを実装していない形式である。大きさより先に判定する
/// - `BookErrorCode::TooLarge`: ファイルまたは展開後の大きさが上限を超える
/// - `BookErrorCode::InvalidContent`: 内容が形式の規則に一致しない
pub(crate) fn open_reader(path: &Path, format: BookFormat) -> Result<OpenedBook, BookError> {
    let meta =
        std::fs::metadata(path).map_err(|e| BookError::from_io(e, path.to_string_lossy()))?;

    if !meta.is_file() {
        return Err(BookError::new(
            BookErrorCode::InvalidType,
            "フォルダなど、定跡ファイルでないものが指定されている。\
             中の定跡ファイルを選択し直すこと",
        )
        .with_path(path.to_string_lossy()));
    }

    let Some(support) = support(format) else {
        return Err(BookError::new(
            BookErrorCode::UnsupportedFormat,
            format!(
                "{}はまだ開けない。{}を選択し直すこと",
                format.display_name(),
                readable_format_names()
            ),
        )
        .with_path(path.to_string_lossy()));
    };

    check_file_size(meta.len(), support.max_file_bytes, &path.to_string_lossy())?;

    (support.open)(path, meta.len())
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::path::PathBuf;

    fn db_limit() -> u64 {
        support(BookFormat::YaneuraouDb)
            .expect("reader がある")
            .max_file_bytes
            .expect("上限がある")
    }

    fn open_err(path: &str) -> BookError {
        let Err(err) = open_reader(&PathBuf::from(path), BookFormat::YaneuraouDb) else {
            panic!("失敗するはずのパスで開けてしまった: {path}");
        };
        err
    }

    #[test]
    fn reports_a_missing_file() {
        let err = open_err("/nonexistent/book.db");
        assert_eq!(err.code(), BookErrorCode::NotFound);
        assert_eq!(err.path(), Some("/nonexistent/book.db"));
    }

    #[test]
    fn an_unsupported_format_tells_the_user_what_to_expect() {
        let dir = test_support::dir::temp_dir("book-unsupported");
        let file = dir.join("a.bin");
        std::fs::write(&file, b"").expect("テスト用のファイルを作れない");

        let result = open_reader(&file, BookFormat::AperyBin);
        let _ = std::fs::remove_dir_all(&dir);

        let Err(err) = result else {
            panic!("reader を持たない形式なのに開けてしまった");
        };
        assert_eq!(err.code(), BookErrorCode::UnsupportedFormat);
        assert!(
            err.message().contains(BookFormat::AperyBin.display_name()),
            "開けなかった形式の名前が出ていない: {}",
            err.message()
        );
        for readable in readable_formats() {
            assert!(
                err.message().contains(readable.display_name()),
                "代わりに開ける {readable:?} が書かれていない: {}",
                err.message()
            );
        }
    }

    #[test]
    fn reports_a_broken_db_as_broken_content() {
        let dir = test_support::dir::temp_dir("book-broken");
        let file = dir.join("a.db");
        std::fs::write(&file, b"not a book").expect("テスト用のファイルを作れない");

        let result = open_reader(&file, BookFormat::YaneuraouDb);
        let _ = std::fs::remove_dir_all(&dir);

        let Err(err) = result else {
            panic!("定跡でないファイルを開けてしまった");
        };
        assert_eq!(err.code(), BookErrorCode::InvalidContent);
    }

    #[test]
    fn a_readable_book_is_counted_while_opening() {
        let dir = test_support::dir::temp_dir("book-counted");
        let file = dir.join("a.db");
        std::fs::write(
            &file,
            b"#YANEURAOU-DB2016 1.00\n              sfen lnsgkgsnl/1r5b1/ppppppppp/9/9/9/PPPPPPPPP/1B5R1/LNSGKGSNL b - 1\n              7g7f 3c3d 50 32 1\n",
        )
        .expect("テスト用のファイルを作れない");

        let result = open_reader(&file, BookFormat::YaneuraouDb);
        let _ = std::fs::remove_dir_all(&dir);

        let opened = result.expect("読めるはず");
        assert_eq!(opened.position_count, Some(1));
        assert_eq!(opened.dropped_fields, Some(0));
        assert_eq!(opened.format, BookFormat::YaneuraouDb);
    }

    #[test]
    fn dropped_fields_travel_with_the_opened_book() {
        let dir = test_support::dir::temp_dir("book-dropped-travel");
        let path = dir.join("broken.db");
        std::fs::write(
            &path,
            "#YANEURAOU-DB2016 1.00\nsfen lnsgkgsnl/1r5b1/ppppppppp/9/9/9/PPPPPPPPP/1B5R1/LNSGKGSNL b - 1\n7g7f none xx yy 1\n",
        )
        .expect("テスト用の定跡");

        let opened = open_reader(&path, BookFormat::YaneuraouDb).expect("開けるはず");
        assert_eq!(
            opened.dropped_fields,
            Some(2),
            "捨てた欄の数が運ばれていない"
        );

        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn a_file_over_the_limit_is_refused() {
        let limit = db_limit();
        let Err(err) = check_file_size(limit + 1, Some(limit), "/books/huge.db") else {
            panic!("上限を超えたのに通してしまった");
        };

        assert_eq!(err.code(), BookErrorCode::TooLarge);
        assert_eq!(err.path(), Some("/books/huge.db"));
        assert!(err.message().contains("2.1GB"), "{}", err.message());
        assert!(err.message().contains("こと"), "{}", err.message());
        assert!(
            err.message().contains("定跡ファイルでないかもしれない"),
            "{}",
            err.message()
        );
    }

    #[test]
    fn a_file_at_the_limit_is_accepted() {
        let limit = db_limit();
        assert!(check_file_size(limit, Some(limit), "/books/a.db").is_ok());
    }

    #[test]
    fn an_over_sized_file_is_refused_without_reading_it() {
        let dir = test_support::dir::temp_dir("book-over-sized");
        let file = dir.join("huge.db");
        let handle = std::fs::File::create(&file).expect("テスト用のファイルを作れない");
        handle
            .set_len(crate::book::yaneuraou_db::limits::MAX_FILE_BYTES + 1)
            .expect("大きさを設定できない");
        drop(handle);

        let result = open_reader(&file, BookFormat::YaneuraouDb);
        let _ = std::fs::remove_dir_all(&dir);

        let Err(err) = result else {
            panic!("上限を超えたのに開けてしまった");
        };
        assert_eq!(err.code(), BookErrorCode::TooLarge, "{}", err.message());
    }

    #[test]
    fn an_unsupported_format_is_not_reported_as_too_large() {
        let dir = test_support::dir::temp_dir("book-unsupported-over-sized");
        let file = dir.join("huge.bin");
        let handle = std::fs::File::create(&file).expect("テスト用のファイルを作れない");
        handle
            .set_len(crate::book::yaneuraou_db::limits::MAX_FILE_BYTES * 4)
            .expect("大きさを設定できない");
        drop(handle);

        let result = open_reader(&file, BookFormat::AperyBin);
        let _ = std::fs::remove_dir_all(&dir);

        let Err(err) = result else {
            panic!("reader を持たない形式なのに開けてしまった");
        };
        assert_eq!(
            err.code(),
            BookErrorCode::UnsupportedFormat,
            "{}",
            err.message()
        );
    }

    #[test]
    fn a_size_limit_is_a_realistic_number() {
        for &format in BookFormat::ALL {
            let Some(support) = support(format) else {
                continue;
            };
            let Some(limit) = support.max_file_bytes else {
                continue;
            };
            assert!(
                (100_000_000..100_000_000_000).contains(&limit),
                "上限が現実的な範囲に無い: {format:?} {limit}"
            );
        }
    }

    #[test]
    fn reports_a_directory_as_a_wrong_kind() {
        let dir = test_support::dir::temp_dir("book-a-directory");
        let result = open_reader(&dir, BookFormat::YaneuraouDb);
        let _ = std::fs::remove_dir_all(&dir);

        let Err(err) = result else {
            panic!("ディレクトリを定跡として開けてしまった");
        };
        assert_eq!(err.code(), BookErrorCode::InvalidType);
    }
}
