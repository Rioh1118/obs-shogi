//! 読める形式の表と、開くまでの段取り。
//!
//! **抽象（`reader`）と、その抽象を実装している具象の一覧を分ける。**
//! trait を定義するファイルが具象を名指しで並べると、`open` と `session` が
//! 抽象を経由して具象へ推移的に依存する。形式を足すときに触るのが
//! 実装ファイルではなく抽象を持つファイルになり、宣言と実態が逆を向く。

use crate::book::error::{format_size, BookError, BookErrorCode};
use crate::book::reader::OpenedBook;
use crate::book::types::BookFormat;
use crate::book::yaneuraou_db;
use crate::book::yaneuraou_ybb;
use std::path::Path;

/// 読める形式1件ぶん。上限と reader の作り方を1つに持つ。
struct Support {
    /// 1バイトも読まずに落とす大きさの上限。`None` なら上限を掛けない
    /// （on-the-fly で読む形式は、大きさそのものが問題にならない）。
    max_file_bytes: Option<u64>,
    /// 解決済みのパスと `metadata` の大きさから reader を作る。
    open: fn(&Path, u64) -> Result<OpenedBook, BookError>,
}

/// 形式ごとの表。**読める形式の情報はここ1箇所にまとめる。**
///
/// 上限と reader を別々の `match` に分けてはいけない。どちらも網羅的なので
/// コンパイラは何も言わないが、**reader を足して上限の分岐を直し忘れると、
/// 検査が黙って外れる**。1つにまとめておけば、`Support` を書いた時点で
/// 上限を決めることになる。
///
/// `match` で書くこと。形式を足すと arm が足りなくなってコンパイルが止まる。
/// `if let` や `_ =>` にすると、新しい形式が既定値で素通りする。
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
        // 開くときに読むのは頭だけで、引くたびに索引を二分探索する。配布物は 1.5 GB あるので上限を掛けない
        BookFormat::YaneuraouYbb => Some(Support {
            max_file_bytes: None,
            open: |path, size| {
                let reader = yaneuraou_ybb::open(path, size)?;
                Ok(OpenedBook {
                    path: path.to_path_buf(),
                    format: BookFormat::YaneuraouYbb,
                    position_count: Some(reader.position_count()),
                    // 欄を捨てずに読む（読めない指し手は引いたときに `InvalidContent`）
                    dropped_fields: Some(0),
                    reader: Box::new(reader),
                })
            },
        }),
        // reader をまだ持っていない。
        BookFormat::AperyBin | BookFormat::ShogiGuiSbk => None,
    }
}

/// 開ける形式。全ての形式（`BookFormat::ALL`）のうち、表（[`support`]）が reader を持つもの
fn readable_formats() -> impl Iterator<Item = BookFormat> {
    BookFormat::ALL
        .iter()
        .copied()
        .filter(|format| support(*format).is_some())
}

/// 開ける形式の名前を「AかB」の形で並べる。失敗の文が「何なら開けるか」を案内するのに使う
pub(crate) fn readable_format_names() -> String {
    readable_formats()
        .map(BookFormat::display_name)
        .collect::<Vec<_>>()
        .join("か")
}

/// 開ける大きさか。
///
/// **[`BookErrorCode::InvalidContent`] にしない。** 「壊れている」と読まれると
/// 取得し直すという効かない復帰操作へ誘導する。ファイルは正しく、大きすぎるだけ。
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

/// 実体のファイルを開いて reader を作る。
///
/// `path` は canonicalize 済み、`format` は**その綴りから決めた形式**を渡すこと。
/// ここで拡張子から決め直すと、呼び出し側が形式を検査した先と実際に開く
/// ファイルが別物になりうる（symlink を張り替えられる隙が空く）。
///
/// 返るもの:
///
/// - [`BookErrorCode::NotFound`] / [`BookErrorCode::PermissionDenied`] /
///   [`BookErrorCode::Io`] — metadata が取れない、または読んでいる途中で失敗した
/// - [`BookErrorCode::InvalidType`] — ディレクトリなどファイルでないもの
/// - [`BookErrorCode::InvalidContent`] — 形式の中身が読めない
/// - [`BookErrorCode::TooLarge`] — 形式ごとの大きさの上限を超える
/// - [`BookErrorCode::UnsupportedFormat`] — 形式は分かるが reader をまだ持っていない
///
/// **列挙はリンクで書くこと。** 呼び出し側はこの列挙を見て `code` の分岐を書くので、
/// 種別を足したときにここが古いままだと、そのまま分岐から漏れる。綴りで書くと
/// `cargo doc` にも掛からない。
///
/// `NotFound` は、呼び出し側が解決を終えたあとに実体が消えた場合にだけ届く。
/// 選ぶ時点で存在しないパスは、解決の側が先に弾く。
pub(crate) fn open_reader(path: &Path, format: BookFormat) -> Result<OpenedBook, BookError> {
    // `Path::is_file` は metadata が取れない理由を全て false に潰す。権限が無い
    // ファイルまで「見つからない」と案内されると、利用者は Finder でそれを見ながら
    // 探し直すことになり、権限を与えるという正しい復帰操作に辿り着けない。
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

    // **未対応が先、大きさが後。** 縮めても開けない形式に「大きすぎる」と
    // 言われても、利用者にできることが無い。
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

    // **中身を読む前に落とす。** `metadata` は既に取ってあるので、
    // 1バイトも読まずに済む。
    check_file_size(meta.len(), support.max_file_bytes, &path.to_string_lossy())?;

    // 数え上げも reader の生成もこの中（blocking プールの中）で終わらせること。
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

    /// `OpenedBook` は Debug ではないので `unwrap_err` が使えない。
    fn open_err(path: &str) -> BookError {
        let Err(err) = open_reader(&PathBuf::from(path), BookFormat::YaneuraouDb) else {
            panic!("失敗するはずのパスで開けてしまった: {path}");
        };
        err
    }

    /// 解決のあとに実体が消えた場合の経路。選ぶ時点で存在しないパスは、
    /// 呼び出し側の解決が先に弾く。
    #[test]
    fn reports_a_missing_file() {
        let err = open_err("/nonexistent/book.db");
        assert_eq!(err.code(), BookErrorCode::NotFound);
        assert_eq!(err.path(), Some("/nonexistent/book.db"));
    }

    /// まだ読めない形式に当たった利用者へ届く唯一の文面。種別だけを見るテストでは、
    /// 案内を空にしても緑のまま通る。
    ///
    /// **読める形式がある状態では「別のファイルを試しても同じ」ではない。**
    /// 次にやれること（どの形式なら開けるか）を、表にある形式の全部で出す。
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

    /// 中身が読めない `.db` は、形式が未対応なのではなくファイルが壊れている。
    /// `UnsupportedFormat` にすると「このアプリでは無理」と読まれ、取得し直すという
    /// 復帰操作に辿り着けない。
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

    /// 読める形式は、開いた時点で収録局面数まで確定していること。
    /// `BookState::register` は async ランタイム上で走るので、そこで数える形に
    /// 戻すと IO が async ワーカへ漏れる。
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
        // 読めない欄が無いので 0。**`None` にすると数えられない形式と区別が付かない**
        assert_eq!(opened.dropped_fields, Some(0));
        assert_eq!(opened.format, BookFormat::YaneuraouDb);
    }

    /// **読み飛ばした欄の数が `OpenedBook` まで運ばれること。**
    ///
    /// `parse` の戻り値だけを見るテストは、`YaneuraouDbReader` →
    /// `OpenedBook` → `BookInfo` の3ホップに触れない。
    /// 運搬を落とす変更（`Some(0)` 固定、`None` 固定）が緑で通る。
    #[test]
    fn dropped_fields_travel_with_the_opened_book() {
        let dir = test_support::dir::temp_dir("book-dropped-travel");
        let path = dir.join("broken.db");
        // 評価値と深さが数値でない。2つとも捨てる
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

    /// 上限を超えたら、1バイトも読まずに落とすこと。
    ///
    /// **種別を `InvalidContent` にしない。** 「壊れている」と読まれると、
    /// 取得し直すという効かない復帰操作へ誘導する。ファイルは正しく、
    /// 大きすぎるだけ。
    #[test]
    fn a_file_over_the_limit_is_refused() {
        let limit = db_limit();
        let Err(err) = check_file_size(limit + 1, Some(limit), "/books/huge.db") else {
            panic!("上限を超えたのに通してしまった");
        };

        assert_eq!(err.code(), BookErrorCode::TooLarge);
        assert_eq!(err.path(), Some("/books/huge.db"));
        // 上限がいくつかを伝えないと、どれくらい小さくすればよいか分からない
        assert!(err.message().contains("2.1GB"), "{}", err.message());
        assert!(err.message().contains("こと"), "{}", err.message());
        // **形式違いの可能性を先に置く。** この上限は `MAX_EXPANDED_BYTES` と違って
        // 「明らかに定跡でないものを1バイトも読まずに落とす」ための前段階で、
        // `.db` は SQLite でも使う拡張子。定跡と決めつけて案内すると、
        // データベースを選んだ人が小さい定跡を探しに行く
        assert!(
            err.message().contains("定跡ファイルでないかもしれない"),
            "{}",
            err.message()
        );
    }

    /// 上限ちょうどは通す。境界で1バイト間違えると、上限近くの定跡が開けなくなる。
    #[test]
    fn a_file_at_the_limit_is_accepted() {
        let limit = db_limit();
        assert!(check_file_size(limit, Some(limit), "/books/a.db").is_ok());
    }

    /// **`open_reader` を実際に通して、1バイトも読まないことを見る。**
    ///
    /// `check_file_size` を直接呼ぶテストだけだと、`open_reader` からその
    /// 呼び出しを消す変更が緑で通る。検査を形式の分岐より前へ出した意味が
    /// そこにあるので、呼び出し位置ごと固定する。
    ///
    /// sparse file なので費用は掛からない（実測で 0.3ms / ディスク 0 ブロック）。
    /// 中身は1バイトも書いていないため、**読みに行けば必ず `InvalidContent`**。
    /// つまりこのテストは「読まずに落ちた」ことまで見ている。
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

    /// **reader がまだ無い形式は、大きさより先に「対応していない」と言うこと。**
    /// 縮めても開けないので、大きさを言われても利用者にできることが無い。
    ///
    /// **`open_reader` を通して見る。** `support` に問い合わせるだけの形だと、
    /// その形式に reader を足した時点でテスト名だけが嘘になり、順序を守らない。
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

    /// **上限を置くなら現実的な値にすること。**
    ///
    /// `None`（上限を掛けない）は許す —— [`Support::max_file_bytes`] が
    /// `Option` なのは、on-the-fly で読む形式のために意図して残してある分岐で、
    /// ここで落とすと doc が許した設計を「書き忘れ」と読ませることになる。
    /// **書き忘れは元から起きない**（`Support` は構造体リテラルなので、
    /// フィールドを省くとコンパイルが止まる）。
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

    /// ディレクトリは存在するので NotFound ではない。「見つからない」と言われると
    /// 利用者は探し直してしまう。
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
