//! 設定を読み書きする Tauri コマンドの入口。
//!
//! **判断を書かない。** 何を既定値にするか、どう検証するかは下のレイヤが持つ。
//!
//! 読むコマンドは [`off_the_main_thread`] で走らせる。書くコマンドはメインスレッドに残す。
//! キーの割り当ての読み込みも残す。画面はウィンドウにフォーカスが戻るたびに読み直し、その読み込みは
//! 保存と並べていないので、外すと保存より前の中身が保存の後に返りうる。
//! `atomic_write` の一時ファイルの名前は書き先ごとに1つなので、同じファイルへの書き込みが
//! 2本並ぶと中身が混ざる。メインスレッドは届いた順に1本ずつ通す。
//! プリセットの保存だけは、画面の側が1本ずつ並べて送るので外してある（`entities/engine-presets` の `createSerialQueue`）。
//! キーの割り当ての場所を開くコマンドも外す。書くのは設定のフォルダを作ることだけで、並んでも混ざるものが無い。

use tauri::{AppHandle, Runtime};

use crate::app::AppConfig;
use crate::keybindings::{KeybindingsEdit, KeybindingsFile, SaveOutcome};
use crate::presets::{EnginePreset, LoadedPresets, SaveFailure, SaveFailureKind};
use crate::study::StudyPositionsFile;
use crate::updater::UpdaterState;
use crate::{app, keybindings, presets, study, updater};

/// ファイルを読む処理を、メインスレッドの外のスレッドで走らせる。
///
/// Tauri は `async` でないコマンドをメインスレッドで走らせ、その間はウィンドウの操作が止まる
/// （<https://v2.tauri.app/develop/calling-rust/#async-commands>）。
async fn off_the_main_thread<T: Send + 'static>(
    task: &'static str,
    work: impl FnOnce() -> Result<T, String> + Send + 'static,
) -> Result<T, String> {
    tauri::async_runtime::spawn_blocking(work)
        .await
        .map_err(|e| format!("failed to run the {task} task: {e}"))?
}

#[tauri::command]
pub async fn load_config(app_handle: AppHandle) -> Result<AppConfig, String> {
    off_the_main_thread("load", move || app::read_or_default(&app_handle)).await
}

#[tauri::command]
// TODO(#215): `config.root_dir` を無検証で受ける。ここが root を決める側なので
// `validate_under_root` を掛けられない。webview から直に呼べばこの検査を無効にできる。
// 免除は `tests/root_guard.rs` の EXEMPT に理由つきで並べてある
pub fn save_config(app_handle: AppHandle, config: AppConfig) -> Result<(), String> {
    app::write(&app_handle, &config)
}

#[tauri::command]
pub fn backup_broken_config(app_handle: AppHandle) -> Result<Option<String>, String> {
    app::back_up_broken(&app_handle)
}

/// プリセットを読む。古い版のファイルは、読むときに今の版へ書き直す（`presets::load_from`）
#[tauri::command]
pub async fn load_presets(app_handle: AppHandle) -> Result<LoadedPresets, String> {
    off_the_main_thread("load", move || presets::load(&app_handle)).await
}

/// プリセットを書き、新しい revision を返す。`expected_revision` は読み込みか直前の保存で受け取った revision で、
/// ファイルがその後に変わっていたら書かずに断る。
///
/// 失敗を [`SaveFailure`] で返すので、[`off_the_main_thread`] を通さず自分で `spawn_blocking` する
#[tauri::command]
pub async fn save_presets(
    app_handle: AppHandle,
    presets: Vec<EnginePreset>,
    expected_revision: Option<String>,
) -> Result<String, SaveFailure> {
    tauri::async_runtime::spawn_blocking(move || {
        presets::save(&app_handle, presets, expected_revision.as_deref())
    })
    .await
    .map_err(|e| SaveFailure {
        kind: SaveFailureKind::Io,
        message: format!("failed to run the save task: {e}"),
    })?
}

/// キーの割り当てのファイルを読む。何も書かない（`keybindings::load_from`）
#[tauri::command]
pub fn load_keybindings(app_handle: AppHandle) -> Result<KeybindingsFile, String> {
    keybindings::load(&app_handle)
}

/// キーの割り当てのファイルを、読み直して画面が見た件と同じときだけ書き換える（`keybindings::save_to`）
#[tauri::command]
pub fn save_keybindings(
    app_handle: AppHandle,
    edit: KeybindingsEdit,
) -> Result<SaveOutcome, String> {
    keybindings::save(&app_handle, &edit)
}

/// 「ファイルの場所を開く」。`keybindings.json` があれば選んで見せ、無ければ設定のフォルダを開く（`keybindings::location_in`）。
///
/// 開く場所はここで決め、画面からパスを受けない。画面に `open_path` の許可を足さずに、フォルダそのものを開ける
#[tauri::command]
pub async fn open_keybindings_location(app_handle: AppHandle) -> Result<(), String> {
    off_the_main_thread("open", move || keybindings::open_location(&app_handle)).await
}

#[tauri::command]
pub async fn load_study_positions<R: Runtime>(
    app_handle: AppHandle<R>,
) -> Result<StudyPositionsFile, String> {
    off_the_main_thread("load", move || study::read_or_default(&app_handle)).await
}

#[tauri::command]
pub fn save_study_positions<R: Runtime>(
    app_handle: AppHandle<R>,
    input: StudyPositionsFile,
) -> Result<(), String> {
    study::write(&app_handle, &input)
}

#[tauri::command]
pub async fn load_updater_state<R: Runtime>(
    app_handle: AppHandle<R>,
) -> Result<UpdaterState, String> {
    off_the_main_thread("load", move || updater::read_or_default(&app_handle)).await
}

#[tauri::command]
pub fn save_updater_state<R: Runtime>(
    app_handle: AppHandle<R>,
    state: UpdaterState,
) -> Result<(), String> {
    updater::write(&app_handle, &state)
}
