//! 候補手の先を、定跡が続くかぎり辿る。
//!
//! 定跡ビューは盤を持たない。「その手を指した先も定跡にあるか」を
//! 出す手段が列しか無いので、**どこまで続くかを数える**のがこのレイヤの仕事。
//!
//! **フロントで辿らせない。** 1手進めるたびに `lookup_book_moves` を呼ぶ形にすると、
//! 候補 N 本 × 深さのぶんだけ IPC を往復する。局面を進めるたびに全部やり直すので、
//! 盤の操作が定跡の深さに比例して重くなる。
//!
//! 辿るのは `oxshogi_book::walk`（局面を進め、指せない手で止め、上限の 64 手で止める）。
//! ここが持つのは、開いた定跡をあちらの読み手の形に包むこと、フロントへ渡す型への写し、ログ。

use crate::book::error::{excerpt, truncate_path, BookError, BookErrorCode};
use crate::book::reader::BookReader;
use crate::book::session::BookSession;
use oxshogi_book::{BookEntry, BookKey};
use serde::Serialize;

/// 候補手1本を辿った結果。
#[derive(Serialize, Debug, Clone, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct BookLine {
    /// 辿り始めた手。**入力の綴りをそのまま返す。**
    ///
    /// 並びだけで突き合わせさせない —— 呼び出し側が候補手の一覧を並べ替えた後に
    /// 添字で引くと、黙って別の手の長さを出す
    pub usi_move: String,
    /// 定跡に沿って進めた手数。**辿り始めた手を含む。**
    ///
    /// `1` は「その手は指せたが、指した先は定跡に無い」＝行き止まり。
    /// `0` は辿り始めた手すら局面に当てられなかったとき（[`BookWalkStop::BrokenMove`]）
    pub plies: u32,
    pub stopped: BookWalkStop,
}

/// 辿るのをやめた理由。
#[derive(Serialize, Debug, Clone, Copy, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub enum BookWalkStop {
    /// 進めた先が定跡に無かった。**これが普通の終わり方**
    OutOfBook,
    /// 上限の手数（`oxshogi_book::walk` の doc）に当たった。**まだ続いている可能性がある**
    DepthCap,
    /// 定跡に書かれている手が、その局面で指せなかった（反則の手を含む）。
    ///
    /// 定跡ファイルの破損か、別の初期配置に向けて作られた定跡を開いている。
    /// **失敗にして全体を止めない** —— 1本の線が壊れているだけで、
    /// 他の候補手は読めることのほうが多い
    BrokenMove,
}

/// 候補手それぞれの先を辿る。**返る並びは `moves` と同じ。**
///
/// `start` は辿り始める局面。`moves` はその局面の候補手で、
/// [`crate::book::commands::lookup_book_moves`] が返したものを渡すことを想定している
/// （ここでは検査しない。定跡に無い手を渡せば 1 手で切れるだけ）。
///
/// **受けるのは生の SFEN ではなく [`BookKey`]。** 綴りを正規化するのは
/// コマンド境界（`resolve_lookup`）の仕事で、`lookup_book_moves` と同じ検査を
/// 通った後のものだけがここへ来る。
pub(crate) fn walk_lines(
    book: &BookSession,
    start: &BookKey,
    moves: &[String],
) -> Result<Vec<BookLine>, BookError> {
    let mut shared = SharedReader {
        reader: book.reader.as_ref(),
        failure: None,
    };
    let mut lines = Vec::with_capacity(moves.len());
    for first in moves {
        if is_king_drop(first) {
            lines.push(BookLine {
                usi_move: first.clone(),
                plies: 0,
                stopped: BookWalkStop::BrokenMove,
            });
            continue;
        }
        match oxshogi_book::walk(&mut shared, start, std::slice::from_ref(first)) {
            Ok(walked) => lines.extend(walked.into_iter().map(BookLine::from)),
            Err(err) => {
                return Err(shared
                    .failure
                    .take()
                    .unwrap_or_else(|| unwalkable(&err, &book.info.path)))
            }
        }
    }

    log_broken_moves(&book.info.path, &lines);

    Ok(lines)
}

/// 開いた定跡を、`oxshogi_book::walk` が求める読み手（`&mut self` で引く）にする。
///
/// 開いた定跡は `Arc` で同時に引かれるので、obs-shogi の [`BookReader`] は `&self` で引く。
/// **引いた失敗はここに預ける。** あちらの失敗の型には obs-shogi の文面とパスが載らないので、
/// 辿り終えた後に `walk_lines` が取り出して、そのまま返す。
struct SharedReader<'a> {
    reader: &'a dyn BookReader,
    failure: Option<BookError>,
}

impl oxshogi_book::BookReader for SharedReader<'_> {
    /// **候補手の先頭だけを渡す。** 辿るのに使うのは先頭だけで、残りを写すと
    /// 1手進むたびに候補手の数だけ文字列を作り直す。
    fn find(&mut self, key: &BookKey) -> Result<Option<BookEntry>, oxshogi_book::BookError> {
        match self.reader.lookup(key) {
            Ok(moves) => Ok(moves.into_iter().next().map(|top| BookEntry {
                ply: None,
                moves: vec![oxshogi_book::BookMove::new(
                    if is_king_drop(&top.usi_move) {
                        // 空の綴りは oxshogi が指し手として読まないので、あちらはこの線を壊れた行で止める
                        String::new()
                    } else {
                        top.usi_move
                    },
                )],
            })),
            Err(err) => {
                let held = std::io::Error::other(err.message().to_string());
                self.failure = Some(err);
                Err(oxshogi_book::BookError::Io(held))
            }
        }
    }
}

/// 玉を打つ手（`K*5e`・`k*5e`）か。**oxshogi に渡さずに壊れた行にする。**
///
/// oxshogi 0.1.0 は玉を打つ手を指せる手として進め、3枚目の玉ができた局面で鍵を作れずに
/// `walk` 全体を失敗にする。1本の壊れた線で「この先」の列がまるごと消えるので、ここで止める。
fn is_king_drop(usi: &str) -> bool {
    matches!(usi.as_bytes(), [b'K' | b'k', b'*', ..])
}

/// 読み手の失敗でないのに辿れなかったとき。
///
/// **ここへ来るのは、辿った局面を鍵にできなかったときだけ。** 検査を通った局面から
/// 指せる手だけで進めた局面は鍵にできる（`oxshogi_book::walk` の doc）ので、来たら
/// こちら側の不具合として報告を求める。何手目で起きたかは、あちらが返さないので添えない。
fn unwalkable(err: &oxshogi_book::BookError, path: &str) -> BookError {
    BookError::new(
        BookErrorCode::Unknown,
        format!(
            "定跡を辿ったところで局面を鍵にできなかった（{}）。不具合として報告すること",
            excerpt(&err.to_string())
        ),
    )
    .with_path(path)
}

impl From<oxshogi_book::BookLine> for BookLine {
    fn from(walked: oxshogi_book::BookLine) -> Self {
        Self {
            usi_move: walked.usi_move,
            plies: walked.plies,
            stopped: match walked.stopped {
                oxshogi_book::BookWalkStop::OutOfBook => BookWalkStop::OutOfBook,
                oxshogi_book::BookWalkStop::DepthCap => BookWalkStop::DepthCap,
                oxshogi_book::BookWalkStop::BrokenMove => BookWalkStop::BrokenMove,
                // **知らない理由は壊れた行に寄せる。** `log_broken_moves` がログに1行残すので、
                // oxshogi が理由を足したことに気づける。行き止まりに寄せると黙って紛れる
                _ => BookWalkStop::BrokenMove,
            },
        }
    }
}

/// 定跡に書かれた手を当てられなかったことを、ログに残す。
///
/// **値で返すだけでは診断が残らない。** 「この先の列が全部おかしい」と報告された
/// とき、[`BookWalkStop::BrokenMove`] の doc が挙げる2つの原因（ファイルの破損か、
/// 別の初期配置向けか）を切り分ける材料が他に1つも無い。
/// `Ok` で返るので `commands.rs` の `logged` は通らない。
///
/// **1回の `walk_book_lines` につき高々1行。** 線ごとに書くと、壊れた定跡を
/// 開いたまま棋譜を送るたびに「候補手の本数 × 手数」行が出る ——
/// ログは 200KB でローテートするので、**この診断を足した理由である
/// 切り分けの材料を、この診断自身が押し流す。**
fn log_broken_moves(path: &str, lines: &[BookLine]) {
    let mut broken = lines
        .iter()
        .filter(|line| line.stopped == BookWalkStop::BrokenMove);

    let Some(first) = broken.next() else {
        return;
    };
    // 綴りを全部は載せない。1本あれば、その定跡のどこが壊れているかを追える
    let rest = broken.count();

    // **載せるのは線の先頭の手で、当てられなかった手そのものではない。**
    // 当てられなかったのは何手か先かもしれないが、先頭が分かれば定跡の中から
    // その線を辿り直せる。`BookLine` に壊れた手の綴りを持たせると、
    // 画面に出さない欄を線に載せることになる
    log::warn!(
        "[book] 定跡の線を辿れない path={} 線の先頭={} 他{rest}本",
        truncate_path(path),
        excerpt(&first.usi_move)
    );
}

#[cfg(test)]
mod tests {
    //! 辿り方そのもの（手数の数え方、循環、並び、反則の手）は oxshogi-book のテストが見る。
    //! ここが見るのは、開いた定跡を包む所と、フロントへ渡す型への写し。

    use super::*;
    use crate::book::types::{BookFormat, BookInfo, BookMove};
    use std::collections::HashMap;

    const HIRATE: &str = "lnsgkgsnl/1r5b1/ppppppppp/9/9/9/PPPPPPPPP/1B5R1/LNSGKGSNL b - 1";
    const AFTER_7G7F: &str = "lnsgkgsnl/1r5b1/ppppppppp/9/9/2P6/PP1PPPPPP/1B5R1/LNSGKGSNL w - 2";

    fn key(sfen: &str) -> BookKey {
        sfen.parse().expect("鍵にできる局面")
    }

    fn book_move(usi: &str) -> BookMove {
        BookMove {
            usi_move: usi.to_string(),
            ponder: None,
            value: None,
            depth: None,
            count: None,
        }
    }

    /// 鍵から候補手を返すだけの定跡。
    struct MapReader(HashMap<BookKey, Vec<BookMove>>);

    impl BookReader for MapReader {
        fn lookup(&self, key: &BookKey) -> Result<Vec<BookMove>, BookError> {
            Ok(self.0.get(key).cloned().unwrap_or_default())
        }
    }

    /// 引くたびに失敗する定跡。
    struct FailingReader;

    impl BookReader for FailingReader {
        fn lookup(&self, _key: &BookKey) -> Result<Vec<BookMove>, BookError> {
            Err(BookError::new(
                BookErrorCode::InvalidContent,
                "やねうら王バイナリ定跡として読めない（途中で切れている）。取得し直すか、別の定跡を開くこと",
            )
            .with_path("/books/walk.ybb"))
        }
    }

    fn session(reader: Box<dyn BookReader>) -> BookSession {
        BookSession {
            info: BookInfo {
                handle: 1,
                path: "/books/walk.db".to_string(),
                format: BookFormat::YaneuraouDb,
                position_count: Some(1),
                dropped_fields: Some(0),
            },
            reader,
        }
    }

    /// 包んだ定跡を引いて、線の長さと止まった理由がフロントの型で返ること。
    ///
    /// 定跡にある手は2手続き、無い手は1手、指せない手は0手。並びは渡したとおり。
    #[test]
    fn the_lines_come_back_in_the_front_shape() {
        let book = session(Box::new(MapReader(HashMap::from([
            (key(HIRATE), vec![book_move("7g7f")]),
            (key(AFTER_7G7F), vec![book_move("3c3d")]),
        ]))));
        let asked = ["5e5f".to_string(), "7g7f".to_string(), "2g2f".to_string()];

        let lines = walk_lines(&book, &key(HIRATE), &asked).expect("辿れるはず");

        assert_eq!(
            lines,
            [
                BookLine {
                    usi_move: "5e5f".to_string(),
                    plies: 0,
                    stopped: BookWalkStop::BrokenMove,
                },
                BookLine {
                    usi_move: "7g7f".to_string(),
                    plies: 2,
                    stopped: BookWalkStop::OutOfBook,
                },
                BookLine {
                    usi_move: "2g2f".to_string(),
                    plies: 1,
                    stopped: BookWalkStop::OutOfBook,
                },
            ]
        );
    }

    /// 玉を打つ手は、辿り始めの手でも定跡の中の手でも、その線だけが壊れた行になること。
    ///
    /// oxshogi 0.1.0 に渡すと3枚目の玉ができ、鍵を作れずに全体が失敗する。
    /// 先手（`K*`）と後手（`k*`）の両方を置く。
    #[test]
    fn a_king_drop_breaks_only_its_own_line() {
        let book = session(Box::new(MapReader(HashMap::from([
            (key(HIRATE), vec![book_move("7g7f")]),
            (key(AFTER_7G7F), vec![book_move("k*5e")]),
        ]))));
        let asked = ["K*5e".to_string(), "7g7f".to_string(), "2g2f".to_string()];

        let lines = walk_lines(&book, &key(HIRATE), &asked).expect("辿れるはず");

        assert_eq!(
            lines,
            [
                BookLine {
                    usi_move: "K*5e".to_string(),
                    plies: 0,
                    stopped: BookWalkStop::BrokenMove,
                },
                BookLine {
                    usi_move: "7g7f".to_string(),
                    plies: 1,
                    stopped: BookWalkStop::BrokenMove,
                },
                BookLine {
                    usi_move: "2g2f".to_string(),
                    plies: 1,
                    stopped: BookWalkStop::OutOfBook,
                },
            ]
        );
    }

    /// 引いた失敗は、obs-shogi の文面とパスのまま返ること。
    ///
    /// **あちらの失敗の型へ写した文を返さない。** 返すと、種別が `Unknown` になり、
    /// 定跡を取得し直す案内とパスが消える。
    #[test]
    fn a_failure_of_the_book_comes_back_as_it_was() {
        let book = session(Box::new(FailingReader));

        let err = walk_lines(&book, &key(HIRATE), &["7g7f".to_string()]).unwrap_err();

        assert_eq!(err.code(), BookErrorCode::InvalidContent);
        assert_eq!(err.path(), Some("/books/walk.ybb"));
        assert!(
            err.message().contains("途中で切れている"),
            "{}",
            err.message()
        );
    }
}
