use crate::book::error::{truncate_path, BookError, BookErrorCode};
use crate::book::open::{open_at, validate_book_path};
use crate::book::session::BookSession;
use crate::book::session::BookState;
use crate::book::sfen::key::to_book_key;
use crate::book::sfen::key::BookKey;
use crate::book::types::{
    BookHandle, BookHandleInput, BookInfo, BookMove, LookupBookMovesInput, OpenBookInput,
    WalkBookLinesInput,
};
use crate::book::walk::{walk_lines, BookLine};
use std::sync::Arc;
use tauri::State;

/// 定跡を開いてハンドルを返す。
///
/// ファイルを読んで解析する処理なので、blocking プールへ逃がして
/// コマンドの async ランタイムを塞がないようにする。
///
/// 棋譜と違い、定跡はエンジン同梱のディレクトリや外付けドライブなど
/// プロジェクト root の外に置かれる。`file_system` の `validate_under_root` は
/// 当てられないので、パスに課す条件は `OpenBookInput::path` に書いた形だけになる。
///
/// 何をどの順に検査するかは `open` モジュールにある（ここへ写すと必ず片方が腐る）。
/// 全て通っても、その形式の reader を持っていなければ `UnsupportedFormat` になる。
#[tauri::command]
pub async fn open_book(
    state: State<'_, BookState>,
    input: OpenBookInput,
) -> Result<BookInfo, BookError> {
    logged("open_book", open_book_inner(&state, input).await)
}

async fn open_book_inner(state: &BookState, input: OpenBookInput) -> Result<BookInfo, BookError> {
    // 検査を通ってからログに書く。生のまま書くと、弾かれる入力であっても
    // その前にログ（200KB でローテート）を使い切られる。
    //
    // 長さの打ち切りは BookError の with_path が持っているが、ログは
    // BookError を通らないのでここで明示的に掛ける。
    let path = validate_book_path(&input.path)?;
    log::info!("[cmd] open_book path={}", truncate_path(&input.path));

    let opened = tauri::async_runtime::spawn_blocking(move || open_at(&path))
        .await
        .map_err(join_error(input.path, None))?;

    Ok(state.register(opened?))
}

/// 局面の候補手を引く。未収録なら空を返す。
#[tauri::command]
pub async fn lookup_book_moves(
    state: State<'_, BookState>,
    input: LookupBookMovesInput,
) -> Result<Vec<BookMove>, BookError> {
    logged("lookup_book_moves", lookup_inner(&state, input).await)
}

async fn lookup_inner(
    state: &BookState,
    input: LookupBookMovesInput,
) -> Result<Vec<BookMove>, BookError> {
    let (book, key) = resolve_lookup(state, &input)?;
    let path = book.info.path.clone();

    // on-the-fly の reader はここでファイルを読むので、in-memory でも blocking 扱いに揃える。
    tauri::async_runtime::spawn_blocking(move || book.reader.lookup(&key))
        .await
        .map_err(join_error(path, Some(input.handle)))?
}

/// 引く先と引くキーを揃える。
///
/// ハンドルを先に見る。ハンドルが閉じられていて SFEN も壊れている入力で
/// InvalidSfen だけを返すと、フロントは定跡が閉じられていることに気づけず、
/// 開き直す導線を出せない。
///
/// ただし `Arc` を取るのは最後。失敗しうる処理を跨いで持つと、その分岐で
/// 落ちた `Arc` が最後の参照だったときに reader の Drop が async ワーカで走る。
fn resolve_lookup(
    state: &BookState,
    input: &LookupBookMovesInput,
) -> Result<(Arc<BookSession>, BookKey), BookError> {
    state.info(input.handle)?;
    let key = to_book_key(&input.sfen)?;
    Ok((state.get(input.handle)?, key))
}

/// 候補手それぞれの先を、定跡が続くかぎり辿る。
///
/// 定跡ビューの「この先」列。**盤を持たないビューが、その手の先も定跡にあるかを
/// 出す唯一の手段**。
///
/// `lookup_book_moves` と分けてあるのは、辿るのが引くより桁違いに重いため ——
/// 候補 N 本ぶんの線をそれぞれ、`walk` の `MAX_WALK_PLIES` 手を上限に引く
/// （リンクにしない —— この関数は公開で、上限は非公開。上限そのものはあちらの doc）。
/// 現局面の候補手を出すだけなら払わせない。
#[tauri::command]
pub async fn walk_book_lines(
    state: State<'_, BookState>,
    input: WalkBookLinesInput,
) -> Result<Vec<BookLine>, BookError> {
    logged("walk_book_lines", walk_inner(&state, input).await)
}

async fn walk_inner(
    state: &BookState,
    input: WalkBookLinesInput,
) -> Result<Vec<BookLine>, BookError> {
    // **引くのと同じ `resolve_lookup` を通す。** ハンドルとキーの順序も、生の綴りを正規化するのも
    // ここだけが担う（`resolve_lookup` の doc）
    let (book, key) = resolve_lookup(state, &input.position)?;
    let handle = input.position.handle;
    let path = book.info.path.clone();

    tauri::async_runtime::spawn_blocking(move || walk_lines(&book, &key, &input.moves))
        .await
        .map_err(join_error(path, Some(handle)))?
}

/// 開いている定跡のメタ情報。
#[tauri::command]
pub fn get_book_info(
    state: State<'_, BookState>,
    input: BookHandleInput,
) -> Result<BookInfo, BookError> {
    logged("get_book_info", state.info(input.handle))
}

/// 開いている定跡を全て返す。
///
/// ハンドルはフロントの変数にしか無いので、webview が作り直されると閉じる術が
/// 無くなり、定跡ぶんのメモリがプロセス終了まで残る。起動時にここを引いて、
/// 自分が知らないハンドルを回収する。
#[tauri::command]
pub fn list_books(state: State<'_, BookState>) -> Vec<BookInfo> {
    state.list()
}

/// 開いている定跡を全て閉じる。
#[tauri::command]
pub async fn close_all_books(state: State<'_, BookState>) -> Result<usize, BookError> {
    let sessions = state.close_all();
    let closed = sessions.len();
    log::info!("[cmd] close_all_books closed={closed}");

    drop_in_background(sessions).await;

    Ok(closed)
}

/// 閉じる。ハンドルは以後 InvalidHandle になる。
///
/// 解放も blocking プールで行う。メモリに展開する reader では Drop が収録局面ぶんの
/// 解放になるので、async ランタイムのワーカで走らせると他のコマンドの応答が止まる。
#[tauri::command]
pub async fn close_book(
    state: State<'_, BookState>,
    input: BookHandleInput,
) -> Result<(), BookError> {
    log::info!("[cmd] close_book handle={}", input.handle);
    logged("close_book", close_book_inner(&state, input).await)
}

async fn close_book_inner(state: &BookState, input: BookHandleInput) -> Result<(), BookError> {
    let session = state.close(input.handle)?;
    drop_in_background(session).await;
    Ok(())
}

/// 定跡を blocking プールで捨てる。
///
/// ここへ来た時点でハンドルは既に map から外れているので、解放そのものが
/// 失敗しても呼び出し側にとっては閉じ終わっている。失敗として返すと、利用者は
/// 「閉じられなかった」と読んで再試行し、InvalidHandle で行き止まりになる。
async fn drop_in_background<T: Send + 'static>(value: T) {
    if let Err(err) = tauri::async_runtime::spawn_blocking(move || drop(value)).await {
        log::error!("[cmd] 定跡の解放が異常終了した: {err}");
    }
}

/// 失敗をログに残す。
///
/// 定跡が開けなかったという報告を受けたとき、権限なのか拡張子なのか壊れた
/// ファイルなのかをログから切り分けられるようにする。種別を持たせた設計は
/// フロントに届くだけでは足りない。
fn logged<T>(command: &str, result: Result<T, BookError>) -> Result<T, BookError> {
    if let Err(err) = &result {
        log::warn!("[cmd] {command} failed: {err}");
    }
    result
}

/// blocking プールへ投げた処理が panic などで落ちたときのフォールバック。
///
/// どの定跡で起きたかを必ず添える。複数開いていると、これが無いと利用者は
/// どのファイルの話なのか決められない。
fn join_error(
    path: impl Into<String>,
    handle: Option<BookHandle>,
) -> impl FnOnce(tauri::Error) -> BookError {
    move |err| {
        BookError::new(
            BookErrorCode::Unknown,
            unknown_message(&err.to_string(), recovery_for(handle)),
        )
        .with_path(path)
    }
}

/// `Unknown` のときに出す復帰操作。**呼び出し側に選ばせず、ハンドルの有無から引く。**
///
/// 2つの文言を定数で並べて呼び出し側に渡させると、open と lookup で取り違えても
/// 型は通り、テストも通る（この分岐は blocking プールの panic でしか踏まない）。
/// 違いは「その時点でハンドルがあるか」だけで、それは引数に既に現れている ——
/// open の途中で落ちた時点ではハンドルがまだ無いので、**open の呼び出し側の
/// スコープには `Some` に入れられるものが1つも無い**（`Some(0)` と書けば通るが、
/// 手元に無い値を作る形になる）。呼び出し側の対応そのものは
/// `tests/book_entry_shape.rs` が走査で固定する。
fn recovery_for(handle: Option<BookHandle>) -> &'static str {
    match handle {
        None => "もう一度開き直すこと",
        Some(_) => "この定跡を閉じてから開き直すこと",
    }
}

/// `Unknown` の文面。**組み立てだけを切り出す。**
///
/// `join_error` は `tauri::Error` を要求するのでテストから作れない ——
/// クロージャの中に文面を埋めると、**この分岐だけ誰も見ないまま残る。**
/// 原文を先に置いて復帰操作で終わるのは、表の不変条件3。
fn unknown_message(cause: &str, recovery: &str) -> String {
    format!("定跡の処理が異常終了した（{cause}）。{recovery}")
}

#[cfg(test)]
mod golden;

#[cfg(test)]
mod tests {

    /// **入口を実際に通す。**
    ///
    /// `#[tauri::command]` を付けた関数は `tauri::State` を要るが、中身の `*_inner` は
    /// `&BookState` を取るので `block_on` で呼べる。
    ///
    /// **ここで見えるのは戻り値だけ。** `spawn_blocking` を外しても
    /// 復帰案内を入れ替えても、開いて引いて閉じた結果は1文字も変わらない ——
    /// それらは `tests/book_entry_shape.rs` が走査で見ている。
    fn open(state: &BookState, path: &std::path::Path) -> Result<BookInfo, BookError> {
        tauri::async_runtime::block_on(open_book_inner(
            state,
            OpenBookInput {
                path: path.to_string_lossy().into_owned(),
            },
        ))
    }

    /// 開いて引いて閉じるまでが、入口を通して成立すること。
    ///
    /// 引いた結果を握り潰す変異（`resolve_lookup` の後で空を返す）はここで落ちる。
    ///
    /// **`register` と `close` の対応そのものは `session.rs` が見ている**
    /// （`closing_every_book_drops_every_reader` ほか）。ここだけが見るのは、
    /// `open_book_inner` が返した `BookInfo::handle` を `lookup_inner` と
    /// `close_book_inner` がそのまま受けること —— 入口が別の値を組み立てても
    /// `session.rs` は緑のまま通る。
    #[test]
    fn the_entry_opens_looks_up_and_closes() {
        let dir = test_support::dir::temp_dir("book-entry-round-trip");
        let path = dir.join("a.db");
        std::fs::write(
            &path,
            "#YANEURAOU-DB2016 1.00\nsfen lnsgkgsnl/1r5b1/ppppppppp/9/9/9/PPPPPPPPP/1B5R1/LNSGKGSNL b - 1\n7g7f none 50 32 1\n",
        )
        .expect("テスト用の定跡");

        let state = BookState::new();
        let info = open(&state, &path).expect("開けるはず");

        assert_eq!(info.position_count, Some(1));
        assert_eq!(info.dropped_fields, Some(0));
        assert_eq!(state.list().len(), 1);

        let moves = tauri::async_runtime::block_on(lookup_inner(
            &state,
            LookupBookMovesInput {
                handle: info.handle,
                sfen: "lnsgkgsnl/1r5b1/ppppppppp/9/9/9/PPPPPPPPP/1B5R1/LNSGKGSNL b - 1".to_string(),
            },
        ))
        .expect("引けるはず");
        assert_eq!(moves.len(), 1);

        tauri::async_runtime::block_on(close_book_inner(
            &state,
            BookHandleInput {
                handle: info.handle,
            },
        ))
        .expect("閉じられるはず");
        assert!(state.list().is_empty());

        let _ = std::fs::remove_dir_all(&dir);
    }

    /// **実ファイルを通して、定跡の線が辿れること。**
    ///
    /// `walk` のテストは reader を差し替えているので、**実物の `.db` から読んだ綴りと、
    /// 局面を進めて作り直した鍵が噛み合うかを見ていない。** 噛み合わないと
    /// 「この先」列は全部「行き止まり」になり、**エラーは出ない**
    /// （未収録の局面は空を返す約束なので、区別が付かない）。
    ///
    /// **途中に駒を取る手を置いてある。** 持駒の綴りは、局面を進めて作り直した側
    /// （`to_sfen_owned`）と定跡ファイルに書かれている側で並びが割れうる。
    /// 持駒の無い手順だけを辿っても、そこは1度も通らない。
    ///
    /// 4手ぶんの局面を書いてあるので、辿れれば 4 手。
    #[test]
    fn the_entry_walks_a_line_through_a_real_book() {
        let dir = test_support::dir::temp_dir("book-entry-walk");
        let path = dir.join("line.db");
        std::fs::write(
            &path,
            "#YANEURAOU-DB2016 1.00\n\
             sfen lnsgkgsnl/1r5b1/ppppppppp/9/9/9/PPPPPPPPP/1B5R1/LNSGKGSNL b - 1\n\
             7g7f none 50 32 1\n\
             sfen lnsgkgsnl/1r5b1/ppppppppp/9/9/2P6/PP1PPPPPP/1B5R1/LNSGKGSNL w - 2\n\
             3c3d none 40 32 1\n\
             sfen lnsgkgsnl/1r5b1/pppppp1pp/6p2/9/2P6/PP1PPPPPP/1B5R1/LNSGKGSNL b - 3\n\
             8h2b+ none 60 32 1\n\
             sfen lnsgkgsnl/1r5+B1/pppppp1pp/6p2/9/2P6/PP1PPPPPP/7R1/LNSGKGSNL w B 4\n\
             8c8d none 30 32 1\n",
        )
        .expect("テスト用の定跡");

        let state = BookState::new();
        let info = open(&state, &path).expect("開けるはず");

        let lines = tauri::async_runtime::block_on(walk_inner(
            &state,
            WalkBookLinesInput {
                position: LookupBookMovesInput {
                    handle: info.handle,
                    sfen: "lnsgkgsnl/1r5b1/ppppppppp/9/9/9/PPPPPPPPP/1B5R1/LNSGKGSNL b - 1"
                        .to_string(),
                },
                moves: vec!["7g7f".to_string()],
            },
        ))
        .expect("辿れるはず");

        assert_eq!(lines.len(), 1);
        assert_eq!(lines[0].usi_move, "7g7f");
        assert_eq!(
            lines[0].plies, 4,
            "実物の定跡を最後まで辿れていない（持駒の付いた局面で鍵が噛み合っていない可能性）"
        );

        drop(state.close(info.handle).expect("閉じられるはず"));
        let _ = std::fs::remove_dir_all(&dir);
    }

    /// **入口が失敗しても、ハンドルは登録されないこと。**
    ///
    /// いまの綴りでは `register` が `OpenedBook` を取るので、`?` を後ろへ回す
    /// 書き方は型が通らない。**この先そこを緩めたときに、half-open なハンドルが
    /// 残る形を止めるのはここだけ。**
    #[test]
    fn a_failed_open_registers_nothing() {
        let dir = test_support::dir::temp_dir("book-entry-failed-open");
        let path = dir.join("broken.db");
        std::fs::write(&path, b"not a book\n").expect("テスト用のファイル");

        let state = BookState::new();
        let Err(err) = open(&state, &path) else {
            panic!("定跡でない中身なのに開けてしまった");
        };

        assert_eq!(err.code(), BookErrorCode::InvalidContent);
        assert!(state.list().is_empty(), "失敗したのにハンドルが残っている");

        let _ = std::fs::remove_dir_all(&dir);
    }

    /// **ハンドルの有無で案内が分かれること。**
    ///
    /// 同じ文言に潰れると、まだ開いていない定跡に「閉じてから開き直す」と
    /// 案内する（従える操作が無い）か、開いたままの定跡に「開き直す」と案内して
    /// ハンドルを溜める。どちらも `Unknown` の分岐なので誰も踏まずに残る。
    #[test]
    fn the_recovery_depends_on_whether_a_handle_exists() {
        assert_ne!(recovery_for(None), recovery_for(Some(1)));
        // 閉じる案内が出せるのはハンドルがあるときだけ
        assert!(recovery_for(Some(1)).contains("閉じ"));
        assert!(!recovery_for(None).contains("閉じ"));
    }

    /// **`Unknown` の文面も次にやることで終わること。**
    ///
    /// `Unknown` は blocking プールの panic でしか出ない＝**再現の難しい失敗の
    /// 唯一の案内**なので、崩れても気づかれない。
    #[test]
    fn the_unknown_message_ends_with_something_the_user_can_do() {
        // **本物の文言を食う。** テストが自前のリテラルを書くと、
        // 呼び出し側の文言を内部語や英文に直しても緑のまま通る
        for handle in [None, Some(1)] {
            let message = unknown_message("join に失敗", recovery_for(handle));

            assert!(message.ends_with("こと"), "{message}");
            // 原文は残す。落とすとログから切り分けられなくなる
            assert!(message.contains("join に失敗"), "{message}");
        }
    }
    use super::*;
    use crate::book::reader::{BookReader, OpenedBook};
    use crate::book::types::BookFormat;
    use std::path::PathBuf;

    struct FakeReader;

    impl BookReader for FakeReader {
        fn lookup(&self, _key: &BookKey) -> Result<Vec<BookMove>, BookError> {
            Ok(Vec::new())
        }
    }

    fn opened(path: &str) -> OpenedBook {
        OpenedBook {
            path: PathBuf::from(path),
            format: BookFormat::YaneuraouDb,
            position_count: Some(0),
            dropped_fields: Some(0),
            reader: Box::new(FakeReader),
        }
    }

    fn lookup_input(handle: u64, sfen: &str) -> LookupBookMovesInput {
        LookupBookMovesInput {
            handle,
            sfen: sfen.to_string(),
        }
    }

    /// 両方が壊れている入力で SFEN の側だけを返すと、フロントは定跡が
    /// 閉じられていることに気づけない。
    #[test]
    fn reports_a_closed_handle_before_a_broken_position() {
        let state = BookState::new();
        let info = state.register(opened("/books/a.db"));
        drop(state.close(info.handle).unwrap());

        let err = resolve_lookup(&state, &lookup_input(info.handle, "壊れた局面")).unwrap_err();
        assert_eq!(err.code(), BookErrorCode::InvalidHandle);
    }

    /// 壊れた局面では `get` を呼ばないこと。
    ///
    /// 先に `Arc` を取る形に戻すと、その分岐で落ちた `Arc` が最後の参照だったときに
    /// reader の Drop が async ワーカで走る。返る種別は両方の順序で同じなので、
    /// 種別を見るテストではこの差を捕まえられない。
    #[test]
    fn a_broken_position_does_not_take_a_reference() {
        let state = BookState::new();
        let info = state.register(opened("/books/a.db"));

        let err = resolve_lookup(&state, &lookup_input(info.handle, "壊れた局面")).unwrap_err();

        assert_eq!(err.code(), BookErrorCode::InvalidSfen);
        assert_eq!(state.get_calls(), 0);
    }
}
