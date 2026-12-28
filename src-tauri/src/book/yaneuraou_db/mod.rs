//! やねうら王のテキストの定跡（`.db`）の読み取り。全体をメモリに展開する処理と、失敗の文の作成を隠蔽する。

mod diagnose;
pub(crate) mod expand;
pub(crate) mod limits;
