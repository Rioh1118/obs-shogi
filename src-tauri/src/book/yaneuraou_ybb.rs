//! やねうら王のバイナリの定跡（`.ybb`）の検索。ファイルの位置の移動の排他制御を隠蔽する。

use std::fs::File;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

use oxshogi_book::{BookKey, InvalidYbbError, YaneuraouYbb};

use crate::book::error::{BookError, BookErrorCode};
use crate::book::reader::BookReader;
use crate::book::types::BookMove;

/// 開いた `.ybb` のファイル。検索のたびにファイルを読み取る。同時の検索は、1つずつ順番に実行する。
pub(crate) struct YaneuraouYbbReader {
    path: PathBuf,
    book: Mutex<YaneuraouYbb<File>>,
    position_count: u64,
}

impl YaneuraouYbbReader {
    pub(crate) fn position_count(&self) -> u64 {
        self.position_count
    }
}

fn broken(path: &Path, what: &str) -> BookError {
    BookError::new(
        BookErrorCode::InvalidContent,
        format!("やねうら王バイナリ定跡として読めない（{what}）。取得し直すか、別の定跡を開くこと"),
    )
    .with_path(path.to_string_lossy())
}

fn failure(path: &Path, err: oxshogi_book::BookError) -> BookError {
    let what = match err {
        oxshogi_book::BookError::Io(err) => return BookError::from_io(err, path.to_string_lossy()),
        oxshogi_book::BookError::InvalidYbb(reason) => match reason {
            InvalidYbbError::ShortHeader => "頭が足りない",
            InvalidYbbError::Magic => "先頭の印が違う",
            InvalidYbbError::UnknownFlags(_) => "知らないフラグがある",
            InvalidYbbError::IndexOutOfFile => "索引がファイルに収まらない",
            InvalidYbbError::Truncated => "途中で切れている",
            InvalidYbbError::MovesOutOfFile => "指し手の位置がファイルの外",
            InvalidYbbError::InvalidMove(_) => "読めない指し手がある",
            other => return broken(path, &other.to_string()),
        },
        oxshogi_book::BookError::NotSorted { .. } => "索引が並んでいない",
        other => return broken(path, &other.to_string()),
    };
    broken(path, what)
}

/// `.ybb` を開く。先頭の32バイトだけを読み取るので、索引と指し手の破損は検索の時点で判明する。
///
/// # エラー
///
/// ファイルを読み取れない場合は OS のエラー、先頭の内容が `.ybb` の規則に一致しない場合と、
/// 索引がファイルの大きさを超える場合は `InvalidContent` を返す。
pub(crate) fn open(path: &Path) -> Result<YaneuraouYbbReader, BookError> {
    let file = File::open(path).map_err(|e| BookError::from_io(e, path.to_string_lossy()))?;
    let book = YaneuraouYbb::new(file).map_err(|err| failure(path, err))?;
    Ok(YaneuraouYbbReader {
        path: path.to_path_buf(),
        position_count: book.position_count(),
        book: Mutex::new(book),
    })
}

impl BookReader for YaneuraouYbbReader {
    fn lookup(&self, key: &BookKey) -> Result<Vec<BookMove>, BookError> {
        let mut book = self
            .book
            .lock()
            .map_err(|_| broken(&self.path, "前の読み取りが途中で失敗した"))?;
        let found = book.find(key).map_err(|err| failure(&self.path, err))?;
        Ok(found
            .map(|entry| entry.moves.iter().map(BookMove::from).collect())
            .unwrap_or_default())
    }
}

#[cfg(test)]
mod tests {

    use super::*;
    use test_support::dir::temp_dir;

    const HIRATE: &str = "lnsgkgsnl/1r5b1/ppppppppp/9/9/9/PPPPPPPPP/1B5R1/LNSGKGSNL b - 1";
    const HIRATE_PACKED: &str = "58a451220ceb67227e9653221caf447824c22b119e53221ceb6f223e9651220c";
    const EXCHANGED_PACKED: &str =
        "59a451220ceb57227e9693241caf447824c22b119e53121ceb6f222ca344181e";
    const BOTH_HANDS_PACKED: &str =
        "7c9b91140cab1458bc02e03802672200c09ae2fb07525846523000e743ce7b9f";

    const M_7G7F: u16 = 59 | (60 << 7);
    const M_DROP_B_5E: u16 = 40 | (5 << 7) | (1 << 14);

    fn bytes_of_hex(hex: &str) -> [u8; 32] {
        let mut out = [0u8; 32];
        for (i, byte) in out.iter_mut().enumerate() {
            *byte = u8::from_str_radix(&hex[i * 2..i * 2 + 2], 16).expect("16進");
        }
        out
    }

    type Moves<'a> = &'a [(u16, i16, u16)];

    fn ybb(entries: &[(&str, Moves)], depth: bool) -> Vec<u8> {
        let mut out = b"YANE-BINBOOK-V1\0".to_vec();
        out.extend_from_slice(&(entries.len() as u64).to_le_bytes());
        out.extend_from_slice(&u64::from(depth).to_le_bytes());
        let mut body = Vec::new();
        for (packed, moves) in entries {
            out.extend_from_slice(&bytes_of_hex(packed));
            out.extend_from_slice(&(body.len() as u64).to_le_bytes());
            out.extend_from_slice(&1u16.to_le_bytes());
            out.extend_from_slice(&(moves.len() as u16).to_le_bytes());
            for (m, v, d) in moves.iter() {
                body.extend_from_slice(&m.to_le_bytes());
                body.extend_from_slice(&v.to_le_bytes());
                if depth {
                    body.extend_from_slice(&d.to_le_bytes());
                }
            }
        }
        out.extend_from_slice(&body);
        out
    }

    fn opened(name: &str, bytes: &[u8]) -> (PathBuf, Result<YaneuraouYbbReader, BookError>) {
        let dir = temp_dir(name);
        let path = dir.join("book.ybb");
        std::fs::write(&path, bytes).expect("書けない");
        (dir, open(&path))
    }

    fn hirate() -> BookKey {
        HIRATE.parse().expect("鍵")
    }

    #[test]
    fn without_the_depth_flag_moves_have_no_depth() {
        let bytes = ybb(
            &[(HIRATE_PACKED, &[(M_7G7F, 7, 0), (M_DROP_B_5E, -7, 0)])],
            false,
        );
        let (dir, reader) = opened("ybb-no-depth", &bytes);
        let moves = reader.expect("開ける").lookup(&hirate()).expect("引ける");
        let _ = std::fs::remove_dir_all(&dir);

        assert_eq!(
            moves
                .into_iter()
                .map(|m| (m.usi_move, m.ponder, m.value, m.depth, m.count))
                .collect::<Vec<_>>(),
            [
                ("7g7f".to_string(), None, Some(7), None, None),
                ("B*5e".to_string(), None, Some(-7), None, None)
            ]
        );
    }

    #[test]
    fn a_broken_file_is_reported_as_broken_content() {
        let good = ybb(&[(HIRATE_PACKED, &[(M_7G7F, 1, 1)])], true);
        let mut bad_magic = good.clone();
        bad_magic[0] = b'X';
        let mut unknown_flag = good.clone();
        unknown_flag[24] = 2;
        let mut too_many = good.clone();
        too_many[16..24].copy_from_slice(&1000u64.to_le_bytes());
        for (name, bytes, what) in [
            ("short", good[..10].to_vec(), "頭が足りない"),
            ("magic", bad_magic, "先頭の印が違う"),
            ("flag", unknown_flag, "知らないフラグがある"),
            ("index", too_many, "索引がファイルに収まらない"),
        ] {
            let (dir, reader) = opened(&format!("ybb-broken-{name}"), &bytes);
            let _ = std::fs::remove_dir_all(&dir);
            let Err(err) = reader else {
                panic!("{name}: 開けてしまった");
            };
            assert_eq!(err.code(), BookErrorCode::InvalidContent, "{name}");
            assert!(err.message().contains(what), "{name}: {}", err.message());
            assert!(err.message().ends_with("こと"), "{name}: {}", err.message());
        }

        let offset_at = 32 + 32;
        let mut far = good.clone();
        far[offset_at..offset_at + 8].copy_from_slice(&(1u64 << 63).to_le_bytes());
        let mut farthest = good.clone();
        farthest[offset_at..offset_at + 8].copy_from_slice(&(u64::MAX - 100).to_le_bytes());
        let bad_square = ybb(&[(HIRATE_PACKED, &[(127, 1, 1)])], true);
        let unsorted = ybb(
            &[
                (BOTH_HANDS_PACKED, &[(M_7G7F, 1, 1)]),
                (EXCHANGED_PACKED, &[(M_7G7F, 1, 1)]),
                (HIRATE_PACKED, &[(M_7G7F, 1, 1)]),
            ],
            true,
        );
        for (name, bytes, what) in [
            (
                "cut",
                good[..good.len() - 2].to_vec(),
                "指し手の位置がファイルの外",
            ),
            ("square", bad_square, "読めない指し手がある"),
            ("far", far, "指し手の位置がファイルの外"),
            ("farthest", farthest, "指し手の位置がファイルの外"),
            ("unsorted", unsorted, "索引が並んでいない"),
        ] {
            let (dir, reader) = opened(&format!("ybb-broken-moves-{name}"), &bytes);
            let err = reader
                .expect("頭は読める")
                .lookup(&hirate())
                .expect_err("壊れている");
            let _ = std::fs::remove_dir_all(&dir);
            assert_eq!(err.code(), BookErrorCode::InvalidContent, "{name}");
            assert!(err.message().contains(what), "{name}: {}", err.message());
        }
    }
}
