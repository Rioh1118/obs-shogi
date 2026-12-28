pub mod ai_library;
#[cfg(any(target_os = "macos", test))]
pub mod app_menu;
pub mod book;
#[cfg(windows)]
mod browser_keys;
pub(crate) mod engine;
pub mod kifu;
pub mod search;
pub mod storage;
pub mod workspace;

pub use book::session::BookState;
pub use search::state::SearchState;
pub use search::store::index_store::IndexStore;

pub use engine::child::KILL_TIMEOUT;
pub use engine::game::session::{CLOSE_ABORT_TIMEOUT, CLOSE_IDLE_TIMEOUT};
pub use engine::game::stall::HARD_TURN_LIMIT;
pub use engine::game::start::START_TIMEOUT;
pub use engine::protocol::{READY_TIMEOUT, USI_OK_TIMEOUT, WRITE_TIMEOUT};
pub use engine::registry::SPAWN_TIMEOUT;

use crate::engine::state::AppState;
use std::sync::Arc;
use std::time::Duration;
use tauri::Manager;

/// アプリを終了するときに、全部の対局の終了を待つ時間の上限。
///
/// 上限を超えた対局のプロセスは、`SWEEP_TIMEOUT` の処理が終了させる。対局の上限との関係は、
/// `src-tauri/tests/engine_timeouts.rs` が検査する。
pub const CLOSE_TIMEOUT: Duration = Duration::from_secs(4);

/// アプリを終了するときに、残った全部のエンジンのプロセスの終了を待つ時間の上限。
/// `CLOSE_TIMEOUT` の待機の後に開始する。
pub const SWEEP_TIMEOUT: Duration = Duration::from_secs(4);

/// アプリを起動して、終了するまで処理を続ける。終了する前に、起動している全部のエンジンを終了させる。
///
/// # パニック
///
/// Tauri のアプリを構築できない場合にパニックする。
#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let store = Arc::new(IndexStore::default());
    let search_state = SearchState::new(store);

    let builder = tauri::Builder::default();
    // Tauri の `Builder::menu` に渡したメニューは、macOS を除く OS では、全部のウィンドウに表示される。
    #[cfg(target_os = "macos")]
    let builder = builder
        .menu(app_menu::build)
        .on_menu_event(app_menu::forward);

    builder
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_process::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(
            tauri_plugin_log::Builder::new()
                .max_file_size(engine::logging::LOG_FILE_BUDGET)
                .rotation_strategy(tauri_plugin_log::RotationStrategy::KeepOne)
                .level(log::LevelFilter::Info)
                .level_for("obs_shogi::engine", log::LevelFilter::Debug)
                .filter(|m| !m.target().starts_with("tao::"))
                .build(),
        )
        .plugin(tauri_plugin_fs::init())
        .manage(AppState::new())
        .manage(BookState::new())
        .manage(workspace::watch::WorkspaceWatch::default())
        .invoke_handler(tauri::generate_handler![
            #[cfg(target_os = "macos")]
            app_menu::update_app_menu,
            settings::commands::backup_broken_config,
            settings::commands::load_config,
            settings::commands::save_config,
            crate::workspace::commands::tree::get_file_tree,
            crate::workspace::commands::tree::workspace_watch_status,
            crate::workspace::commands::kifu::save_kifu_file,
            crate::workspace::commands::kifu::create_kifu_file,
            crate::workspace::commands::entry::create_directory,
            crate::workspace::commands::entry::delete_file,
            crate::workspace::commands::entry::delete_directory,
            settings::commands::load_presets,
            settings::commands::save_presets,
            settings::commands::load_keybindings,
            settings::commands::save_keybindings,
            settings::commands::open_keybindings_location,
            crate::workspace::commands::kifu::import_kifu_file,
            crate::workspace::commands::kifu::read_file,
            crate::workspace::commands::headers::read_kifu_headers,
            crate::kifu::commands::write_kifu_to_file,
            crate::workspace::commands::mv::mv_directory,
            crate::ai_library::commands::ensure_engines_dir,
            crate::ai_library::commands::create_ai_profile_dirs,
            crate::ai_library::commands::scan_ai_root,
            crate::workspace::commands::mv::mv_kifu_file,
            crate::workspace::commands::mv::rename_directory,
            crate::workspace::commands::mv::rename_kifu_file,
            crate::kifu::commands::convert_jkf_to_format,
            crate::kifu::commands::normalize_jkf,
            crate::engine::commands::analysis::start_analysis_engine,
            crate::engine::commands::probe::probe_engine,
            crate::engine::commands::analysis::shutdown_engine,
            crate::engine::commands::analysis::start_analysis,
            crate::engine::commands::analysis::stop_analysis,
            crate::engine::commands::analysis::start_mate_search,
            crate::engine::commands::analysis::stop_mate_search,
            crate::engine::commands::game::start_game,
            crate::engine::commands::game::submit_game_move,
            crate::engine::commands::game::continue_game,
            crate::engine::commands::game::end_game_by_rule,
            crate::engine::commands::game::resign_game,
            crate::engine::commands::game::abort_game,
            crate::engine::commands::game::close_game,
            crate::engine::commands::game::get_game_state,
            crate::engine::commands::game::list_games,
            crate::search::commands::open_project,
            crate::search::commands::search_position,
            crate::search::commands::cancel_search,
            settings::commands::load_study_positions,
            settings::commands::save_study_positions,
            settings::commands::load_updater_state,
            settings::commands::save_updater_state,
            crate::book::commands::open_book,
            crate::book::commands::lookup_book_moves,
            crate::book::commands::walk_book_lines,
            crate::book::commands::get_book_info,
            crate::book::commands::close_book,
            crate::book::commands::list_books,
            crate::book::commands::close_all_books,
        ])
        .plugin(tauri_plugin_dialog::init())
        .manage(search_state)
        .setup(|app| {
            #[cfg(windows)]
            browser_keys::disable(app.handle());

            let app_handle = app.handle().clone();
            let state = app.state::<AppState>();
            let analysis = Arc::clone(&state.analysis);

            tauri::async_runtime::spawn(async move {
                analysis
                    .set_events(Arc::new(
                        crate::engine::commands::analysis::TauriAnalysisEvents::new(app_handle),
                    ))
                    .await;
            });

            let handle = app.handle().clone();
            let query = app.state::<SearchState>().query.clone();
            tauri::async_runtime::spawn(async move {
                query.set_app_handle(handle).await;
            });

            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("error while building tauri application")
        .run(|app, event| {
            // macOS の Dock の「終了」とログアウトは、`NSApp terminate:` でアプリを終了する。
            // この場合に届くイベントは `Exit` だけで、`ExitRequested` は届かない。
            match event {
                tauri::RunEvent::ExitRequested { .. } | tauri::RunEvent::Exit => {
                    shut_down_engines(app);
                }
                _ => {}
            }
        });
}

fn shut_down_engines(app: &tauri::AppHandle) {
    static DONE: std::sync::Once = std::sync::Once::new();

    DONE.call_once(|| {
        let state = app.state::<AppState>();
        let games = Arc::clone(&state.games);
        let registry = Arc::clone(&state.registry);

        tauri::async_runtime::block_on(async move {
            match tokio::time::timeout(CLOSE_TIMEOUT, games.close_all()).await {
                Ok(left) if left.is_empty() => {}
                Ok(left) => log::warn!(
                    target: "obs_shogi::lib",
                    "shutdown: {} game(s) could not be closed: {left:?}",
                    left.len()
                ),
                Err(_) => log::warn!(
                    target: "obs_shogi::lib",
                    "shutdown: closing games timed out; falling through to the sweep"
                ),
            }

            if tokio::time::timeout(SWEEP_TIMEOUT, registry.shutdown_all())
                .await
                .is_err()
            {
                log::error!(
                    target: "obs_shogi::lib",
                    "shutdown: sweep timed out; engine processes are left running"
                );
            }
        });
    });
}
