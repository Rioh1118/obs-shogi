//! 局面検索の Tauri コマンド。ワークスペースを開く処理の順序（復元、全件の構築、差分の取り込み）を隠蔽する。

use std::{path::PathBuf, sync::Arc};

use tauri::{AppHandle, Manager, State};

use crate::search::announce::{
    announce_progress, announce_state, scan_failure, warn_scan_failed, warn_unreadable,
    IndexAnnouncement, IndexProgress, IndexSurvival,
};
use crate::search::build::{build_full_index_task, FullBuild};
use crate::search::cache::format;
use crate::search::message::ScreenMessage;
use crate::search::read::fs_scan::{scan_kifu_files, ScanError, ScanOptions};
use crate::search::state::SearchState;
use crate::search::store::snapshot::{IndexState as StoreIndexState, Restart};
use crate::search::types::{
    CancelSearchInput, OpenProjectInput, OpenProjectOutput, SearchPositionInput,
    SearchPositionOutput,
};
use crate::workspace::watch::WorkspaceWatch;

/// 局面の検索を開始して、検索の識別子を返す。検索の完了を待たない。
///
/// 結果は `EVT_SEARCH_BEGIN`、`EVT_SEARCH_CHUNK`、`EVT_SEARCH_END`、`EVT_SEARCH_ERROR` のイベントで発行する。
///
/// # エラー
///
/// アプリの起動の直後で、`SearchState::set_app_handle` が完了していない場合に、画面に表示する文を返す。
/// 局面の文字列を読み取れない場合は、エラーを返さないで `EVT_SEARCH_ERROR` を発行する。
#[tauri::command]
pub async fn search_position(
    state: State<'_, SearchState>,
    input: SearchPositionInput,
) -> Result<SearchPositionOutput, ScreenMessage> {
    log::debug!("[cmd] search_position invoked");
    state.query.clone().start_search(input).await
}

/// 検索を中止する。`input.request_id` の検索が完了している場合と、存在しない場合は、何も実行しない。
#[tauri::command]
pub async fn cancel_search(
    state: State<'_, SearchState>,
    input: CancelSearchInput,
) -> Result<(), ScreenMessage> {
    log::debug!("[cmd] cancel_search rid={}", input.request_id);
    state.query.cancel(input.request_id);
    Ok(())
}

#[tauri::command]
// TODO(#215): `input.root_dir` を検証しない。ワークスペースのルートを決定する前に呼び出すので、
// `validate_under_root` を使用できない。
/// ワークスペースの監視と、索引の準備を開始して、対象の棋譜の数を返す。索引の準備の完了を待たない。
///
/// 前の索引を破棄してから、キャッシュから復元する。復元に失敗した場合は、全件を構築する。
/// 準備の進行と完了は `EVT_INDEX_STATE` で発行する。監視を開始できない場合も、エラーにしない。
///
/// # エラー
///
/// 全件の構築の前に、ワークスペースを走査できない場合に、画面に表示する文を返す。索引は空のままになる。
pub async fn open_project(
    app: AppHandle,
    state: State<'_, SearchState>,
    input: OpenProjectInput,
) -> Result<OpenProjectOutput, ScreenMessage> {
    let store = state.store.clone();
    let project = state.project.clone();

    let root_dir = PathBuf::from(input.root_dir);

    log::info!("[open_project] BEGIN root_dir={}", root_dir.display());

    if let Err(e) = app.state::<WorkspaceWatch>().start(&app, &root_dir) {
        log::warn!("[open_project] 監視を動かせない: {e}");
    }

    let restarting_epoch = store.restart(Restart::Restoring);
    announce_progress(&app, &store, restarting_epoch, IndexProgress::Restoring);

    let restored = {
        let app2 = app.clone();
        let root2 = root_dir.clone();
        match tauri::async_runtime::spawn_blocking(move || {
            let store = crate::storage::app_cache(&app2, "index").map_err(|e| e.to_string())?;
            format::try_restore(&store, &root2)
        })
        .await
        {
            Ok(v) => v,
            Err(e) => Err(format!("索引の復元を実行できませんでした: {e}")),
        }
    };

    match restored {
        Ok(mut restored) => {
            restored.scan.snapshot.root_dir = root_dir.clone();

            let total_files = restored.scan.snapshot.by_path.len() as u32;

            log::info!(
                "[open_project] RESTORE OK total_files={} next_file_id={}",
                total_files,
                restored.scan.next_file_id
            );

            let restore_epoch = store.install_restored(
                restored.index.file_table,
                restored.index.node_tables,
                restored.index.buckets,
            );

            if !project
                .install_after_full_build(
                    restore_epoch,
                    root_dir.clone(),
                    restored.scan.snapshot,
                    restored.scan.path_to_id,
                    restored.scan.next_file_id,
                )
                .await
            {
                log::info!("[open_project] 据え直されたので復元した帳簿を据えない");
                return Ok(OpenProjectOutput { total_files });
            }

            announce_progress(
                &app,
                &store,
                restore_epoch,
                IndexProgress::Restored { files: total_files },
            );

            if let Err(e) = project
                .clone()
                .start_ingest(app.clone(), store.clone(), restore_epoch)
                .await
            {
                log::warn!("[open_project] 監視へチャネルを登録できない: {e}");
            }

            let pm = project.clone();
            let st = store.clone();
            let app2 = app.clone();
            tauri::async_runtime::spawn(async move {
                log::debug!("[open_project] spawn run_rescan_diff_apply");
                let outcome = pm
                    .run_rescan_diff_apply(app2.clone(), st.clone(), None)
                    .await;
                if !st.update_if_epoch(restore_epoch, |s| s.with_state(StoreIndexState::Ready)) {
                    log::warn!("[open_project] 索引が別の代に差し替わったので Ready にしない");
                    return;
                }
                announce_state(
                    &app2,
                    &st,
                    restore_epoch,
                    IndexAnnouncement::Rescanned(outcome),
                );
                log::debug!("[open_project] run_rescan_diff_apply done");
            });

            log::info!("[open_project] END (restore path) total_files={total_files}");
            return Ok(OpenProjectOutput { total_files });
        }
        Err(e) => {
            log::warn!("[open_project] RESTORE FAILED: {e} -> fallback full build");
        }
    }

    let build_epoch = store.restart(Restart::Building);

    let scanned = {
        let root2 = root_dir.clone();
        match tauri::async_runtime::spawn_blocking(move || {
            scan_kifu_files(&root2, &ScanOptions::default())
        })
        .await
        {
            Ok(v) => v,
            Err(e) => {
                log::warn!("[open_project] 走査を起こせなかった: {e}");
                Err(ScanError::Io(std::io::Error::other("join failed")))
            }
        }
    };
    let scanned = match scanned {
        Ok(v) => v,
        Err(e) => {
            warn_scan_failed(
                &app,
                &store,
                build_epoch,
                &root_dir,
                &e,
                IndexSurvival::Gone,
            );
            announce_state(&app, &store, build_epoch, IndexAnnouncement::BuildFailed);
            // TODO(#403): このエラー（`openError`）を画面に表示するかどうかを決定する。
            return Err(scan_failure(&e, IndexSurvival::Gone));
        }
    };
    warn_unreadable(
        &app,
        &store,
        build_epoch,
        &scanned.unreadable,
        scanned.unknown_gaps,
        &std::collections::HashSet::new(),
        IndexSurvival::Gone,
    );
    let partial = scanned.is_partial();
    let records = scanned.files;
    let total_files = records.len() as u32;

    log::info!(
        "[open_project] FULL BUILD start total_files={}",
        total_files
    );

    announce_progress(
        &app,
        &store,
        build_epoch,
        IndexProgress::Building {
            total: total_files,
            indexed: 0,
            partially_unreadable: partial,
        },
    );

    tauri::async_runtime::spawn(build_full_index_task(
        app,
        store,
        Arc::clone(&project),
        FullBuild {
            root_dir,
            records,
            total_files,
            epoch: build_epoch,
            partially_unreadable: partial,
        },
    ));

    log::info!("[open_project] END (full build path) total_files={total_files}");
    Ok(OpenProjectOutput { total_files })
}
