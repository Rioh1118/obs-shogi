//! **読む前・読みながら当てる3つの上限。**
//!
//! この形式は全体をメモリに載せる。載せてから足りないと分かるのでは遅い
//! （その時点でスワップに入っており、未保存の棋譜ごと落ちる）ので、先に断る。
//!
//! - [`MAX_FILE_BYTES`] —— ファイルの大きさ。**粗い前段階**で、ここ（obs-shogi）が当てる
//! - [`MAX_LINE_BYTES`] —— 1行の長さ。読み手（`oxshogi_book::read_yaneuraou_db`）が当てる
//! - [`MAX_EXPANDED_BYTES`] —— 読みながら数えた局面数・候補手数からの見積もり。読み手が当てる
//!
//! **どれが欠けても穴が空く。** 後の2つの値と見積もりの単価の根拠は oxshogi-book の
//! `DEFAULT_MAX_LINE_BYTES`・`DEFAULT_MAX_EXPANDED_BYTES` の doc にある。

/// 1行として受け付ける長さの上限。失敗の文面がこの値を出す。
pub(super) const MAX_LINE_BYTES: usize = oxshogi_book::DEFAULT_MAX_LINE_BYTES;

/// 展開後に確保してよいバイト数の見積もりの上限。
///
/// **7 GiB を「安全な量」と読まないこと。** これはメモリへ展開する設計の代価で、
/// 実物1本ですでに 3 GB 前後を使う。8 GB の機械では実物1本でも苦しい。
/// TODO(#274): 綴りを interning する。
/// TODO(#197): 開いている間の進捗と中断を出す。
pub(super) const MAX_EXPANDED_BYTES: u64 = oxshogi_book::DEFAULT_MAX_EXPANDED_BYTES;

/// 開けるファイルの上限。
///
/// **メモリの上界はここではなく [`MAX_EXPANDED_BYTES`] が持つ。** ここは「明らかに定跡で
/// ないものを1バイトも読まずに落とす」ための粗い前段階。`.db` は SQLite でも使う
/// 拡張子なので、数 GB のデータベースを選んだときに読み進めないためにある。
///
/// 値は実物から決めた。**配布されている最大の無償定跡 `user_book1.db`
/// （peta_shock 系）が 470.3 MiB / 2,252,118 局面。** その4倍を置く。
/// 512 MiB では実物の 91.9% しかなく、版が重なった時点で実利用者が弾かれる。
/// そのとき出せる復帰操作が無い（この定跡に分割配布は無く、アプリにも
/// 分割機能が無い）ので、近い値を置いてはいけない。
pub(crate) const MAX_FILE_BYTES: u64 = 2 * 1024 * 1024 * 1024;
