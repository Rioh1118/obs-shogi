//! ソースコードを読み取って、型の検査と clippy が検出しない規則を検査するテスト。

mod book_entry_shape;
mod commands_are_async;
mod commands_are_registered;
mod index_writes_are_guarded;
mod kill_result_is_not_discarded;
mod layering;
mod log_line_builders;
mod production_unwrap;
mod root_guard;
mod roots;
mod scanning;
mod script_engine_is_unix_only;
mod search_emits_are_logged;
mod serde_naming;
mod state_is_announced_once;
mod tauri_commands;
mod temp_dir_names;
mod timeout_marker;
mod timeout_result;
