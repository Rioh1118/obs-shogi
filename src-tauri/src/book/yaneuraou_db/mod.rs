//! やねうら王テキスト定跡 (`.db`) を開く。
//!
//! 読むのは `oxshogi_book::read_yaneuraou_db`（行・指し手・重複・展開の見積もり）。形式と
//! 読み方の突き合わせは、oxshogi のリポジトリにある `.db` の読み取りの表にある。
//! ここが持つのは、ファイルを開くこと、読む前の大きさの上限、失敗の文面、ログ。
//!
//! ```text
//! #YANEURAOU-DB2016 1.00
//! sfen lnsgkgsnl/1r5b1/ppppppppp/9/9/9/PPPPPPPPP/1B5R1/LNSGKGSNL b - 1
//! 7g7f 3c3d 50 32 1234
//! 2g2f 8c8d -10 32 567
//! ```
//!
//! **ファイルは丸ごとメモリへ展開する。** 展開してしまえばファイル側のキーも
//! `oxshogi_book::BookKey` で揃うので、綴りの揺れを吸収でき、持駒の並びの取り決めが
//! lookup の正しさに影響しなくなる。

mod diagnose;
pub(crate) mod expand;
pub(crate) mod limits;
