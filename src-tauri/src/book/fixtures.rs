//! 複数のモジュールのテストが使用する、局面と定跡のファイルの内容。

use std::path::PathBuf;

use crate::book::error::BookError;

pub(super) const HIRATE: &str = "lnsgkgsnl/1r5b1/ppppppppp/9/9/9/PPPPPPPPP/1B5R1/LNSGKGSNL b - 1";
pub(super) const AFTER_7G7F: &str =
    "lnsgkgsnl/1r5b1/ppppppppp/9/9/2P6/PP1PPPPPP/1B5R1/LNSGKGSNL w - 2";

pub(super) const HIRATE_PACKED: &str =
    "58a451220ceb67227e9653221caf447824c22b119e53221ceb6f223e9651220c";
pub(super) const EXCHANGED_PACKED: &str =
    "59a451220ceb57227e9693241caf447824c22b119e53121ceb6f222ca344181e";
pub(super) const BOTH_HANDS_PACKED: &str =
    "7c9b91140cab1458bc02e03802672200c09ae2fb07525846523000e743ce7b9f";
pub(super) const M_7G7F: u16 = 59 | (60 << 7);

/// 終了するときに削除する一時ディレクトリ。
pub(super) struct Books(PathBuf);

impl Books {
    pub(super) fn new(tag: &str) -> Self {
        Self(test_support::dir::temp_dir(&format!("book-{tag}")))
    }

    pub(super) fn path(&self, name: &str) -> PathBuf {
        self.0.join(name)
    }

    pub(super) fn write(&self, name: &str, bytes: impl AsRef<[u8]>) -> PathBuf {
        let path = self.path(name);
        std::fs::write(&path, bytes).expect("テスト用のファイルを作れない");
        path
    }

    /// 内容がない、`bytes` バイトのファイルを作成する。
    pub(super) fn sparse(&self, name: &str, bytes: u64) -> PathBuf {
        let path = self.path(name);
        std::fs::File::create(&path)
            .and_then(|file| file.set_len(bytes))
            .expect("テスト用のファイルを作れない");
        path
    }
}

impl Drop for Books {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.0);
    }
}

pub(super) fn failure<T>(result: Result<T, BookError>) -> BookError {
    match result {
        Ok(_) => panic!("失敗するはずの呼び出しが成功した"),
        Err(err) => err,
    }
}

/// `.ybb` の指し手、評価値、深さ。
type Moves<'a> = &'a [(u16, i16, u16)];

/// `.ybb` のファイルの内容を返す。`depth` が `false` の場合は、深さを含めない。
pub(super) fn ybb(entries: &[(&str, Moves)], depth: bool) -> Vec<u8> {
    let mut out = b"YANE-BINBOOK-V1\0".to_vec();
    out.extend_from_slice(&(entries.len() as u64).to_le_bytes());
    out.extend_from_slice(&u64::from(depth).to_le_bytes());
    let mut body = Vec::new();
    for (packed, moves) in entries {
        out.extend_from_slice(&bytes_of_hex(packed));
        out.extend_from_slice(&(body.len() as u64).to_le_bytes());
        out.extend_from_slice(&1u16.to_le_bytes());
        out.extend_from_slice(&(moves.len() as u16).to_le_bytes());
        for (usi_move, value, move_depth) in moves.iter() {
            body.extend_from_slice(&usi_move.to_le_bytes());
            body.extend_from_slice(&value.to_le_bytes());
            if depth {
                body.extend_from_slice(&move_depth.to_le_bytes());
            }
        }
    }
    out.extend_from_slice(&body);
    out
}

fn bytes_of_hex(hex: &str) -> Vec<u8> {
    (0..hex.len())
        .step_by(2)
        .map(|at| u8::from_str_radix(&hex[at..at + 2], 16).expect("16進"))
        .collect()
}
