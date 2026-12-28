//! ワークスペースの全部の棋譜から、索引を構築する処理。
//! 並列の読み取り、索引への書き込みの単位、`FileId` の割り当ての方法を隠蔽する。

use std::{collections::HashMap, ops::ControlFlow, path::PathBuf, sync::Arc, time::Instant};

use tauri::AppHandle;

use crate::search::emit::emit;

use crate::search::announce::{
    announce_progress, announce_state, build_failure, warn_build_not_started, IndexAnnouncement,
    IndexProgress,
};
use crate::search::index::file_build::{self, build_file_index};
use crate::search::message::ScreenMessage;
use crate::search::project_manager::{Checkpoint, ProjectManager};
use crate::search::read::fs_scan::{snapshot_from_records, FileRecord};
use crate::search::store::bucket::{empty_buckets, BucketEntries};
use crate::search::store::index_store::IndexStore;
use crate::search::store::node_table::NodeTable;
use crate::search::store::snapshot::IndexState as StoreIndexState;
use crate::search::types::{
    FileEntry, FileId, IndexProgressPayload, IndexWarnPayload, EVT_INDEX_PROGRESS, EVT_INDEX_WARN,
};

/// 1回の全件の構築の入力。`records` と `total_files` は、同じ走査の結果である。
pub struct FullBuild {
    pub root_dir: PathBuf,
    pub records: Vec<FileRecord>,
    pub total_files: u32,
    /// 構築の前に呼び出した `IndexStore::restart` の戻り値
    pub epoch: u64,
    /// 走査で読み取れなかった場所があるかどうか。構築の進行と完了のイベントに、同じ値を含める
    pub partially_unreadable: bool,
}

/// `build.records` の棋譜を読み取って、索引を構築する。完了すると、索引の状態を `Ready` にして、
/// キャッシュを書き込み、`project` に走査の結果を保存して、ワークスペースの変更の取り込みを開始する。
///
/// `IndexStore::restart` に `Restart::Building` を渡した直後の索引に対して呼び出す。
/// 索引の状態が `Building` ではない場合と、索引にファイルがある場合は、構築しないで `EVT_INDEX_WARN` を発行する。
///
/// 実行中に索引の `epoch` が `build.epoch` と一致しなくなった場合は、索引への書き込みと
/// 状態の発行を実行しないで終了する。
///
/// 読み取れなかった棋譜も、`FileEntry::indexed` を `false` にして、ファイルの表に登録する。
/// 理由は棋譜ごとに `EVT_INDEX_WARN` で発行する。
pub async fn build_full_index_task(
    app: AppHandle,
    store: Arc<IndexStore>,
    project: Arc<ProjectManager>,
    build: FullBuild,
) {
    let FullBuild {
        root_dir,
        mut records,
        total_files,
        epoch,
        partially_unreadable,
    } = build;
    type BuildItem = (
        FileId,
        u32,
        String,
        BucketEntries,
        Arc<NodeTable>,
        Vec<ScreenMessage>,
        bool,
    );

    records.sort_by(|a, b| a.path.cmp(&b.path));
    let scan = snapshot_from_records(&root_dir, records.clone());

    let mut path_to_id: HashMap<String, FileId> = HashMap::with_capacity(records.len());
    for (i, rec) in records.iter().enumerate() {
        let file_id = file_id_of(i);
        let path_key = rec.path.to_string_lossy().to_string();
        path_to_id.insert(path_key, file_id);
    }

    {
        let Some(snap) = store.snapshot_if_epoch(epoch) else {
            log::error!("[build] 索引が別の代に差し替わっている。索引は作らない");
            return;
        };
        if snap.state != StoreIndexState::Building || !snap.file_table.is_empty() {
            log::error!(
                "[build] 全件構築を空の Building 以外から始めようとした (state={:?} files={})",
                snap.state,
                snap.file_table.len()
            );
            warn_build_not_started(&app, &root_dir);
            return;
        }
    }

    const COMMIT_BATCH: usize = 64;

    let mut batch: Vec<(FileEntry, Arc<NodeTable>, BucketEntries)> =
        Vec::with_capacity(COMMIT_BATCH);

    let mut done_files: u32 = 0;
    let mut indexed_files: u32 = 0;
    let mut last_emit = Instant::now();

    let job_paths: Vec<String> = records
        .iter()
        .map(|rec| rec.path.to_string_lossy().to_string())
        .collect();

    let read_one = |(i, rec): (usize, FileRecord)| {
        let file_id = file_id_of(i);
        let gen: u32 = FIRST_GEN;
        let path_str = rec.path.to_string_lossy().to_string();

        async move {
            let res = tokio::task::spawn_blocking(
                move || -> Result<(BucketEntries, Arc<NodeTable>, Vec<ScreenMessage>, bool), ScreenMessage> {
                    let built = build_file_index(&rec, file_id, gen)?;
                    Ok((
                        built.by_bucket,
                        built.node_table,
                        built.warns,
                        built.indexed,
                    ))
                },
            )
            .await;

            let empty: BucketEntries = empty_buckets();
            let empty_nt = Arc::new(NodeTable::empty());

            let out: BuildItem = match res {
                Ok(Ok((by_bucket, node_table, warns, indexed))) => (
                    file_id, gen, path_str, by_bucket, node_table, warns, indexed,
                ),
                Ok(Err(e)) => (file_id, gen, path_str, empty, empty_nt, vec![e], false),
                Err(e) => {
                    log::warn!("[index] 索引を組む仕事が落ちた（file_id={file_id}）: {e}");
                    (
                        file_id,
                        gen,
                        path_str,
                        empty,
                        empty_nt,
                        vec![build_failure()],
                        false,
                    )
                }
            };

            out
        }
    };

    let take_one = |r: Result<BuildItem, file_build::Crashed>| {
        let (file_id, gen, path_str, by_bucket, node_table, warns, indexed) = match r {
            Ok(v) => v,
            Err(crashed) => {
                log::error!(
                    "[build] 棋譜を組む仕事を包んだタスクが落ちた: {}",
                    crashed.error
                );
                let unbuilt = unbuilt_file(crashed.job, &job_paths);
                (
                    unbuilt.file_id,
                    unbuilt.gen,
                    unbuilt.path,
                    empty_buckets(),
                    Arc::new(NodeTable::empty()),
                    unbuilt.warns,
                    false,
                )
            }
        };

        done_files += 1;
        if indexed {
            indexed_files += 1;
        }

        for w in warns {
            emit(
                &app,
                EVT_INDEX_WARN,
                IndexWarnPayload::file(path_str.clone(), w),
            );
        }

        let file_entry = FileEntry {
            file_id,
            path: path_str.clone(),
            deleted: false,
            indexed,
            gen,
        };

        batch.push((file_entry, node_table, by_bucket));

        if batch.len() >= COMMIT_BATCH {
            let items = std::mem::take(&mut batch);
            if !store.update_if_epoch(epoch, |s| s.with_files(items)) {
                log::warn!("[build] 索引が別の代に差し替わったので、全件構築をやめる");
                return ControlFlow::Break(());
            }
        }

        if last_emit.elapsed() >= crate::search::announce::EMIT_INTERVAL {
            emit(
                &app,
                EVT_INDEX_PROGRESS,
                IndexProgressPayload {
                    current_path: path_str.clone(),
                    done_files,
                    total_files,
                },
            );
            announce_progress(
                &app,
                &store,
                epoch,
                IndexProgress::Building {
                    total: total_files,
                    indexed: indexed_files,
                    partially_unreadable,
                },
            );
            last_emit = Instant::now();
        }
        ControlFlow::Continue(())
    };

    if file_build::run_in_parallel(
        records.into_iter().enumerate(),
        file_build::concurrency(),
        read_one,
        take_one,
    )
    .await
    .is_break()
    {
        return;
    }

    if !batch.is_empty() && !store.update_if_epoch(epoch, |s| s.with_files(batch)) {
        log::warn!("[build] 索引が別の代に差し替わったので、全件構築をやめる");
        return;
    }

    if !store.update_if_epoch(epoch, |s| s.with_state(StoreIndexState::Ready)) {
        log::warn!("[build] 索引が別の代に差し替わったので、全件構築をやめる");
        return;
    }

    emit(
        &app,
        EVT_INDEX_PROGRESS,
        IndexProgressPayload {
            current_path: String::new(),
            done_files,
            total_files,
        },
    );

    announce_state(
        &app,
        &store,
        epoch,
        IndexAnnouncement::Built {
            partially_unreadable,
        },
    );

    let next_file_id = (total_files as FileId).wrapping_add(1).max(1);

    {
        let Some(snap) = store.snapshot_if_epoch(epoch) else {
            log::warn!("[build] 索引が別の代に差し替わったので、チェックポイントを書かない");
            return;
        };
        let checkpoint = Checkpoint {
            root_dir: root_dir.clone(),
            snap,
            scan: scan.clone(),
            path_to_id: path_to_id.clone(),
            next_file_id,
        };
        let app2 = app.clone();
        tauri::async_runtime::spawn_blocking(move || checkpoint.save_to_app_cache(&app2));
    }

    if !project
        .install_after_full_build(epoch, root_dir.clone(), scan, path_to_id, next_file_id)
        .await
    {
        return;
    }

    if let Err(e) = project
        .clone()
        .start_ingest(app.clone(), store.clone(), epoch)
        .await
    {
        log::warn!("[build] 監視へチャネルを登録できない: {e}");
    }
}

const FIRST_GEN: u32 = 1;

fn file_id_of(job: usize) -> FileId {
    (job as u32) + 1
}

#[derive(Debug)]
struct UnbuiltFile {
    file_id: FileId,
    gen: u32,
    path: String,
    warns: Vec<ScreenMessage>,
}

fn unbuilt_file(job: usize, job_paths: &[String]) -> UnbuiltFile {
    UnbuiltFile {
        file_id: file_id_of(job),
        gen: FIRST_GEN,
        path: job_paths[job].clone(),
        warns: vec![build_failure()],
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn a_crashed_job_is_listed_under_its_own_path_and_warns() {
        let job_paths: Vec<String> = ["/k/a.kif", "/k/b.kif", "/k/c.kif", "/k/d.kif"]
            .map(String::from)
            .to_vec();
        let mut crashed_jobs = Vec::new();

        let _ = file_build::run_in_parallel(
            0..job_paths.len(),
            2,
            |job| async move {
                assert_ne!(job, 2, "この仕事だけ落とす");
            },
            |r: Result<(), file_build::Crashed>| {
                if let Err(crashed) = r {
                    crashed_jobs.push(crashed.job);
                }
                ControlFlow::Continue(())
            },
        )
        .await;

        assert_eq!(crashed_jobs, [2]);
        let unbuilt = unbuilt_file(crashed_jobs[0], &job_paths);
        assert_eq!(unbuilt.path, "/k/c.kif");
        assert_eq!(unbuilt.file_id, 3);
        assert_eq!(unbuilt.gen, FIRST_GEN);
        assert_eq!(unbuilt.warns.len(), 1);
        assert_eq!(unbuilt.warns[0].to_string(), build_failure().to_string());
    }

    #[test]
    fn file_ids_are_dense_from_one() {
        let ids: Vec<FileId> = (0..5).map(file_id_of).collect();
        assert_eq!(ids, [1, 2, 3, 4, 5]);
    }
}
