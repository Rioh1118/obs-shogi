//! ワークスペースの全部の棋譜からの、索引の構築。

use std::path::Path;

use crate::search::catalog::CatalogedFile;
use crate::search::indexing::index_files::{index_files, IndexingPace, REPORT_INTERVAL};
use crate::search::indexing::run::IndexRun;
use crate::search::status::IndexStatus;
use crate::search::store::index_store::Superseded;
use crate::search::types::IndexState;

const BUILD_PACE: IndexingPace = IndexingPace {
    commit_every: 64,
    report_every: REPORT_INTERVAL,
};

/// 全部の棋譜を、空の索引に追加する。完了すると、索引の状態を `Ready` にして、画面に発行する。
///
/// `partially_unreadable` は、走査で読み取れなかった場所があるかどうかである。
pub(super) async fn build_all(
    run: &IndexRun,
    files: Vec<CatalogedFile>,
    partially_unreadable: bool,
) -> Result<(), Superseded> {
    let total = files.len() as u32;
    index_files(run, files, BUILD_PACE, |path, tally| {
        run.progress(path, tally.done, total)?;
        run.announce(IndexStatus::Building {
            total,
            indexed: tally.indexed,
            partially_unreadable,
        })
    })
    .await?;

    run.set_state(IndexState::Ready)?;
    run.progress(Path::new(""), total, total)?;
    run.announce(IndexStatus::Built {
        partially_unreadable,
    })
}
