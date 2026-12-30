//! ワークスペースの索引の準備。キャッシュからの復元、全件の構築、差分の取り込みの順序と、
//! ワークスペースを開き直した場合に前の処理を終了する方法を隠蔽する。

mod full_build;
pub mod host;
mod index_files;
pub mod open;
mod rescan;
mod run;
#[cfg(test)]
mod tests;
mod workspace;
