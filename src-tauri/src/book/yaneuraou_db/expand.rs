//! `.db` を開いて、oxshogi の読み手で展開する。
//!
//! **失敗の文面は今までと同じに保つ**（`docs/MIGRATION.md` の受け入れる違いの B4）。
//! oxshogi は行番号と理由を値で返すが、行の抜き書きは 64 字で、制御文字の見せ方も違う。
//! だから**行の失敗のときだけ、読み手を先頭へ戻してその行を読み直し**、引用はこちらの
//! [`excerpt`] で作る。局面の行なら、理由もこちらの検査（`to_book_key_in_file`）で作る。

use super::diagnose::{
    annotate_line, before_any_position, fewer_than_declared, invalid_content, line_too_long,
    not_a_move, not_utf8, too_large_to_expand, EMPTY_OF_POSITIONS,
};
use super::limits::{MAX_EXPANDED_BYTES, MAX_LINE_BYTES};
use crate::book::error::{excerpt, truncate_path, BookError, BookErrorCode};
use crate::book::sfen::key::to_book_key_in_file;
use crate::book::types::BookMove;
use oxshogi_book::{read_yaneuraou_db, Book, BookKey, DbLimits, ExpandedBook, InvalidDbLineError};
use std::io::{BufRead, Read, Seek, SeekFrom};
use std::path::Path;

/// `.db` の見出しの行の頭。本家は `#YANEURAOU-DB2016 1.00` と書く。
const HEADER_PREFIX: &str = "#YANEURAOU-DB";

/// メモリへ展開した `.db`。
pub(crate) struct YaneuraouDbReader {
    book: Book,
    dropped_fields: u64,
}

impl YaneuraouDbReader {
    pub(crate) fn position_count(&self) -> u64 {
        self.book.len() as u64
    }

    /// 読めずに捨てた欄の数（応手と、評価値・深さ・回数）
    pub(crate) fn dropped_fields(&self) -> u64 {
        self.dropped_fields
    }
}

impl crate::book::reader::BookReader for YaneuraouDbReader {
    fn lookup(&self, key: &BookKey) -> Result<Vec<BookMove>, BookError> {
        Ok(self
            .book
            .get(key)
            .map(|entry| entry.moves.iter().map(BookMove::from).collect())
            .unwrap_or_default())
    }
}

/// ファイルを開いて展開する。`size` は失敗の文面に出すファイルの大きさ。
pub(crate) fn load(path: &Path, size: u64) -> Result<YaneuraouDbReader, BookError> {
    let shown = path.to_string_lossy();

    let file = std::fs::File::open(path).map_err(|e| BookError::from_io(e, shown.clone()))?;
    let expanded = parse(std::io::BufReader::new(file), &shown, size)?;
    Ok(YaneuraouDbReader {
        dropped_fields: expanded.dropped_fields,
        book: expanded.book,
    })
}

fn parse<R: BufRead + Seek>(
    reader: R,
    path: &str,
    file_size: u64,
) -> Result<ExpandedBook, BookError> {
    parse_limited(reader, path, MAX_EXPANDED_BYTES, file_size)
}

/// 展開の上限を渡して読む。上限を小さくして失敗の文面を見るテストのために分けてある。
///
/// **読み手は先頭へ戻せること（`Seek`）。** 行の失敗の文面を作るとき、その行を読み直す。
fn parse_limited<R: BufRead + Seek>(
    mut reader: R,
    path: &str,
    max_bytes: u64,
    file_size: u64,
) -> Result<ExpandedBook, BookError> {
    let limits = DbLimits {
        max_line_bytes: MAX_LINE_BYTES,
        max_expanded_bytes: max_bytes,
    };
    let expanded = match read_yaneuraou_db(&mut reader, &limits) {
        Ok(expanded) => expanded,
        Err(err) => return Err(failure(err, &mut reader, path, file_size)),
    };

    // 捨てた欄があると、候補手の `None` の欄が「もともと無い」のか「読み損ねた」のか
    // 画面からは区別できない。数はフロントへも返すが、報告を受けたときにログでも追える
    if expanded.dropped_fields > 0 {
        log::warn!(
            "[book] 読めない欄を読み飛ばした path={} 欄={}",
            truncate_path(path),
            expanded.dropped_fields
        );
    }
    // 断らない（やねうら王は末尾の改行を求めない）。切れの判定にも使えないので、事実として残すだけ
    if !expanded.last_line_terminated {
        log::warn!(
            "[book] 定跡ファイルが改行で終わっていない path={} 局面数={}",
            truncate_path(path),
            expanded.book.len()
        );
    }

    Ok(expanded)
}

/// oxshogi の失敗を、今までの文面にする。
///
/// `BookError` と `InvalidDbLineError` は `#[non_exhaustive]` なので、oxshogi が理由を足すと
/// 最後の分岐へ入り、あちらの英語の文を括弧に入れて返す。
fn failure<R: BufRead + Seek>(
    err: oxshogi_book::BookError,
    reader: &mut R,
    path: &str,
    file_size: u64,
) -> BookError {
    match err {
        oxshogi_book::BookError::Io(err) => BookError::from_io(err, path),
        oxshogi_book::BookError::InvalidDbLine { line, reason } => {
            line_failure(line, reason, reader, path)
        }
        oxshogi_book::BookError::NoPositions => invalid_content(EMPTY_OF_POSITIONS, path),
        // 見出しも局面の行も無く `# NOE:` だけがあるファイルは「局面が1つも無い」にする。
        // oxshogi は申告との突き合わせを先に見るので、ここで見出しの有無を見る
        oxshogi_book::BookError::Truncated { read: 0, .. } if has_header(reader) == Some(false) => {
            invalid_content(EMPTY_OF_POSITIONS, path)
        }
        oxshogi_book::BookError::Truncated { declared, read } => {
            fewer_than_declared(declared, read, path)
        }
        oxshogi_book::BookError::TooLarge { read_bytes } => {
            too_large_to_expand(file_size, read_bytes, path)
        }
        other => unexpected(&other.to_string(), path),
    }
}

/// `line` 行目の失敗。引用の要る失敗は、その行を読み直して引用する。
///
/// 読み直せなければ（読み直す間にファイルが替わったなど）、oxshogi の抜き書きで代える。
fn line_failure<R: BufRead + Seek>(
    line: u64,
    reason: InvalidDbLineError,
    reader: &mut R,
    path: &str,
) -> BookError {
    match reason {
        InvalidDbLineError::TooLong => line_too_long(line, path),
        InvalidDbLineError::NotUtf8 => not_utf8(line, path),
        InvalidDbLineError::MoveBeforePosition(quoted) => {
            let text = reread(reader, line).unwrap_or(quoted);
            before_any_position(line, &text, true, path)
        }
        InvalidDbLineError::NotABookLine(quoted) => {
            let text = reread(reader, line).unwrap_or(quoted);
            before_any_position(line, &text, false, path)
        }
        // 引用するのは行ではなく、指し手の欄（行の先頭の1語。oxshogi が読む欄と同じ）
        InvalidDbLineError::NotAMove(quoted) => {
            let text = reread(reader, line);
            let token = text.as_deref().map_or(quoted.as_str(), |text| {
                text.split(' ').next().unwrap_or(text)
            });
            not_a_move(line, token, path)
        }
        InvalidDbLineError::InvalidPosition(reason) => {
            let checked = reread(reader, line).and_then(|text| {
                let position = text.strip_prefix("sfen ")?;
                to_book_key_in_file(position, path).err()
            });
            match checked {
                Some(err) => annotate_line(err, line),
                // こちらの検査は通るのに oxshogi が断った局面
                None => annotate_line(
                    BookError::new(
                        BookErrorCode::InvalidContent,
                        format!(
                            "定跡ファイルに読めない行がある（{}）。取得し直すか、別の定跡を開くこと",
                            excerpt(&reason.to_string())
                        ),
                    )
                    .with_path(path),
                    line,
                ),
            }
        }
        other => annotate_line(unexpected(&other.to_string(), path), line),
    }
}

/// 種類を知らない失敗。
fn unexpected(reason: &str, path: &str) -> BookError {
    invalid_content(
        &format!(
            "やねうら王テキスト定跡 (.db) として読めない（{}）。取得し直すか、別の定跡を開くこと",
            excerpt(reason)
        ),
        path,
    )
}

/// `number` 行目（1 から数える）を、読み手を先頭へ戻して読み直す。
///
/// 前後の空白と行末の改行を落とし、最初の行だけ BOM を落とす（oxshogi が行を見る形と同じ）。
/// **1行の確保は [`MAX_LINE_BYTES`] ずつで頭打ちにする。** 前に長い注記の行があっても、
/// 改行の無い 2 GiB の行を丸ごと読まない。引用する行そのものは上限より短い（長ければ
/// `TooLong` で、ここへ来ない）。
fn reread<R: BufRead + Seek>(reader: &mut R, number: u64) -> Option<String> {
    reader.seek(SeekFrom::Start(0)).ok()?;
    let mut raw = Vec::new();
    for _ in 1..=number {
        if !next_raw_line(reader, &mut raw).ok()? {
            return None;
        }
    }
    Some(line_text(&raw, number == 1))
}

/// 局面の行が1つも無いファイルに、見出しの行（`#YANEURAOU-DB`）があるか。読めなければ `None`。
fn has_header<R: BufRead + Seek>(reader: &mut R) -> Option<bool> {
    reader.seek(SeekFrom::Start(0)).ok()?;
    let mut raw = Vec::new();
    let mut first = true;
    while next_raw_line(reader, &mut raw).ok()? {
        if line_text(&raw, first).starts_with(HEADER_PREFIX) {
            return Some(true);
        }
        first = false;
    }
    Some(false)
}

/// 次の1行を `raw` に置く。改行を含み、長い行は先頭の `MAX_LINE_BYTES` バイトほどで打ち切る。
/// ファイルの終わりで何も読めなければ `false`。
///
/// 行の区切りは oxshogi の `.db` の読み手と同じ（`\n` だけで区切る）。
fn next_raw_line<R: BufRead>(reader: &mut R, raw: &mut Vec<u8>) -> std::io::Result<bool> {
    raw.clear();
    loop {
        let mut chunk = Vec::new();
        let read = reader
            .by_ref()
            .take(MAX_LINE_BYTES as u64 + 1)
            .read_until(b'\n', &mut chunk)?;
        if read == 0 {
            return Ok(!raw.is_empty());
        }
        if raw.len() <= MAX_LINE_BYTES {
            raw.extend_from_slice(&chunk);
        }
        if chunk.ends_with(b"\n") {
            return Ok(true);
        }
    }
}

/// 読んだ1行の、BOM（1行目だけ）と前後の空白・改行を落とした文字列。
fn line_text(raw: &[u8], first_line: bool) -> String {
    const BOM: &[u8] = &[0xEF, 0xBB, 0xBF];

    let raw = if first_line {
        raw.strip_prefix(BOM).unwrap_or(raw)
    } else {
        raw
    };
    String::from_utf8_lossy(raw).trim().to_string()
}

#[cfg(test)]
mod tests {
    //! 行の読み方・指し手の欄・重複・上限の見積もりは oxshogi-book のテストが見る。
    //! ここが見るのは、失敗の文面（行番号・引用・次にすること）と、読み直しで引く行。

    use super::*;
    use crate::book::error::format_size;
    use crate::book::yaneuraou_db::limits::MAX_FILE_BYTES;

    const HIRATE: &str = "lnsgkgsnl/1r5b1/ppppppppp/9/9/9/PPPPPPPPP/1B5R1/LNSGKGSNL b - 1";

    /// oxshogi-book が展開の見積もりに使う単価（`docs/MIGRATION.md` の定跡の対応 B15）。
    /// 上限ちょうどを狙うテストだけが使う
    const BYTES_PER_POSITION: u64 = 350;
    const BYTES_PER_MOVE: u64 = 160;

    fn parsed(text: &str) -> Result<ExpandedBook, BookError> {
        parse(
            std::io::Cursor::new(text.as_bytes()),
            "/books/a.db",
            text.len() as u64,
        )
    }

    /// 読み直しは、行番号の行を、oxshogi が見る形（前後の空白・改行・最初の行の BOM を落とす）で返す。
    ///
    /// **長い注記の後ろの行も同じ番号で引く。** 上限を超えた行を途中で切って次の行と数えると、
    /// 長い注記を持つ定跡でだけ、引用が1行ずれる。
    #[test]
    fn a_reread_line_is_the_line_with_that_number() {
        let long_note = format!("# {}", "x".repeat(MAX_LINE_BYTES * 3));
        let text = format!("\u{feff}  first \r\n{long_note}\nthird\n");
        let mut reader = std::io::Cursor::new(text.as_bytes());

        assert_eq!(reread(&mut reader, 1).as_deref(), Some("first"));
        assert_eq!(reread(&mut reader, 3).as_deref(), Some("third"));
        assert_eq!(reread(&mut reader, 4), None);
    }

    /// 壊れた行の位置が分からないと、100万行の定跡で利用者にも報告を受けた側にも
    /// 直しようが無い。同じファイルの他の失敗は行番号を出すので、片方だけ嘘をつかない。
    #[test]
    fn a_broken_line_carries_its_line_number() {
        let text = format!(
            "#YANEURAOU-DB2016 1.00\n\
             sfen {HIRATE}\n\
             7g7f 3c3d 50 32 1\n\
             sfen これは局面ではない\n"
        );
        let err = parsed(&text).unwrap_err();
        assert!(err.message().contains("4行目"), "{}", err.message());
    }

    /// 空行も行番号に数える。数えないと、先頭に空行を置いた定跡で診断が
    /// 存在しない位置を指す。
    #[test]
    fn blank_lines_are_counted_in_the_reported_line_number() {
        let err = parsed("\n\n これは定跡ではない\n").unwrap_err();
        assert!(err.message().contains("3行目"), "{}", err.message());
    }

    /// 引用は引用の予算で打ち切る。パス用の打ち切り（4096字）を使うと、
    /// 1行が上限いっぱいの定跡で、失敗1回がログの予算を食い潰す。
    ///
    /// **入力は行長の上限より短くすること。** 超えると読み手が行を読む所で
    /// 「長すぎる」に落ち、引用の経路を1バイトも通らない。落ちてくる文面は
    /// それでも短いので、長さだけを見る assert は素通りする。
    #[test]
    fn a_long_line_is_cut_to_the_excerpt_budget() {
        let err = parsed(&"x".repeat(3000)).unwrap_err();
        let message = err.message();

        assert!(
            message.contains('…'),
            "打ち切りの跡が無い（引用を通っていない）: {message}"
        );
        assert!(
            message.chars().count() < 300,
            "len={} message={message}",
            message.chars().count(),
        );
    }

    /// `sfen ` で始まらず注記でもない行は、すべて候補手として登録される。
    /// 検査しないと、ダウンロードが途中で切れて連結された HTML が
    /// `usi_move` としてフロントへ渡る（エラーは一切出ない）。
    #[test]
    fn text_that_is_not_a_move_is_rejected() {
        for garbage in [
            "ここに別のテキストが連結された",
            "<html><body>404 Not Found</body></html>",
            // 行長の上限より短くすること。超えると読み手が行を読む所で
            // 「長すぎる」に落ち、指し手として読む経路まで届かない。
            &"x".repeat(3000),
        ] {
            let text =
                format!("#YANEURAOU-DB2016 1.00\nsfen {HIRATE}\n7g7f 3c3d 50 32 1\n{garbage}\n");
            let err = parsed(&text).unwrap_err();
            assert_eq!(err.code(), BookErrorCode::InvalidContent, "{garbage:.20}");
            let message = err.message();
            assert!(message.contains("4行目"), "{message}");
            assert!(message.contains("指し手として読めない"), "{message}");
            // この文面の引用も予算で打ち切ること。長い綴りをそのまま載せると、
            // 失敗1回でログの予算を食い潰す
            assert!(message.chars().count() < 300, "{message:.120}");
        }
    }

    /// 途中で切れたファイルは、切れた先頭が正しい定跡と同じ形をしているので
    /// 行の形の検査では止まらない。申告する局面数と突き合わせて初めて止まる。
    #[test]
    fn a_truncated_file_is_caught_by_its_own_declared_count() {
        let text = format!(
            "#YANEURAOU-DB2016 1.00\n\
             # NOE:1250000\n\
             sfen {HIRATE}\n\
             7g7f 3c3d 50 32 1\n"
        );
        let err = parsed(&text).unwrap_err();

        assert_eq!(err.code(), BookErrorCode::InvalidContent);
        assert!(err.message().contains("1250000"), "{}", err.message());
        assert!(err.message().contains("取得し直す"), "{}", err.message());
    }

    /// **1局面だけ足りないファイルも拒否すること。**
    ///
    /// **境界が効く入力で見ること。** 極端な値（申告 125 万対 1局面）や一致
    /// ちょうどでは、`<` を `+ 1 <` へずらしても結果が変わらない。H4 は切れの
    /// 検出を単独で担う唯一の検査（H7 は改行の無い定跡を拒否できないので
    /// 使えない）なので、境界が1つずれると**最後の1局面だけ落ちたファイル**が
    /// 黙って開く。
    #[test]
    fn a_book_one_position_short_of_its_declared_count_is_rejected() {
        let text = format!("#YANEURAOU-DB2016 1.00\n# NOE:2\nsfen {HIRATE}\n7g7f 3c3d 50 32 1\n");
        let err = parsed(&text).unwrap_err();

        assert_eq!(err.code(), BookErrorCode::InvalidContent);
        let message = err.message();
        assert!(message.contains('2') && message.contains('1'), "{message}");
        assert!(message.contains("取得し直す"), "{message}");
    }

    /// 申告の無い定跡もある。そのときは「局面が1つも無い」を保険にする。
    ///
    /// **見出し1行だけのファイルは利用者が自分で作れる。** ShogiHome は空の定跡を
    /// この形で書き出す（`storeYaneuraOuBook`。指し手が0の項目は書かないので、
    /// 全ての指し手を消した定跡も同じ 23 バイトになる）。そこへ「取得し直す」と
    /// 案内すると、取得元が無いので実行できない。
    #[test]
    fn a_book_without_positions_does_not_tell_the_user_to_download_it_again() {
        let err = parsed("#YANEURAOU-DB2016 1.00\n").unwrap_err();
        assert_eq!(err.code(), BookErrorCode::InvalidContent);
        let message = err.message();
        assert!(message.contains("局面が1つも"), "{message}");
        assert!(!message.contains("取得し直す"), "{message}");
        assert!(message.ends_with("こと"), "{message}");
    }

    /// 表の (S0, E6) / (S0, E7)。局面より先に来た指し手は落ちる。
    ///
    /// **診断は見出しの有無で変えない。** 見出しは要求しないので、先頭の局面行を
    /// 失った切れかけの定跡は、見出しがあれば本体のループで、無ければ見出し探索の
    /// ループで同じ形に当たる。診断が割れると、利用者は同じ壊れ方に別の説明を受ける。
    #[test]
    fn a_line_before_any_position_reads_the_same_with_or_without_a_header() {
        for line in [
            "resign none 0 0 1",
            "7g7f 3c3d 50 32 1",
            // **指し手でない行も揃えること。** 見出しの有無で診断が割れると、
            // 同じ壊れ方に別の説明が出る
            "<!DOCTYPE html>",
            "これは定跡ではない",
        ] {
            let without = parsed(&format!("{line}\n")).unwrap_err();
            let with = parsed(&format!("#YANEURAOU-DB2016 1.00\n{line}\n")).unwrap_err();

            assert_eq!(without.code(), BookErrorCode::InvalidContent, "line={line}");
            // 違ってよいのは行番号だけ
            assert_eq!(
                without.message().replace("1行目", ""),
                with.message().replace("2行目", ""),
                "line={line}"
            );
        }
    }

    /// **見出しを探す間に読んだ行を、二重に数えないこと。**
    ///
    /// その行は本体のループへ持ち越すが、`index` は読んだ時点で既に進めてある。
    /// もう一度進めると、見出しの無い定跡でだけ行番号が1つずれる。100万行の
    /// 定跡で壊れた行の位置が1つずれると、利用者にも報告を受けた側にも
    /// 直しようが無い。
    #[test]
    fn the_line_carried_over_from_the_header_search_keeps_its_number() {
        let err = parsed("sfen これは局面ではない\n").unwrap_err();
        let message = err.message();

        assert!(message.contains("1行目"), "{message}");
    }

    /// **持ち越した行を、読んだ量から落とさないこと。**
    ///
    /// 上限に当たったときの文面はこの量だけを出す（`too_large_to_expand`）。
    /// 落とすと、見出しの無い定跡でだけ「この形の定跡なら N 程度まで」の N が
    /// 小さく出て、利用者は必要以上に削ることになる。
    ///
    /// 見出しの有無だけが違う2つを同じ上限で通し、文面が一致することで見る。
    /// **絶対値で書かない**（単価を直すたびに数字を直させることになる）。
    #[test]
    fn a_header_does_not_change_how_much_was_read() {
        let body = format!("sfen {HIRATE}\n7g7f\n2g2f\n3g3f\n");
        let over = BYTES_PER_POSITION + 3 * BYTES_PER_MOVE - 1;

        let without = parse_limited(
            std::io::Cursor::new(body.as_bytes()),
            "/books/a.db",
            over,
            body.len() as u64,
        )
        .expect_err("上限を超えている");

        let with = format!("#YANEURAOU-DB2016 1.00\n{body}");
        let with = parse_limited(
            std::io::Cursor::new(with.as_bytes()),
            "/books/a.db",
            over,
            body.len() as u64,
        )
        .expect_err("上限を超えている");

        assert_eq!(without.message(), with.message());
    }

    /// 表の (S0, E2)。見出しより前の `# NOE:` も申告値として覚える。
    ///
    /// **注記として読み飛ばすだけでは足りない。** `# NOE:` は注記の形をして
    /// いるので、注記の判定を先に見る順序へ変えると値を取り逃し、
    /// 切れの検出が黙って消える。読み飛ばしだけを見るテストでは、その入れ替えが
    /// 緑で通る。
    #[test]
    fn a_declared_count_before_the_header_still_catches_a_truncated_file() {
        let text = format!("# NOE:1250000\n#YANEURAOU-DB2016 1.00\nsfen {HIRATE}\n7g7f\n");
        let err = parsed(&text).unwrap_err();

        assert_eq!(err.code(), BookErrorCode::InvalidContent);
        assert!(
            err.message().contains("1250000"),
            "申告値を取り逃している: {}",
            err.message()
        );
    }

    /// 表の (S1, E6) / (S1, E7) / (S1, E8)。局面より先に来た行は落ちる。
    ///
    /// **説明は行の形で分ける。** 指し手なら「切れたファイル」、そうでなければ
    /// 「別の形式」。片方に寄せると、どちらかの利用者が事実でないことを言われる。
    /// **どちらにも引用を付ける**（行が見えないと何が起きたか確認できない）。
    #[test]
    fn a_line_before_the_first_position_is_explained_by_its_shape() {
        for (line, expected) in [
            ("7g7f none 50 32 1", "局面より先に指し手"),
            ("resign none 0 0 1", "局面より先に指し手"),
            ("ここに別のテキスト", "やねうら王テキスト定跡として読めない"),
            ("<!DOCTYPE html>", "やねうら王テキスト定跡として読めない"),
        ] {
            let text = format!("#YANEURAOU-DB2016 1.00\n{line}\n");
            let err = parsed(&text).unwrap_err();
            assert_eq!(err.code(), BookErrorCode::InvalidContent, "line={line}");
            let message = err.message();
            assert!(message.contains(expected), "line={line} message={message}");
            assert!(
                message.contains(line),
                "引用が無い: line={line} message={message}"
            );
        }
    }

    /// 表の (S2, E2)。局面より**後ろ**の `# NOE:` も申告値として覚える。
    ///
    /// **読み飛ばしだけを見るテストでは足りない。** 申告値が実数と一致する入力を
    /// 使うと、覚えても覚えなくても同じ結果になり、本体ループの分岐を丸ごと消しても
    /// 緑で通る。実数と食い違わせて、H4 が発火することで見る。
    #[test]
    fn a_declared_count_after_the_first_position_is_remembered() {
        let text = format!("#YANEURAOU-DB2016 1.00\nsfen {HIRATE}\n7g7f\n# NOE:1250000\n");
        let err = parsed(&text).unwrap_err();

        assert_eq!(err.code(), BookErrorCode::InvalidContent);
        assert!(
            err.message().contains("1250000"),
            "申告値を取り逃している: {}",
            err.message()
        );
    }

    /// 注記でない行が読めないときは落とす。**行番号を添える。**
    /// 100万行の定跡で「どこか」としか言われないと、利用者にも報告を受けた側にも
    /// 打つ手が無い。同じファイルの他の失敗は行番号を出すので、ここだけ揃えない
    /// 理由が無い。
    #[test]
    fn an_unreadable_byte_outside_a_note_is_reported_with_its_line_number() {
        let mut bytes =
            format!("#YANEURAOU-DB2016 1.00\nsfen {HIRATE}\n7g7f none 50 32 1\n").into_bytes();
        bytes.extend_from_slice(&[0x80, b'\n']);

        let err = parse(std::io::Cursor::new(bytes), "/books/a.db", 0).unwrap_err();
        assert_eq!(err.code(), BookErrorCode::InvalidContent);
        let message = err.message();
        assert!(message.contains("4行目"), "{message}");
        // **形式違いの可能性を伝えること。** これが無いと、`.bin` を `.db` に
        // 付け替えただけのファイルに「取得し直す」としか言えず、何度やっても
        // 直らない。行番号だけを見るテストではこの退行を止められない
        assert!(message.contains("別の形式"), "{message}");
        assert!(message.contains("こと"), "{message}");
    }

    /// **引用の中の不可視文字は見える形にすること。**
    ///
    /// 欄をタブで区切った定跡は、本家なら読める（`peek_text` は空白だけで割るので
    /// 1トークンとして読み進む）が、こちらは指し手として読めず**ファイル全体を
    /// 拒否する**。そのとき引用がタブのままだと、画面には
    /// `8c8d none 1 1 1` と出て**どこも壊れて見えない**。利用者は正しいファイルを
    /// 拒否されたと判断し、案内された「取得し直す」を何度も繰り返すことになる。
    #[test]
    fn an_invisible_character_in_the_excerpt_is_shown() {
        let text = format!("#YANEURAOU-DB2016 1.00\nsfen {HIRATE}\n8c8d\tnone\t1\t1\t1\n");
        let err = parsed(&text).unwrap_err();
        let message = err.message();

        assert!(message.contains("指し手として読めない"), "{message}");
        assert!(
            !message.contains('\t'),
            "タブがそのまま出ている（壊れて見えない）: {message}"
        );
        assert!(
            message.contains('\u{2423}'),
            "置き換えの跡が無い: {message}"
        );
    }

    /// **不変条件3。どの失敗も「次に何をすればよいか」で終わること。**
    ///
    /// 個々のテストは自分が見たい語しか assert しないので、復帰操作が消えても
    /// 大半は緑のまま通る。**分岐を1箇所に並べて、まとめて見る。**
    ///
    /// ここに並んでいない失敗の分岐を足したら、この一覧にも足すこと。
    #[test]
    fn every_failure_ends_with_something_the_user_can_do() {
        let long_move = "x".repeat(3000);
        let cases: [(&str, String); 7] = [
            ("空", String::new()),
            ("注記だけ", "# a\n".to_string()),
            ("定跡ではない", "これは定跡ではない\n".to_string()),
            ("局面より先に指し手", "7g7f 3c3d 50 32 1\n".to_string()),
            (
                "指し手として読めない",
                format!("sfen {HIRATE}\n{long_move}\n"),
            ),
            ("申告との不一致", format!("# NOE:2\nsfen {HIRATE}\n7g7f\n")),
            // `sfen ` 行が `BookKey` の検査に落ちる分岐。**ここだけ引用で
            // 終わっていた**（復帰操作を文の途中に置いていた）
            ("局面行が読めない", format!("sfen {HIRATE} moves 7g7f\n")),
        ];

        for (name, text) in cases {
            let err = parsed(&text).unwrap_err();
            let message = err.message();
            assert!(
                message.ends_with("こと"),
                "{name}: 次に何をすればよいかで終わっていない: {message}"
            );
        }
    }

    /// `# NOE:0` と書いたファイルで「0局面は成立しない」の保険を迂回しない。
    /// 申告の側にぶら下げると、31 バイトのファイルが成功する。
    #[test]
    fn a_declared_count_of_zero_does_not_bypass_the_empty_check() {
        let err = parsed("#YANEURAOU-DB2016 1.00\n# NOE:0\n").unwrap_err();
        assert_eq!(err.code(), BookErrorCode::InvalidContent);
        assert!(err.message().contains("局面が1つも"), "{}", err.message());
    }

    /// 切れの検出は申告との突き合わせだけが担う。**改行の有無で無効にしない。**
    /// `# NOE:` を1行足すだけで検出が消えると、手で編集して申告が古くなった
    /// 定跡のダウンロードが切れたときに、静かに「小さい定跡」として開く。
    #[test]
    fn a_declared_count_still_catches_a_truncated_file() {
        for tail in ["", "\n"] {
            let text = format!(
                "#YANEURAOU-DB2016 1.00\n# NOE:1250000\nsfen {HIRATE}\n7g7f none 50 32 1{tail}"
            );
            let err = parsed(&text).unwrap_err();
            assert_eq!(err.code(), BookErrorCode::InvalidContent, "tail={tail:?}");
            assert!(err.message().contains("1250000"), "{}", err.message());
        }
    }

    /// 1行ぶんの確保はどちらの上限にも入らない。改行を1つも含まないファイルは
    /// 行＝ファイル全体になり、実測で 2 GiB のファイルがピーク 4.32 GB。
    #[test]
    fn a_line_longer_than_the_limit_is_rejected() {
        let text = format!("#YANEURAOU-DB2016 1.00\n{}", "x".repeat(MAX_LINE_BYTES + 1));
        let err = parsed(&text).unwrap_err();

        assert_eq!(err.code(), BookErrorCode::InvalidContent);
        assert!(err.message().contains("長すぎる"), "{}", err.message());
        // 上限を伝えていること。`0.0MB` のような丸め方だと、どの行も超えるので
        // 文面が何も言っていない
        assert!(err.message().contains("4.1KB"), "{}", err.message());
        assert!(err.message().contains("こと"), "{}", err.message());
    }

    /// 展開の見積もりが上限を超えたら落とす。
    #[test]
    fn a_book_that_expands_past_the_limit_is_refused() {
        let text = format!("#YANEURAOU-DB2016 1.00\nsfen {HIRATE}\n7g7f\n2g2f\n3g3f\n");
        // 局面1 + 指し手3 のちょうど1バイト下
        let err = parse_limited(
            std::io::Cursor::new(text.as_bytes()),
            "/books/a.db",
            BYTES_PER_POSITION + 3 * BYTES_PER_MOVE - 1,
            text.len() as u64,
        )
        .expect_err("上限を超えている");

        assert_eq!(err.code(), BookErrorCode::TooLarge);
        assert!(err.message().contains("こと"), "{}", err.message());
    }

    /// 文面の数字が、そのファイルのどこまで読めたかを指していること。
    ///
    /// **展開の上限そのものを出してはいけない。** ファイルの上限
    /// （[`super::limits::MAX_FILE_BYTES`]）は展開の上限より小さいので、その2つを並べると
    /// 必ず「小さいファイルが大きい上限を超えた」と読める。利用者はアプリの
    /// 不具合だと判断するか、「上限まで余裕がある」と逆方向へ動く。
    ///
    /// テストも**本番と同じ向き**で組む。上限をファイルより小さくすると、
    /// この性質を構造的に踏めない。
    #[test]
    fn the_limit_message_names_how_far_it_got_not_the_limit() {
        let mut text = String::from("#YANEURAOU-DB2016 1.00\n");
        for rank in 0..9 {
            let run = |n: usize| if n == 0 { String::new() } else { n.to_string() };
            text.push_str(&format!(
                "sfen 4k4/9/9/9/9/9/9/9/{}K{} b - 1\n",
                run(rank),
                run(8 - rank)
            ));
        }

        // 本番と同じ向き: ファイルの大きさ < 展開の上限
        let err = parse_limited(
            std::io::Cursor::new(text.as_bytes()),
            "/books/a.db",
            // oxshogi は読んでいる局面も数えて上限を見る。1局面ぶん（350）より小さい上限だと
            // 1行目で止まり、読めた量が出ない。3局面目で止まる値にする
            1000,
            20_000_000,
        )
        .expect_err("上限を超えている");

        let message = err.message();
        // 表の H6 が結果欄に引用している綴り。文面を動かしたら表も一緒に落ちる
        assert!(message.contains("メモリに収まらない"), "{message}");
        assert!(
            message.contains("20.0MB"),
            "ファイルの大きさが無い: {message}"
        );
        // 渡した上限そのものを出していないこと。**実際に渡した値で見る。**
        // 渡した上限そのものを出していないことを見る。定数と突き合わせると、
        // 上限を小さくしたテストでは何も検出できない。
        assert!(
            !message.contains(&format_size(1000)),
            "上限を出している（本番ではファイルより大きいので矛盾して見える）: {message}"
        );
        // 読めた量が出ていること。0 のままだと「どこまで読めたか」を伝えていない
        assert!(!message.contains("0.0KB"), "読めた量が 0 のまま: {message}");
    }

    /// 局面行にも注記にもならない行を通すと、別形式のファイルが
    /// 「0局面の定跡」として開ける。空の定跡と区別が付かず、利用者は全ての局面が
    /// 未収録だと受け取る。
    #[test]
    fn rejects_a_file_that_is_not_a_yaneuraou_book() {
        let err = parsed("これは定跡ではない\n7g7f\n").unwrap_err();
        assert_eq!(err.code(), BookErrorCode::InvalidContent);
        assert_eq!(err.path(), Some("/books/a.db"));
        assert!(err.message().contains("こと"), "{}", err.message());
    }

    /// 局面が1つも無いファイルは、**中身の有無にかかわらず同じ文面**で落とす。
    ///
    /// 見出しは要求しないので、注記だけのファイルは見出し探索の側で終わる。
    /// そこで「空」と言うと、エディタで中身が見える利用者はアプリの不具合だと
    /// 判断する。
    #[test]
    fn a_file_without_positions_says_so_whether_or_not_it_is_empty() {
        for text in [
            // 本当に空
            "",
            // 注記だけ（見出し無し）
            "# a\n// b\n",
            // 見出しと注記だけ
            "#YANEURAOU-DB2016 1.00\n# a\n",
        ] {
            let err = parsed(text).unwrap_err();
            assert_eq!(err.code(), BookErrorCode::InvalidContent, "text={text:?}");
            let message = err.message();
            assert!(message.contains("局面が1つも"), "text={text:?} {message}");
            assert!(!message.contains("空"), "text={text:?} {message}");
        }
    }

    /// 局面の行が無く `# NOE:` があるファイルは、見出しの有無で文面が分かれること。
    ///
    /// 見出しがあれば本体が始まっているので、申告との不一致（切れている）。見出しが無ければ
    /// 本体が始まっていないので「局面が1つも無い」。oxshogi はどちらも申告との不一致を返す。
    /// BOM の後ろの見出しと、長い注記の後ろの見出しも見出しとして数える。
    #[test]
    fn a_declared_count_without_positions_depends_on_the_header() {
        let long_comment = format!("# {}\n", "x".repeat(MAX_LINE_BYTES * 2));
        for (text, truncated) in [
            ("# NOE:3\n".to_string(), false),
            ("# a\n# NOE:3\n// b\n".to_string(), false),
            ("#YANEURAOU-DB2016 1.00\n# NOE:3\n".to_string(), true),
            ("# NOE:3\n#YANEURAOU-DB2016 1.00\n".to_string(), true),
            (
                "\u{feff}#YANEURAOU-DB2016 1.00\r\n# NOE:3\r\n".to_string(),
                true,
            ),
            (
                format!("{long_comment}# NOE:3\n#YANEURAOU-DB2016 1.00"),
                true,
            ),
        ] {
            let message = parsed(&text).unwrap_err().message().to_string();
            if truncated {
                assert!(
                    message.contains("3 局面と書かれているが 0 局面"),
                    "text={text:.40?} {message}"
                );
            } else {
                assert!(
                    message.contains("局面が1つも"),
                    "text={text:.40?} {message}"
                );
            }
        }
    }

    /// 途中で切れたファイルは、局面より先に指し手が来る形になる。
    #[test]
    fn rejects_moves_before_any_position() {
        let err = parsed("#YANEURAOU-DB2016 1.00\n7g7f 3c3d 50 32 1\n").unwrap_err();
        assert_eq!(err.code(), BookErrorCode::InvalidContent);
        assert!(err.message().contains("2行目"), "{}", err.message());
    }

    /// 壊れた `sfen` 行は、利用者が渡した局面の誤りではなくファイルの破損。
    ///
    /// `InvalidSfen` にすると「盤面を操作し直せ」と案内することになり、
    /// 定跡のパスも付かないので、どのファイルを取得し直せばよいか分からない。
    #[test]
    fn a_broken_position_line_is_reported_as_broken_content() {
        let text = "#YANEURAOU-DB2016 1.00\nsfen これは局面ではない\n7g7f\n";
        let err = parsed(text).unwrap_err();

        assert_eq!(err.code(), BookErrorCode::InvalidContent);
        assert_eq!(err.path(), Some("/books/a.db"));
        assert!(
            err.message().contains("取得し直す"),
            "取得し直す導線が無い: {}",
            err.message()
        );
        assert!(
            !err.message().contains("盤面を操作し直"),
            "利用者の操作の誤りとして案内している: {}",
            err.message()
        );
    }

    /// 利用者が見比べる相手は Finder / エクスプローラのファイル情報で、そちらは
    /// 10 進。1024 で割った値に `MB` と書くと、同じファイルの数字が食い違う。
    ///
    /// 定数と突き合わせない。`format_size(MAX_FILE_BYTES)` と比べると、関数を
    /// 変えたときに両辺が同じだけ動いて、食い違いを見逃す。
    #[test]
    fn sizes_are_shown_in_the_same_unit_as_the_file_manager() {
        assert_eq!(format_size(1_000_000), "1.0MB");
        assert_eq!(format_size(493_157_464), "493.2MB");
        // 行長（4 KiB）からファイルの上限（2 GiB）まで同じ関数に通す。MB 固定だと
        // 4096 バイトが 0.0MB になり、上限を1つも伝えない文面になる。
        assert_eq!(format_size(4096), "4.1KB");
        assert_eq!(format_size(MAX_FILE_BYTES), "2.1GB");
    }
}
