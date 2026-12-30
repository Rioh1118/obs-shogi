//! 設定のファイルを読み書きする Tauri コマンド。設定のフォルダのパスの取得と、処理を実行するスレッドを隠蔽する。

use std::path::{Path, PathBuf};
use std::time::SystemTime;

use tauri::{AppHandle, Manager};
use tauri_plugin_opener::{open_path, reveal_item_in_dir};

use crate::app::AppConfig;
use crate::json_file::JsonFileError;
use crate::keybindings::{
    contents::KeybindingsFile,
    edit::{KeybindingsEdit, SaveOutcome},
    location::{location_in, Location},
};
use crate::presets::types::{EnginePreset, LoadedPresets, SaveFailure, SaveFailureKind};
use crate::study::StudyPositionsFile;
use crate::updater::UpdaterState;
use crate::{app, keybindings, presets, study, updater};

fn config_dir(app: &AppHandle) -> Result<PathBuf, String> {
    app.path().app_config_dir().map_err(|e| e.to_string())
}

fn study_dir(app: &AppHandle) -> Result<PathBuf, String> {
    config_dir(app).map_err(|e| format!("failed to resolve app_config_dir: {e}"))
}

fn reason(error: JsonFileError) -> String {
    error.reason().to_string()
}

// Tauri は、`async` ではないコマンドを、メインスレッドで実行する
// （<https://v2.tauri.app/develop/calling-rust/#async-commands>）。
async fn off_the_main_thread<T: Send + 'static>(
    task: &'static str,
    dir: PathBuf,
    work: impl FnOnce(&Path) -> T + Send + 'static,
) -> Result<T, String> {
    tauri::async_runtime::spawn_blocking(move || work(&dir))
        .await
        .map_err(|e| format!("failed to run the {task} task: {e}"))
}

/// `app.json` を読み込む。ファイルがない場合は既定値を返す。
#[tauri::command]
pub async fn load_config(app_handle: AppHandle) -> Result<AppConfig, String> {
    off_the_main_thread("load", config_dir(&app_handle)?, app::load_from)
        .await?
        .map_err(reason)
}

// TODO(#215): `config.root_dir` を検査する。このコマンドがワークスペースを決定するので、`validate_under_root` は
// 使用できない。現在は、画面のコードが任意のフォルダを設定して、`validate_under_root` の検査を無効にできる。
/// `app.json` の全体を置き換える。
#[tauri::command]
pub fn save_config(app_handle: AppHandle, config: AppConfig) -> Result<(), String> {
    app::save_to(&config_dir(&app_handle)?, config).map_err(reason)
}

/// 読み取れない `app.json` の名前を変更して、変更後のパスを返す。ファイルがない場合は `None` を返す。
#[tauri::command]
pub fn backup_broken_config(app_handle: AppHandle) -> Result<Option<String>, String> {
    app::back_up_broken(&config_dir(&app_handle)?)
        .map(|backup| backup.map(|path| path.to_string_lossy().into_owned()))
        .map_err(|e| e.to_string())
}

/// プリセットを読み込む。旧いバージョンの形式の変換と、読み取れないファイルの移動も実行する。
#[tauri::command]
pub async fn load_presets(app_handle: AppHandle) -> Result<LoadedPresets, String> {
    let load = |dir: &Path| presets::load::load_from(dir, SystemTime::now());
    off_the_main_thread("load", config_dir(&app_handle)?, load).await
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
    let not_run = |message| SaveFailure::new(SaveFailureKind::Io, message);
    let dir = config_dir(&app_handle).map_err(not_run)?;
    off_the_main_thread("save", dir, move |dir| {
        presets::save::save_to(dir, presets, expected_revision.as_deref())
    })
    .await
    .map_err(not_run)?
}

/// キーの割り当てのファイルを読み込む。ファイルは変更しない。
#[tauri::command]
pub fn load_keybindings(app_handle: AppHandle) -> Result<KeybindingsFile, String> {
    Ok(keybindings::contents::load_from(&config_dir(&app_handle)?))
}

/// キーの割り当てのファイルに、1回の変更を適用する。
#[tauri::command]
pub fn save_keybindings(
    app_handle: AppHandle,
    edit: KeybindingsEdit,
) -> Result<SaveOutcome, String> {
    keybindings::edit::save_to(&config_dir(&app_handle)?, &edit).map_err(|e| e.to_string())
}

/// OS のファイルマネージャーで、キーの割り当てのファイルを選択した状態のフォルダを開く。
///
/// ファイルがない場合は、設定のフォルダを開く。フォルダもない場合は作成する。
#[tauri::command]
pub async fn open_keybindings_location(app_handle: AppHandle) -> Result<(), String> {
    off_the_main_thread("open", config_dir(&app_handle)?, |dir| {
        match location_in(dir).map_err(|e| e.to_string())? {
            Location::File(file) => reveal_item_in_dir(file),
            Location::Folder(dir) => open_path(dir, None::<&str>),
        }
        .map_err(|e| e.to_string())
    })
    .await?
}

/// 課題局面を読み込む。ファイルがない場合は0件を返す。
#[tauri::command]
pub async fn load_study_positions(app_handle: AppHandle) -> Result<StudyPositionsFile, String> {
    off_the_main_thread("load", study_dir(&app_handle)?, study::load_from)
        .await?
        .map_err(|e| e.to_string())
}

/// 課題局面のファイルの全体を置き換える。
#[tauri::command]
pub fn save_study_positions(
    app_handle: AppHandle,
    input: StudyPositionsFile,
) -> Result<(), String> {
    study::save_to(&study_dir(&app_handle)?, &input).map_err(|e| e.to_string())
}

/// アプリの更新の確認の記録を読み込む。読み取れない場合は既定値を返す。
#[tauri::command]
pub async fn load_updater_state(app_handle: AppHandle) -> Result<UpdaterState, String> {
    off_the_main_thread("load", config_dir(&app_handle)?, updater::load_from).await
}

/// アプリの更新の確認の記録の全体を置き換える。
#[tauri::command]
pub fn save_updater_state(app_handle: AppHandle, state: UpdaterState) -> Result<(), String> {
    updater::save_to(&config_dir(&app_handle)?, &state).map_err(reason)
}
