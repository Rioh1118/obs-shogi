//! 全件構築を1回まわす。
//!
//! **警告と進捗をどう出すかはここが持つ。** 差分更新（`project_manager`）とは
//! 呼び出し側が違うだけで、1ファイルを索引に入れる手順は `index::file_build` を共有する。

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

/// 全件構築のタスクに渡すもの。
///
/// **走査の結果と、据え直しの代を1つにまとめる。** どれも構築の末尾まで
/// 持ち回る必要があり、引数に並べると呼び出し側が順を取り違える。
pub struct FullBuild {
    pub root_dir: PathBuf,
    pub records: Vec<FileRecord>,
    pub total_files: u32,
    /// `IndexStore::restart` が返した代。**据え終わるまで持ち回る**
    pub epoch: u64,
    /// 走査で読めなかった場所があったか。**構築の結末まで持ち回る**
    /// ——`Building` にだけ載せると、`Ready` が上書きして画面から消える
    pub partially_unreadable: bool,
}

/// 棋譜を1つずつ読んで索引を全件作る。
///
/// **空の `Building` から呼ぶこと。** 直前に `store.restart(Restart::Building)` を
/// 通す（いまの呼び出し側は `search/commands.rs` の `open_project`）。
///
/// **2回目の `open` が来ても、この構築は止まらない。** そのとき索引は別のものへ
/// 差し替わっているので、書き込みは全部 `IndexStore::update_if_epoch` を通し、
/// **代が変わっていたら書かずに抜ける。**
///
/// **代（`epoch`）は呼び出し側が渡す。** ここで `snapshot().epoch` を拾うと、
/// `restart` から spawn までの間（`open_project` は全走査を挟む）に
/// 別の `open` が入ったとき**他人の代を掴む。**
///
/// 前提が破れて始められなかったときは `EVT_INDEX_WARN` を出して帰る
/// （状態は動かさない —— そのとき索引の持ち主は別のタスク）。
///
/// 中身の残った索引に流すと壊れる。`file_id` を 1 から振り直し `gen` は常に 1 なので、
/// 前の索引の同じ `file_id` の出現が桶に残ったまま**生きている扱いで**新しい節表に
/// 当たり、**押すと違う局面が出るヒット**になる（`search/query_service.rs` の
/// `cursor_lite` のマッチアーム）。`stale` も構築中ずっと `false` のままになる。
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

    // 呼び出し側が渡した代の、空の `Building` であること。**破れたら書かずに帰る。**
    //
    // 半端に書き込むと `file_id` が衝突して、違う局面のヒットが黙って出る。
    // 索引が作られない方が観測できる。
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

    // 落ちた仕事の棋譜を引くための、渡した順のパス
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
                Ok(Ok((by_bucket, node_table, warns, indexed))) => {
                    // **`Ok` を「入った」と読まない。** 読めたが入れる局面が
                    // 無い棋譜も `Ok` で返る（`FileBuild::indexed` の doc）
                    (
                        file_id, gen, path_str, by_bucket, node_table, warns, indexed,
                    )
                }
                Ok(Err(e)) => (file_id, gen, path_str, empty, empty_nt, vec![e], false),
                Err(e) => {
                    // **理由はログへ。** 画面には内部の綴りを出さない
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
            // 表から抜くと `file_id` に穴が空き、次の起動の復元が丸ごと断る。組めなかった棋譜として載せる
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
            // 組めなかった棋譜も表には載る。**見分けはこの欄だけ**
            // （`FileEntry::indexed` の doc）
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

    // 最終 progress を必ず 1 回 emit する。EMIT_INTERVAL の谷で
    // 取りこぼした場合、 reducer の doneFiles が total_files に達しないまま
    // Ready に飛ぶことを防ぐ。
    emit(
        &app,
        EVT_INDEX_PROGRESS,
        IndexProgressPayload {
            current_path: String::new(),
            done_files,
            total_files,
        },
    );

    // **状態を出す関数は1つ。** 自分で組むと、旗が増えたときにここが伏せて出す
    announce_state(
        &app,
        &store,
        epoch,
        // **件数は渡さない。** 組めた数は `FileEntry::indexed` として索引が
        // 覚えているので、`announce_state` が数える
        IndexAnnouncement::Built {
            partially_unreadable,
        },
    );

    let next_file_id = (total_files as FileId).wrapping_add(1).max(1);

    {
        // **保存も代を見る。** 拾い直すと、別の `open` が差し替えた索引を
        // このプロジェクトの名前で焼いてしまう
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

    // **据えられなかったら、監視へのチャネルも登録しない。** 据え直された後に
    // 登録すると、新しいプロジェクトの変化を前のプロジェクトの帳簿で取り込む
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

/// 全件構築で、すべての棋譜に振る世代
const FIRST_GEN: u32 = 1;

/// 渡した順の番号（0 から）に振る `file_id`。**1 から隙間なく振る。** 次の起動の復元は、
/// 表の `file_id` に穴があると索引ごと断る
fn file_id_of(job: usize) -> FileId {
    (job as u32) + 1
}

/// 組めなかった棋譜の、表に載せる分
#[derive(Debug)]
struct UnbuiltFile {
    file_id: FileId,
    gen: u32,
    path: String,
    warns: Vec<ScreenMessage>,
}

/// 組む仕事が落ちた棋譜を、組めなかった棋譜として表に載せる形にする。警告は `build_failure`。
/// `job_paths` は仕事を渡した順のパスで、落ちた仕事の番号 `job` でそこから引く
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

    /// 落ちた仕事の番号から、その棋譜のパスと `file_id` を引く。本物の `run_in_parallel` に
    /// 3番目だけ panic する仕事を渡し、落ちた番号が渡した順の番号と一致することまで見る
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

    /// `file_id` は 1 から隙間なく振る。穴があると次の起動の復元が断る
    #[test]
    fn file_ids_are_dense_from_one() {
        let ids: Vec<FileId> = (0..5).map(file_id_of).collect();
        assert_eq!(ids, [1, 2, 3, 4, 5]);
    }
}
