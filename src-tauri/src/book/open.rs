//! 定跡を開くまでの検査。
//!
//! **検査の順序を語るのはここ1箇所。** パスの形 → 拡張子から形式 → 実体の解決 →
//! 指定と実体の形式の一致 → ファイルであること → reader を持っている形式か →
//! 形式ごとの大きさの上限 → 中身、の順に落ちる。後ろの4つの実装は
//! [`crate::book::formats::open_reader`] にある（`metadata` を1度しか取らないため）。
//! **未対応が大きさより前にある理由**は、そちらの `support` の分岐に書いてある。
//!
//! 最初の「パスの形」だけは [`validate_book_path`] という別の検査で、
//! 呼び出し側が先に通す。通した証拠が [`ValidatedBookPath`] で、[`open_at`] は
//! それしか受け取らないので、飛ばすとコンパイルが通らない。
//!
//! コマンド層から分けてあるのは、開く経路がコマンドだけとは限らないため。
//! 起動時に前回の定跡を開き直す、reader の結合テストを書く、といった呼び出し側が
//! `tauri::State` を経由せずにここへ来られる。
//!
//! パスと形式から決まる検査（綴り・実在・種別）を足すときはここに置く。
//! **ファイルの中身を読まないと決まらない検査は `formats` 側**（大きさの上限は
//! `check_file_size`、中身の検査は形式ごとの reader）。
//! 境目は「`metadata` より先か後か」。

use crate::book::error::{truncate_path, BookError, BookErrorCode};
use crate::book::formats::{open_reader, readable_format_names};
use crate::book::reader::OpenedBook;
use crate::book::types::BookFormat;
use ::fs::path::plain_spelling;
use std::path::{Path, PathBuf};

/// 定跡を開く。ファイルを読むので blocking プールから呼ぶこと。
///
/// 返すエラーの `path` は常に呼び出し側が渡した綴り。解決後のパスを載せると、
/// 利用者が一度も打っていないファイル名について「見つからない」「権限が無い」と
/// 言うことになり、選び直す先が分からなくなる。実体は message に添える。
pub(crate) fn open_at(path: &ValidatedBookPath) -> Result<OpenedBook, BookError> {
    let path = path.as_path();
    let (canonical, format) = resolve_book_path(path)?;

    // reader は実体のパスから作る。形式は解決の側で決めたものをそのまま渡す。
    // open_reader に決め直させると symlink をもう一度たどることになり、検査した
    // 先と実際に開くファイルが別物になりうる（その隙に張り替えられると
    // BookInfo.path() が旧い方を指す）。
    open_reader(&canonical, format).map_err(|err| requested_error(err, path, &canonical))
}

/// 実体のパスと、そこを開いてよい形式を決める。
///
/// 形式は利用者が指定した綴りから決める。symlink の指す先で判別すると、
/// `.db` を開いたつもりが黙って別形式として読まれる。一方 `BookInfo` に載るのは
/// 実体のパスなので、両者が食い違うと「.bin なのにやねうら王テキスト定跡」という
/// 値がフロントへ渡り、そのパスで開き直すと別形式の reader ができる。食い違うなら開かない。
fn resolve_book_path(path: &Path) -> Result<(PathBuf, BookFormat), BookError> {
    // 実在より先に形式を見る。canonicalize を先に呼ぶと、存在しない `.txt` に
    // UnknownExtension ではなく NotFound が返り、利用者は開けるはずの無い
    // ファイルを探し直すことになる。
    let requested = BookFormat::from_path(path).ok_or_else(|| unknown_extension(path))?;

    // 解決そのものが失敗したときは実体のパスが手に入らないが、リンク先の綴りは
    // 読める。外付けを外した symlink は「見つからない」だけだと Finder に見えている
    // ファイルを探し直すことになり、繋ぎ直すという唯一の復帰操作に辿り着けない。
    let canonical = std::fs::canonicalize(path)
        .map(|canonical| plain_spelling(&canonical).into_owned())
        .map_err(|e| {
            let err = BookError::from_io(e, path.to_string_lossy());
            match std::fs::read_link(path) {
                Ok(target) => annotate(err, "リンク先", &target),
                Err(_) => err,
            }
        })?;

    // リンク先の拡張子が判別できない場合も食い違いとして扱う。そのまま
    // UnknownExtension を返すと、利用者が選んでいないパスについて
    // 「拡張子から形式を判別できない」と言うことになる。
    let resolved = BookFormat::from_path(&canonical);
    if resolved != Some(requested) {
        let resolved_name = resolved.map_or("判別できない形式", BookFormat::display_name);
        return Err(BookError::new(
            BookErrorCode::InvalidPath,
            format!(
                "リンク先 {} の形式が指定と違う（指定 {} / 実体 {}）。{PATH_RECOVERY}",
                truncate_path(&canonical.to_string_lossy()),
                requested.display_name(),
                resolved_name
            ),
        )
        .with_path(path.to_string_lossy()));
    }

    Ok((canonical, requested))
}

/// 拡張子から形式を判別できないときの失敗。案内には、いま開ける形式だけを挙げる。
///
/// 判別できる形式を全部挙げると、まだ開けない形式（`.bin` など）を選び直させることになり、
/// 選んだ先で「まだ開けない」と言われる。開ける形式は `formats` の表から導く。
fn unknown_extension(path: &Path) -> BookError {
    BookError::new(
        BookErrorCode::UnknownExtension,
        format!(
            "拡張子から定跡の形式を判別できない。{}を選択し直すこと",
            readable_format_names()
        ),
    )
    .with_path(path.to_string_lossy())
}

/// 実体で起きた失敗を、利用者が渡した綴りの失敗として言い直す。
///
/// `path` を要求時の綴りに戻すだけだと、どのファイルを開こうとして失敗したのかが
/// フロントにもログにも残らない。symlink 越しに権限が無い場合、許可すべきファイル名が
/// どこにも現れなくなる。
fn requested_error(err: BookError, requested: &Path, canonical: &Path) -> BookError {
    let err = if requested == canonical {
        err
    } else {
        annotate(err, "実体", canonical)
    };

    err.with_path(requested.to_string_lossy())
}

/// message にパスの注記を**前置**する。`path` は触らない。
///
/// **後置しない。** 注記で終わると、その手前にある復帰操作を利用者が読み飛ばす ——
/// `sfen/key.rs` の `to_book_key_in_file` と `yaneuraou_db/diagnose.rs` の
/// `annotate_line` が
/// 同じ理由で前置にしてある。`open_at` は唯一の開く経路なので、ここを後置にすると
/// **開くときの失敗が全部**「…こと（実体 …）」になり、
/// 表の不変条件3（message は次にやることで終わる）が本番経路で成り立たなくなる。
///
/// **パスは必ずここで [`truncate_path`] を通す。** 呼び出し側が `format!` で組むと、
/// リンク先や実体に含まれる制御文字が素通りして、1回の `log!` が2行になる ——
/// [`BookError::with_path`] が `path` に対して掛けている打ち切りが、`message` 側だけ
/// 抜けている状態になる。第2引数を `&Path` に限っているのは、`&str` を取ると
/// 呼び出し側が組み立てた文字列を渡せてしまい、次に注記が増えたときに取り残すため。
fn annotate(err: BookError, label: &str, path: &Path) -> BookError {
    let annotated = BookError::new(
        err.code(),
        format!(
            "（{label} {}）{}",
            truncate_path(&path.to_string_lossy()),
            err.message()
        ),
    );
    match err.path() {
        Some(path) => annotated.with_path(path),
        None => annotated,
    }
}

/// 形を検査したパスと、その検査。
///
/// 内側のモジュールに入れるのは、タプル構造体のフィールドが**同じモジュールからは
/// 見える**ため。ここに置かないと `open.rs` のどこからでも `ValidatedBookPath(p)`
/// と書けてしまい、型は何も止めない。
mod validated {
    use super::{BookError, BookErrorCode};
    use std::path::{Path, PathBuf};

    /// パスが受け付けられないときに利用者へ出す復帰操作。
    ///
    /// 「絶対パスで渡すこと」のような理由は呼び出し側（フロント）に向けた言葉で、
    /// 画面の前に居る人には何をすればよいか分からない。操作に翻訳して添える。
    pub(super) const PATH_RECOVERY: &str = "定跡ファイルを選択し直すこと";

    /// 形の検査を通ったパス。[`validate_book_path`] 以外から作れない。
    ///
    /// 保証するのは3つだけ。**空でない / NUL を含まない / 絶対パス。**
    /// 実在は見ていない。長さの上限も掛けていない（深い階層に定跡を置く利用者を
    /// 弾かないため。長いパスの打ち切りは、エラーへ載せるときにだけ効く）。
    ///
    /// `open_at` の引数をこの型にすることで、「先に形を検査する」という呼び順を
    /// コメントではなくコンパイラが強制する。このモジュールは開く経路がコマンド
    /// だけとは限らないことを前提にしており（起動時の再オープン、reader の
    /// 結合テスト）、そういう呼び出し側はコマンド層の検査を通らずにここへ来る。
    #[derive(Debug)]
    pub(crate) struct ValidatedBookPath(PathBuf);

    impl ValidatedBookPath {
        pub(super) fn as_path(&self) -> &Path {
            &self.0
        }
    }

    /// フロントから来たパスの形を検査する。
    ///
    /// バンドルされた macOS アプリの CWD は `/` なので、相対パスは黙って解決に
    /// 失敗し、`BookInfo.path()` にもその相対文字列が残って UI に出しても意味を成さない。
    pub(crate) fn validate_book_path(raw: &str) -> Result<ValidatedBookPath, BookError> {
        let invalid = |reason: &str| {
            BookError::new(
                BookErrorCode::InvalidPath,
                format!("{reason}。{PATH_RECOVERY}"),
            )
            .with_path(raw)
        };

        // 空のパスは canonicalize が NotFound にする。「見つからない」と言われた
        // 利用者は探し直すが、探す対象が無い。
        if raw.trim().is_empty() {
            return Err(invalid("定跡のパスが空"));
        }

        // NUL 入りのパスは std が InvalidInput で弾く。素通しすると原因が Io に化けて、
        // 「パスの書き間違い」という復帰導線を出せなくなる。
        if raw.contains('\0') {
            return Err(invalid("定跡のパスに NUL が含まれている"));
        }

        let path = PathBuf::from(raw);
        if !path.is_absolute() {
            return Err(invalid("定跡のパスは絶対パスで渡すこと"));
        }

        Ok(ValidatedBookPath(path))
    }
}

use validated::PATH_RECOVERY;
pub(crate) use validated::{validate_book_path, ValidatedBookPath};

#[cfg(test)]
mod tests {

    /// **開く経路を通っても、message は次にやることで終わること。**
    ///
    /// `every_code_ends_with_something_the_user_can_do` は `open_reader` と
    /// `validate_book_path` を直接叩くので、**`open_at` の注記を1度も通らない。**
    /// ここが唯一の開く経路なので、注記を後置にすると開くときの失敗が全部
    /// 「…こと（実体 …）」になる。
    ///
    /// **symlink は自分で張る。** 一時ディレクトリが symlink かどうかは環境で違い
    /// （macOS の `/var` は symlink、Linux の `/tmp` は実ディレクトリ）、
    /// 環境任せにすると**分岐に入らないまま緑になる**。
    /// 入ったことを `starts_with` で固定する —— 前提が崩れたら黙って素通りせず落ちる。
    #[cfg(unix)]
    #[test]
    fn a_failure_from_open_at_still_ends_with_an_action() {
        let dir = test_support::dir::temp_dir("book-open-at-ends");

        // 中身が定跡でない `.db` を、symlink 越しに開く。
        // 要求の綴りと実体が食い違うので注記の分岐に入る
        let target = dir.join("target.db");
        let link = dir.join("link.db");
        std::fs::write(&target, b"not a book\n").expect("テスト用のファイル");
        std::os::unix::fs::symlink(&target, &link).expect("symlink を作れない");

        let validated = validate_book_path(&link.to_string_lossy()).expect("形は成立しているはず");
        let Err(err) = open_at(&validated) else {
            panic!("定跡でない中身なのに開けてしまった");
        };

        // 分岐に入ったこと自体を固定する
        assert!(
            err.message().starts_with("（実体"),
            "注記の分岐を通っていない: {}",
            err.message()
        );
        assert!(
            err.message().ends_with("こと"),
            "注記が後置されている: {}",
            err.message()
        );

        let _ = std::fs::remove_dir_all(&dir);
    }
    use super::*;
    use crate::book::error::MAX_PATH_CHARS;

    /// 開いてから引くまでを、実物と同じ形の定跡ファイルで通す。
    ///
    /// 各レイヤの unit test は自分の担当だけを見るので、**繋ぎ目がずれても全部緑のまま
    /// 通る。** ここだけが「開いて引ける」を言える。
    #[test]
    fn opens_a_book_and_finds_the_opening_moves() {
        use crate::book::sfen::key::to_book_key;

        let dir = test_support::dir::temp_dir("book-end-to-end");
        let file = dir.join("standard.db");
        std::fs::write(
            &file,
            "#YANEURAOU-DB2016 1.00\n\
             # NOE:1\n\
             sfen lnsgkgsnl/1r5b1/ppppppppp/9/9/9/PPPPPPPPP/1B5R1/LNSGKGSNL b - 1\n\
             7g7f 3c3d 50 32 1234\n\
             2g2f 8c8d -10 32 567\n",
        )
        .expect("テスト用のファイルを書けない");

        let result = open_at(&validated(&file));
        let _ = std::fs::remove_dir_all(&dir);

        let opened = result.expect("開けるはず");
        assert_eq!(opened.format, BookFormat::YaneuraouDb);
        assert_eq!(opened.position_count, Some(1));

        // フロントが渡す綴り（前置き付き・手数違い）でも当たること
        let key = to_book_key(
            "position sfen lnsgkgsnl/1r5b1/ppppppppp/9/9/9/PPPPPPPPP/1B5R1/LNSGKGSNL b - 7",
        )
        .expect("正当な局面");
        let moves = opened.reader.lookup(&key).expect("引けるはず");

        let usi: Vec<&str> = moves.iter().map(|m| m.usi_move.as_str()).collect();
        assert_eq!(usi, ["7g7f", "2g2f"]);
        assert_eq!(moves[0].ponder.as_deref(), Some("3c3d"));
    }

    /// テストからも本番と同じ検査を通す。`open_at` は形を検査したパスしか
    /// 受け取らないので、ここを迂回する道はテストにも無い。
    fn validated(path: &Path) -> ValidatedBookPath {
        validate_book_path(&path.to_string_lossy()).expect("テスト用のパスは絶対パス")
    }

    /// 実体のパスを渡したら、失敗の文に「実体」を添えない。
    ///
    /// Windows の `canonicalize` は `\\?\C:\…` を返すので、外さないと要求と実体が必ず食い違い、
    /// どの失敗にも同じパスの `\\?\` 付きが添えられる。Unix では一時フォルダを解いてから渡すので
    /// いつも通る。**直したことを固定するのは Windows の CI だけ**（名前の `windows` で選ばれる）
    #[test]
    fn a_book_opened_by_its_real_path_gets_no_resolved_note_on_windows() {
        let made = test_support::dir::temp_dir("book-real-path");
        let dir = plain_spelling(&std::fs::canonicalize(&made).expect("解ける")).into_owned();
        let book = dir.join("not-a-book.db");
        std::fs::write(&book, b"not a book\n").expect("テスト用のファイルを作れない");

        let Err(err) = open_at(&validated(&book)) else {
            panic!("定跡でない中身なのに開けてしまった");
        };
        let _ = std::fs::remove_dir_all(&made);

        assert!(!err.message().contains("（実体"), "{}", err.message());
    }

    /// symlink を張ったディレクトリを作る。返り値は (dir, 実体, リンク)。
    ///
    /// symlink を作れるのが unix だけなので、これを使うテストも unix でだけ走る。
    /// 形式の食い違い検査自体は Windows でも本番経路として動くが、**検証していない。**
    #[cfg(unix)]
    fn linked(name: &str, target_ext: &str, link_ext: &str) -> (PathBuf, PathBuf, PathBuf) {
        let dir = test_support::dir::temp_dir(&format!("book-{name}"));

        let target = dir.join(format!("target{target_ext}"));
        let link = dir.join(format!("link{link_ext}"));
        std::fs::write(&target, b"").expect("テスト用のファイルを作れない");
        std::os::unix::fs::symlink(&target, &link).expect("symlink を作れない");

        (dir, target, link)
    }

    /// リンク先の拡張子が違うと、BookInfo の path と format が別のファイルを
    /// 指す値になる。開かせない。
    #[test]
    #[cfg(unix)]
    fn rejects_a_link_that_points_at_another_format() {
        let (dir, _target, link) = linked("mismatch", ".bin", ".db");
        let result = open_at(&validated(&link)).err().map(|err| err.code());
        let _ = std::fs::remove_dir_all(&dir);

        assert_eq!(result, Some(BookErrorCode::InvalidPath));
    }

    /// 拡張子が分からないときは、開ける形式だけを案内する。まだ開けない形式を挙げると、
    /// 選び直した先で「まだ開けない」と言われる。実在より先に見る（存在しないパスでも同じ種別）
    #[test]
    fn an_unknown_extension_names_only_the_formats_that_open() {
        let Err(err) = open_at(&validated(Path::new("/nonexistent/book.txt"))) else {
            panic!("拡張子の分からないファイルを開けてしまった");
        };

        assert_eq!(err.code(), BookErrorCode::UnknownExtension);
        assert_eq!(err.path(), Some("/nonexistent/book.txt"));
        assert!(
            err.message().contains(&readable_format_names()),
            "{}",
            err.message()
        );
        for unreadable in [BookFormat::AperyBin, BookFormat::ShogiGuiSbk] {
            assert!(
                !err.message().contains(unreadable.display_name()),
                "まだ開けない {unreadable:?} を勧めている: {}",
                err.message()
            );
        }
    }

    /// リンク先の拡張子が判別できない場合も、形式の食い違いとして扱う。
    #[test]
    #[cfg(unix)]
    fn rejects_a_link_whose_target_extension_is_unknown() {
        let (dir, _target, link) = linked("unknown", "", ".db");
        let result = open_at(&validated(&link)).err().map(|err| err.code());
        let _ = std::fs::remove_dir_all(&dir);

        assert_eq!(result, Some(BookErrorCode::InvalidPath));
    }

    /// 同じ形式を指す symlink は、形式の食い違いでは弾かない。
    #[test]
    #[cfg(unix)]
    fn a_link_to_the_same_format_passes_the_format_check() {
        let (dir, _target, link) = linked("same", ".db", ".db");
        let result = open_at(&validated(&link)).err().map(|err| err.code());
        let _ = std::fs::remove_dir_all(&dir);

        assert_ne!(result, Some(BookErrorCode::InvalidPath));
    }

    /// エラーに載るのは常に呼び出し側が渡した綴り。解決後のパスを載せると、
    /// 利用者が一度も打っていないファイル名について答えることになる。
    #[test]
    #[cfg(unix)]
    fn errors_report_the_requested_spelling_not_the_resolved_one() {
        let (dir, target, link) = linked("path", ".db", ".db");
        let mismatch = linked("path-mismatch", ".bin", ".db");

        // reader 由来（空のファイルなので `InvalidContent`）と
        // 食い違い由来（`InvalidPath`）の両方
        let from_reader = open_at(&validated(&link))
            .err()
            .and_then(|err| err.path().map(str::to_owned));
        let from_mismatch = open_at(&validated(&mismatch.2))
            .err()
            .and_then(|err| err.path().map(str::to_owned));

        let _ = std::fs::remove_dir_all(&dir);
        let _ = std::fs::remove_dir_all(&mismatch.0);

        assert_eq!(
            from_reader.as_deref(),
            Some(link.to_string_lossy().as_ref())
        );
        assert_ne!(
            from_reader.as_deref(),
            Some(target.to_string_lossy().as_ref())
        );
        assert_eq!(
            from_mismatch.as_deref(),
            Some(mismatch.2.to_string_lossy().as_ref())
        );
    }

    fn some_error() -> BookError {
        BookError::new(BookErrorCode::NotFound, "定跡ファイルが見つからない")
    }

    /// path を要求時の綴りに戻すだけだと、どのファイルを開こうとして失敗したのかが
    /// フロントにもログにも残らない。symlink 越しに権限が無いとき、許可すべき
    /// ファイル名がどこにも出なくなる。
    #[test]
    fn adds_the_resolved_path_when_it_differs_from_the_requested_one() {
        let err = requested_error(
            some_error(),
            &PathBuf::from("/books/link.db"),
            &PathBuf::from("/vol/ext/target.db"),
        );

        assert!(
            err.message().contains("/vol/ext/target.db"),
            "message={}",
            err.message()
        );
        assert_eq!(err.path(), Some("/books/link.db"));
    }

    #[test]
    fn does_not_repeat_the_path_when_the_request_is_already_resolved() {
        let path = PathBuf::from("/books/a.db");
        let err = requested_error(some_error(), &path, &path);

        assert_eq!(err.message(), some_error().message());
        assert_eq!(err.path(), Some("/books/a.db"));
    }

    /// 解決自体が失敗する分岐。実体は取れないが、リンク先の綴りは読める。
    /// ここを落とすと、外付けを外した定跡が「見つからない」だけになる。
    #[test]
    #[cfg(unix)]
    fn reports_the_link_target_when_it_cannot_be_resolved() {
        let dir = test_support::dir::temp_dir("book-dangling");

        let missing = dir.join("gone.db");
        let link = dir.join("link.db");
        std::os::unix::fs::symlink(&missing, &link).expect("symlink を作れない");

        let err = open_at(&validated(&link)).err();
        let _ = std::fs::remove_dir_all(&dir);

        let err = err.expect("リンク先が無いので必ず失敗する");
        assert_eq!(err.code(), BookErrorCode::NotFound);
        assert!(
            err.message().contains(missing.to_string_lossy().as_ref()),
            "message={}",
            err.message()
        );
        assert_eq!(err.path(), Some(link.to_string_lossy().as_ref()));
    }

    #[test]
    fn accepts_an_absolute_path() {
        let path = validate_book_path("/books/standard.db").unwrap();
        assert_eq!(path.as_path(), Path::new("/books/standard.db"));
    }

    #[test]
    fn rejects_a_path_that_cannot_point_at_a_file() {
        for raw in ["", "   ", "books/standard.db", "./standard.db"] {
            let err = validate_book_path(raw).unwrap_err();
            assert_eq!(err.code(), BookErrorCode::InvalidPath, "raw={raw:?}");
        }
    }

    /// **NUL を含むパスは、開こうとする前に断る。**
    ///
    /// 素通しすると `Io` に化けて「定跡を取得し直すこと」と案内される ——
    /// 何度取得し直しても直らない。
    ///
    /// **絶対パスで当てる。** 相対パスだと `is_absolute` の分岐が先に落として、
    /// この検査を1度も踏まない。
    #[test]
    fn rejects_a_path_with_a_nul_byte() {
        let err = validate_book_path("/books/a\0b.db").unwrap_err();
        assert_eq!(err.code(), BookErrorCode::InvalidPath);
        assert!(err.message().contains("NUL"), "message={}", err.message());
    }

    /// 載る path は利用者が渡した綴りそのもの。選び直す先が分からなくなるので、
    /// 解決後のパスに差し替えない。
    #[test]
    fn the_error_carries_the_spelling_the_caller_passed() {
        let err = validate_book_path("books/standard.db").unwrap_err();
        assert_eq!(err.path(), Some("books/standard.db"));
    }

    /// パスの検査は空 / NUL / 絶対パスしか見ないので、改行を含むパスは
    /// **通る**（`/a\nb.db` は絶対パス）。そのままログへ載せると1回の log! が
    /// 2行になり、後ろの行が本物のコマンドログと見分けが付かない。
    #[test]
    fn control_characters_cannot_forge_a_log_line() {
        let forged = "/books/a.db\n[cmd] open_book path=/etc/passwd";
        assert!(
            validate_book_path(forged).is_ok(),
            "改行入りのパスは形の検査では弾かれない。だから載せる側で潰す"
        );

        let rendered = crate::book::error::truncate_path(forged);
        assert!(!rendered.contains('\n'), "rendered={rendered}");
        assert!(
            rendered.contains("[cmd] open_book path=/etc/passwd"),
            "中身まで消す必要は無い: {rendered}"
        );
    }

    /// 上のテストは呼び出し側が渡した綴りしか見ない。**リンク先と実体のパスは
    /// 利用者が打っていない**ので同じ [`truncate_path`] を通る保証が別に要る —— 通らないと、
    /// 攻撃者がファイル名を作れる場所（共有ディレクトリ、展開したアーカイブ）に
    /// 改行入りの symlink を置くだけでログを1行足せる。
    #[test]
    #[cfg(unix)]
    fn a_link_target_cannot_forge_a_log_line() {
        let dir = test_support::dir::temp_dir("book-forge");
        std::fs::create_dir_all(&dir).expect("テスト用のディレクトリを作れない");
        let link = dir.join("link.db");
        let target = dir.join("gone\n[cmd] open_book path=/etc/passwd.db");
        std::os::unix::fs::symlink(&target, &link).expect("symlink を作れない");

        let message = open_at(&validated(&link))
            .err()
            .map(|err| err.message().to_owned());

        let _ = std::fs::remove_dir_all(&dir);

        let message = message.expect("解決できない symlink は失敗するはず");
        assert!(
            !message.contains('\n'),
            "リンク先の改行が message へ素通りしている: {message}"
        );
        assert!(
            message.contains("リンク先"),
            "リンク先の注記そのものが消えている: {message}"
        );
    }

    /// 「絶対パスで渡すこと」は呼び出し側に向けた言葉で、画面の前に居る人には
    /// 次の操作が無い。種別だけを見る上のテストは、案内を消しても緑のまま通る。
    #[test]
    fn a_rejected_path_tells_the_user_what_to_do_next() {
        for raw in ["", "   ", "books/standard.db"] {
            let err = validate_book_path(raw).unwrap_err();
            // 定数と突き合わせない。`contains(PATH_RECOVERY)` は案内を空にすると
            // 常に真になり、案内が消えたことをこのテストが見逃す。
            assert!(
                err.message().contains("選択し直すこと"),
                "raw={raw:?} message={}",
                err.message()
            );
        }
    }

    /// 長いパスは弾かずに、エラーへ載せるときだけ打ち切る。
    /// 弾くと、深い階層に定跡を置いている利用者が行き止まりになる。
    #[test]
    fn an_over_long_path_is_truncated_in_the_error_but_not_rejected() {
        let long = format!("/{}", "a".repeat(MAX_PATH_CHARS));
        assert!(
            validate_book_path(&long).is_ok(),
            "長さだけを理由に弾いている"
        );

        // 弾かれる理由が別にある場合、載る path は打ち切られている
        let relative = "a".repeat(MAX_PATH_CHARS + 10);
        let err = validate_book_path(&relative).unwrap_err();
        assert_truncated_path(&err);
    }

    /// 検査を通った長いパスも、下流の失敗で載るときには打ち切られていること。
    ///
    /// `validate_book_path` は長さで弾かないので、**検査を通る長いパスは
    /// `open_at` 以降の全ての経路へ生のまま流れる**。`validate_book_path` だけを
    /// 見るテストでは、この経路を1つも踏まない。
    #[test]
    fn an_over_long_path_that_passes_validation_is_truncated_downstream() {
        // 実在しないので canonicalize が必ず失敗する
        let long = format!("/{}.db", "a".repeat(MAX_PATH_CHARS));
        let err = open_at(&validated(Path::new(&long)))
            .err()
            .expect("開けるはずがない");

        assert_truncated_path(&err);
    }

    fn assert_truncated_path(err: &BookError) {
        let path = err.path().expect("path が載っていない");
        assert_eq!(path.chars().count(), MAX_PATH_CHARS + 1, "…のぶんだけ長い");
        assert!(path.ends_with('…'), "切れたことが分からない");
    }
}
