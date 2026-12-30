//! ワークスペースの変更の、索引への取り込み。変更された棋譜だけを確認できるかどうかの判定を隠蔽する。

use std::path::{Path, PathBuf};

use crate::search::catalog::{Catalog, Changes};
use crate::search::indexing::index_files::{index_files, IndexingPace, REPORT_INTERVAL};
use crate::search::indexing::run::IndexRun;
use crate::search::scan::scan_in_background;
use crate::search::status::IndexStatus;
use crate::search::store::index_store::Superseded;
use crate::search::types::IndexState;
use crate::search::warnings::{IndexSurvival, IndexWarnPayload};
use crate::workspace::watch::{is_kifu_temp_file, ChangedPaths};

/// 索引に取り込み済みの、棋譜の一覧。
#[derive(Debug)]
pub(super) struct Ledger {
    pub(super) catalog: Catalog,
    /// 最後の走査で、読み取れなかった場所があったかどうか。開いた後に、走査が1回も完了していない場合は `None` である
    pub(super) partially_unreadable: Option<bool>,
}

/// ワークスペースの変更を索引に取り込んで、完了の状態を画面に発行する。索引の内容を変更した場合は `true` を返す。
///
/// `changed` の全部のパスが、一覧にある棋譜の書き換えの場合は、その棋譜だけを確認する。
/// `None` の場合、その他のパスがある場合、`Ledger::partially_unreadable` が `None` の場合は、全件を走査する。
///
/// `ledger` は、取り込みが完了した場合だけ変更する。走査が失敗した場合は、索引の内容も変更しない。
pub(super) async fn rescan(
    run: &IndexRun,
    root: &Path,
    ledger: &mut Ledger,
    changed: Option<&ChangedPaths>,
) -> Result<bool, Superseded> {
    let mut catalog = ledger.catalog.clone();
    let rewritten = changed
        .zip(ledger.partially_unreadable)
        .and_then(|(changed, partial)| {
            let paths = changed.iter().filter(|path| !is_kifu_temp_file(path));
            Some((catalog.restat(paths.map(PathBuf::as_path))?, partial))
        });
    let found = match rewritten {
        Some(found) => Some(found),
        None => scan_all(run, root, &mut catalog).await?,
    };
    let Some((changes, partially_unreadable)) = found else {
        run.set_state(IndexState::Ready)?;
        run.announce(IndexStatus::UpdateFailed)?;
        return Ok(false);
    };

    let has_changes = !changes.is_empty();
    if has_changes {
        apply(run, changes, catalog.len() as u32, partially_unreadable).await?;
    }
    run.set_state(IndexState::Ready)?;
    *ledger = Ledger {
        catalog,
        partially_unreadable: Some(partially_unreadable),
    };
    run.announce(IndexStatus::Updated {
        partially_unreadable,
    })?;
    Ok(has_changes)
}

/// 全件を走査して、差分と、読み取れなかった場所があるかどうかを返す。走査が失敗した場合は、警告を発行して `None` を返す。
async fn scan_all(
    run: &IndexRun,
    root: &Path,
    catalog: &mut Catalog,
) -> Result<Option<(Changes, bool)>, Superseded> {
    let scan = match scan_in_background(root).await {
        Ok(scan) => scan,
        Err(e) => {
            run.warn(IndexWarnPayload::scan_failed(root, &e, IndexSurvival::Kept))?;
            return Ok(None);
        }
    };
    let (changes, carried) = catalog.rescanned(&scan);
    for warning in IndexWarnPayload::unreadable(
        &scan.unreadable,
        scan.unknown_gaps,
        &carried,
        IndexSurvival::Kept,
    ) {
        run.warn(warning)?;
    }
    Ok(Some((changes, scan.is_partial())))
}

async fn apply(
    run: &IndexRun,
    changes: Changes,
    total: u32,
    partially_unreadable: bool,
) -> Result<(), Superseded> {
    let dirty = changes.len() as u32;
    let removed = changes.removed.len() as u32;

    run.set_state(IndexState::Updating)?;
    if removed > 0 {
        run.edit(|contents| contents.delete(&changes.removed))?;
    }
    run.announce(IndexStatus::Updating {
        total,
        dirty,
        partially_unreadable,
    })?;
    if removed > 0 {
        run.progress(Path::new(""), removed, dirty)?;
    }

    let all_at_once = IndexingPace {
        commit_every: usize::MAX,
        report_every: REPORT_INTERVAL,
    };
    index_files(run, changes.to_read, all_at_once, |path, tally| {
        run.progress(path, removed + tally.done, dirty)
    })
    .await
}
