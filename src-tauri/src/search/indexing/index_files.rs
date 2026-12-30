//! 棋譜を並列に読み取って、索引に追加する処理。書き込みの単位と、進行を発行する間隔を隠蔽する。

use std::path::Path;
use std::time::{Duration, Instant};

use crate::search::catalog::CatalogedFile;
use crate::search::index::file::{index_file, FileIndex};
use crate::search::index::parallel::{concurrency, run_in_parallel};
use crate::search::indexing::run::IndexRun;
use crate::search::store::contents::IndexedFile;
use crate::search::store::index_store::Superseded;
use crate::search::warnings::{indexing_crashed, IndexWarnPayload};

/// 索引への書き込みと、進行の報告の間隔。
#[derive(Debug, Clone, Copy)]
pub(super) struct IndexingPace {
    /// 索引に1回に書き込む棋譜の数。構築の途中でも、書き込んだ棋譜は検索できる
    pub(super) commit_every: usize,
    /// 進行を報告する最小の間隔
    pub(super) report_every: Duration,
}

/// 索引の進行のイベントを発行する最小の間隔。
pub(super) const REPORT_INTERVAL: Duration = Duration::from_millis(100);

/// 処理が完了した棋譜の数。
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub(super) struct Tally {
    pub(super) done: u32,
    /// `done` のうち、索引を作成できた棋譜の数
    pub(super) indexed: u32,
}

/// `files` の全部の棋譜を読み取って、索引に追加する。読み取れない棋譜は、理由を棋譜ごとに警告として発行する。
///
/// 読み取れなかった棋譜も、`FileEntry::indexed` を `false` にして、ファイルの表に登録する。
/// `report` には、最後に処理した棋譜のパスを渡す。
pub(super) async fn index_files(
    run: &IndexRun,
    files: Vec<CatalogedFile>,
    pace: IndexingPace,
    mut report: impl FnMut(&Path, Tally) -> Result<(), Superseded>,
) -> Result<(), Superseded> {
    let mut tally = Tally::default();
    let mut batch = Vec::new();
    let mut reported_at = Instant::now();

    run_in_parallel(
        files,
        concurrency(),
        |cataloged: &CatalogedFile| index_file(&cataloged.file),
        |cataloged, output| {
            run.snapshot()?;
            let path = cataloged.file.path.as_path();
            let index = output.unwrap_or_else(|e| {
                log::error!("[index] {} の処理が落ちた: {e}", path.display());
                FileIndex::failed(indexing_crashed())
            });
            for warning in index.warnings {
                run.warn(IndexWarnPayload::file(path, warning))?;
            }

            tally.done += 1;
            tally.indexed += u32::from(index.indexed);
            batch.push(IndexedFile {
                file_id: cataloged.file_id,
                path: path.to_string_lossy().into(),
                indexed: index.indexed,
                positions: index.positions,
            });
            if batch.len() >= pace.commit_every {
                let batch = std::mem::take(&mut batch);
                run.edit(|contents| contents.add(batch))?;
            }

            if reported_at.elapsed() >= pace.report_every {
                report(path, tally)?;
                reported_at = Instant::now();
            }
            Ok(())
        },
    )
    .await?;

    if batch.is_empty() {
        return Ok(());
    }
    run.edit(|contents| contents.add(batch))
}
