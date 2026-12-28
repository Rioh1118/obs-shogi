//! 設定のファイルを読み書きする Tauri コマンド。

use tauri::{AppHandle, Runtime};

use crate::app::AppConfig;
use crate::keybindings::{KeybindingsEdit, KeybindingsFile, SaveOutcome};
use crate::presets::{EnginePreset, LoadedPresets, SaveFailure, SaveFailureKind};
use crate::study::StudyPositionsFile;
use crate::updater::UpdaterState;
use crate::{app, keybindings, presets, study, updater};

// Tauri は、`async` ではないコマンドを、メインスレッドで実行する
// （<https://v2.tauri.app/develop/calling-rust/#async-commands>）。
async fn off_the_main_thread<T: Send + 'static>(
    task: &'static str,
    work: impl FnOnce() -> Result<T, String> + Send + 'static,
) -> Result<T, String> {
    tauri::async_runtime::spawn_blocking(work)
        .await
        .map_err(|e| format!("failed to run the {task} task: {e}"))?
}

/// `app.json` を読み込む。ファイルがない場合は既定値を返す。
#[tauri::command]
pub async fn load_config(app_handle: AppHandle) -> Result<AppConfig, String> {
    off_the_main_thread("load", move || app::read_or_default(&app_handle)).await
}

// TODO(#215): `config.root_dir` を検査する。このコマンドがワークスペースを決定するので、`validate_under_root` は
// 使用できない。現在は、画面のコードが任意のフォルダを設定して、`validate_under_root` の検査を無効にできる。
/// `app.json` の全体を置き換える。
#[tauri::command]
pub fn save_config(app_handle: AppHandle, config: AppConfig) -> Result<(), String> {
    app::write(&app_handle, &config)
}

/// 読み取れない `app.json` の名前を変更して、変更後のパスを返す。ファイルがない場合は `None` を返す。
#[tauri::command]
pub fn backup_broken_config(app_handle: AppHandle) -> Result<Option<String>, String> {
    app::back_up_broken(&app_handle)
}

/// プリセットを読み込む。旧いバージョンの形式の変換と、読み取れないファイルの移動も実行する。
#[tauri::command]
pub async fn load_presets(app_handle: AppHandle) -> Result<LoadedPresets, String> {
    off_the_main_thread("load", move || presets::load(&app_handle)).await
}

/// プリセットの全体を置き換えて、新しい `revision` を返す。
///
/// `expected_revision` には、最後に読み込んだか保存した時点の `revision` を指定する。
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

/// キーの割り当てのファイルを読み込む。ファイルは変更しない。
#[tauri::command]
pub fn load_keybindings(app_handle: AppHandle) -> Result<KeybindingsFile, String> {
    keybindings::load(&app_handle)
}

/// キーの割り当てのファイルに、1回の変更を適用する。
#[tauri::command]
pub fn save_keybindings(
    app_handle: AppHandle,
    edit: KeybindingsEdit,
) -> Result<SaveOutcome, String> {
    keybindings::save(&app_handle, &edit)
}

/// OS のファイルマネージャーで、キーの割り当てのファイルの場所を開く。
#[tauri::command]
pub async fn open_keybindings_location(app_handle: AppHandle) -> Result<(), String> {
    off_the_main_thread("open", move || keybindings::open_location(&app_handle)).await
}

/// 課題局面を読み込む。ファイルがない場合は0件を返す。
#[tauri::command]
pub async fn load_study_positions<R: Runtime>(
    app_handle: AppHandle<R>,
) -> Result<StudyPositionsFile, String> {
    off_the_main_thread("load", move || study::read_or_default(&app_handle)).await
}

/// 課題局面のファイルの全体を置き換える。
#[tauri::command]
pub fn save_study_positions<R: Runtime>(
    app_handle: AppHandle<R>,
    input: StudyPositionsFile,
) -> Result<(), String> {
    study::write(&app_handle, &input)
}

/// アプリの更新の確認の記録を読み込む。読み取れない場合は既定値を返す。
#[tauri::command]
pub async fn load_updater_state<R: Runtime>(
    app_handle: AppHandle<R>,
) -> Result<UpdaterState, String> {
    off_the_main_thread("load", move || updater::read_or_default(&app_handle)).await
}

/// アプリの更新の確認の記録の全体を置き換える。
#[tauri::command]
pub fn save_updater_state<R: Runtime>(
    app_handle: AppHandle<R>,
    state: UpdaterState,
) -> Result<(), String> {
    updater::write(&app_handle, &state)
}
