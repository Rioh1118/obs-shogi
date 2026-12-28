//! macOS のメニューバー。項目の構成、muda の項目との対応、項目を押した場合の処理を隠蔽する。
//! 項目を有効にするかどうかと、項目の右に表示するキーは、ページが `update_app_menu` で送る。

#[cfg(target_os = "macos")]
use std::collections::HashMap;

#[cfg(target_os = "macos")]
use serde::{Deserialize, Serialize};
#[cfg(target_os = "macos")]
use tauri::menu::MenuItem;
#[cfg(target_os = "macos")]
use tauri::{AppHandle, Manager, Runtime};

/// 操作の項目を押した場合に、ページに発行するイベントの名前。ペイロードは操作の ID である（例: `settings.open`）。
pub const COMMAND_EVENT: &str = "app-menu-command";

// muda の `PredefinedMenuItem` の項目。項目のキーは muda が決定して、項目を押した場合の動作は AppKit が実行する。
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum Predefined {
    About,
    Services,
    Hide,
    HideOthers,
    ShowAll,
    Undo,
    Redo,
    Cut,
    Copy,
    Paste,
    SelectAll,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum Entry {
    Command {
        id: &'static str,
        label: &'static str,
    },
    Predefined {
        kind: Predefined,
        label: &'static str,
    },
    Quit {
        label: &'static str,
    },
    Separator,
}

#[cfg(target_os = "macos")]
const QUIT_ID: &str = "app-menu.quit";

const QUIT_ACCELERATOR: &str = "Command+KeyQ";

pub(crate) struct Section {
    pub title: &'static str,
    pub entries: &'static [Entry],
}

const fn command(id: &'static str, label: &'static str) -> Entry {
    Entry::Command { id, label }
}

const fn predefined(kind: Predefined, label: &'static str) -> Entry {
    Entry::Predefined { kind, label }
}

pub(crate) const LAYOUT: &[Section] = &[
    Section {
        title: "ObsShogi",
        entries: &[
            predefined(Predefined::About, "ObsShogiについて"),
            Entry::Separator,
            command("settings.open", "設定…"),
            Entry::Separator,
            predefined(Predefined::Services, "サービス"),
            Entry::Separator,
            predefined(Predefined::Hide, "ObsShogiを非表示"),
            predefined(Predefined::HideOthers, "ほかを非表示"),
            predefined(Predefined::ShowAll, "すべてを表示"),
            Entry::Separator,
            Entry::Quit {
                label: "ObsShogiを終了",
            },
        ],
    },
    Section {
        title: "ファイル",
        entries: &[
            command("kifu.create", "棋譜を作成…"),
            command("fileSearch.open", "棋譜を開く…"),
        ],
    },
    Section {
        title: "編集",
        entries: &[
            predefined(Predefined::Undo, "取り消す"),
            predefined(Predefined::Redo, "やり直す"),
            Entry::Separator,
            predefined(Predefined::Cut, "カット"),
            predefined(Predefined::Copy, "コピー"),
            predefined(Predefined::Paste, "ペースト"),
            predefined(Predefined::SelectAll, "すべてを選択"),
        ],
    },
    Section {
        title: "表示",
        entries: &[command("sidebar.toggle", "サイドバーを非表示")],
    },
    Section {
        title: "ウインドウ",
        entries: &[
            command("window.minimize", "しまう"),
            command("window.zoom", "拡大/縮小"),
        ],
    },
    Section {
        title: "ヘルプ",
        entries: &[command("guide.open", "ObsShogi ガイド")],
    },
];

#[cfg(target_os = "macos")]
struct CommandItems<R: Runtime>(HashMap<&'static str, MenuItem<R>>);

/// メニューバーを作成して、操作の項目を `app` の state に登録する。`tauri::Builder::menu` に渡す。
///
/// 操作の項目は、`update_app_menu` が状態を設定するまで、無効で、キーを表示しない。
#[cfg(target_os = "macos")]
pub fn build<R: Runtime>(app: &AppHandle<R>) -> tauri::Result<tauri::menu::Menu<R>> {
    use tauri::menu::{
        AboutMetadata, IsMenuItem, Menu, MenuItemBuilder, PredefinedMenuItem, Submenu,
    };

    let pkg = app.package_info();
    let about = AboutMetadata {
        name: Some(pkg.name.clone()),
        version: Some(pkg.version.to_string()),
        copyright: app.config().bundle.copyright.clone(),
        ..Default::default()
    };

    let mut commands = HashMap::new();
    let menu = Menu::new(app)?;
    for section in LAYOUT {
        let mut items: Vec<Box<dyn IsMenuItem<R>>> = Vec::new();
        for entry in section.entries {
            match *entry {
                Entry::Command { id, label } => {
                    let item = MenuItemBuilder::with_id(id, label)
                        .enabled(false)
                        .build(app)?;
                    commands.insert(id, item.clone());
                    items.push(Box::new(item));
                }
                Entry::Predefined { kind, label } => {
                    let text = Some(label);
                    let item = match kind {
                        Predefined::About => {
                            PredefinedMenuItem::about(app, text, Some(about.clone()))?
                        }
                        Predefined::Services => PredefinedMenuItem::services(app, text)?,
                        Predefined::Hide => PredefinedMenuItem::hide(app, text)?,
                        Predefined::HideOthers => PredefinedMenuItem::hide_others(app, text)?,
                        Predefined::ShowAll => PredefinedMenuItem::show_all(app, text)?,
                        Predefined::Undo => PredefinedMenuItem::undo(app, text)?,
                        Predefined::Redo => PredefinedMenuItem::redo(app, text)?,
                        Predefined::Cut => PredefinedMenuItem::cut(app, text)?,
                        Predefined::Copy => PredefinedMenuItem::copy(app, text)?,
                        Predefined::Paste => PredefinedMenuItem::paste(app, text)?,
                        Predefined::SelectAll => PredefinedMenuItem::select_all(app, text)?,
                    };
                    items.push(Box::new(item));
                }
                Entry::Quit { label } => {
                    let item = MenuItemBuilder::with_id(QUIT_ID, label)
                        .accelerator(QUIT_ACCELERATOR)
                        .build(app)?;
                    items.push(Box::new(item));
                }
                Entry::Separator => items.push(Box::new(PredefinedMenuItem::separator(app)?)),
            }
        }
        let refs: Vec<&dyn IsMenuItem<R>> = items.iter().map(|item| item.as_ref()).collect();
        menu.append(&Submenu::with_items(app, section.title, true, &refs)?)?;
    }

    app.manage(CommandItems(commands));
    Ok(menu)
}

/// 押した項目の操作の ID を、`COMMAND_EVENT` でページに発行する。
///
/// 終了の項目の場合は、イベントを発行しないで、ウィンドウを閉じる要求を発行する。
/// muda が定義する項目の場合は、何も実行しない。
#[cfg(target_os = "macos")]
pub fn forward<R: Runtime>(app: &AppHandle<R>, event: tauri::menu::MenuEvent) {
    use tauri::Emitter;

    let id = event.id().as_ref();
    if id == QUIT_ID {
        quit(app);
        return;
    }
    let Some(items) = app.try_state::<CommandItems<R>>() else {
        return;
    };
    if !items.0.contains_key(id) {
        return;
    }
    if let Err(error) = app.emit(COMMAND_EVENT, id) {
        log::error!(target: "obs_shogi::app_menu", "failed to forward menu item {id}: {error}");
    }
}

// muda の終了の項目（`PredefinedMenuItem::quit`）は、`NSApp terminate:` でアプリを終了する。
// 閉じる要求が発行されないので、ページは終了を中止できない。
#[cfg(target_os = "macos")]
fn quit<R: Runtime>(app: &AppHandle<R>) {
    let Some(window) = app.get_webview_window("main") else {
        app.exit(0);
        return;
    };
    if let Err(error) = window.close() {
        log::error!(target: "obs_shogi::app_menu", "failed to close the window on quit: {error}");
        app.exit(0);
    }
}

/// ページが指定する、1つの操作の項目の状態。
#[cfg(target_os = "macos")]
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CommandItemState {
    /// 操作の ID。`LAYOUT` にある ID を指定する。
    id: String,
    enabled: bool,
    /// 項目の右に表示するキー。muda の表記で指定する（例: `Command+Comma`）。`None` の場合は、キーを表示しない。
    accelerator: Option<String>,
    /// 項目の新しい語。`None` の場合は変更しない。
    text: Option<String>,
}

/// `update_app_menu` の失敗。
#[cfg(target_os = "macos")]
#[derive(Debug, thiserror::Error, Serialize)]
#[serde(
    tag = "kind",
    content = "detail",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
pub enum AppMenuError {
    /// 指定した ID の項目が、メニューにない。
    #[error("the menu has no item for command {0}")]
    UnknownCommand(String),
    #[error("failed to update menu item {id}: {message}")]
    Update { id: String, message: String },
}

/// 操作の項目の、有効と無効、キー、語を変更する。`items` にない項目は変更しない。
///
/// # エラー
///
/// 1つの項目の変更に失敗した時点で、残りの項目を変更しないで返す。変更した項目は元に戻さない。
/// `accelerator` を muda が読み取れない場合は、エラーを返さないで、キーを表示しない。
#[cfg(target_os = "macos")]
#[tauri::command]
pub fn update_app_menu<R: Runtime>(
    app: AppHandle<R>,
    items: Vec<CommandItemState>,
) -> Result<(), AppMenuError> {
    let Some(menu) = app.try_state::<CommandItems<R>>() else {
        return Ok(());
    };
    for state in items {
        let item = menu
            .0
            .get(state.id.as_str())
            .ok_or_else(|| AppMenuError::UnknownCommand(state.id.clone()))?;
        let updated = item
            .set_enabled(state.enabled)
            // Tauri の `MenuItem::set_accelerator` は、読み取れない文字列をキーの指定がないものとして処理する。
            .and_then(|()| item.set_accelerator(state.accelerator.as_deref()))
            .and_then(|()| match &state.text {
                Some(text) => item.set_text(text),
                None => Ok(()),
            });
        updated.map_err(|error| AppMenuError::Update {
            id: state.id.clone(),
            message: error.to_string(),
        })?;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn commands() -> Vec<&'static str> {
        LAYOUT
            .iter()
            .flat_map(|section| section.entries)
            .filter_map(|entry| match entry {
                Entry::Command { id, .. } => Some(*id),
                _ => None,
            })
            .collect()
    }

    fn labels() -> Vec<(&'static str, Vec<&'static str>)> {
        LAYOUT
            .iter()
            .map(|section| {
                let items = section
                    .entries
                    .iter()
                    .map(|entry| match entry {
                        Entry::Command { label, .. }
                        | Entry::Predefined { label, .. }
                        | Entry::Quit { label } => *label,
                        Entry::Separator => "—",
                    })
                    .collect();
                (section.title, items)
            })
            .collect()
    }

    fn predefined_kinds() -> Vec<Predefined> {
        LAYOUT
            .iter()
            .flat_map(|section| section.entries)
            .filter_map(|entry| match entry {
                Entry::Predefined { kind, .. } => Some(*kind),
                _ => None,
            })
            .collect()
    }

    #[test]
    fn menus_and_items_are_the_spec_table() {
        assert_eq!(
            labels(),
            [
                (
                    "ObsShogi",
                    vec![
                        "ObsShogiについて",
                        "—",
                        "設定…",
                        "—",
                        "サービス",
                        "—",
                        "ObsShogiを非表示",
                        "ほかを非表示",
                        "すべてを表示",
                        "—",
                        "ObsShogiを終了",
                    ]
                ),
                ("ファイル", vec!["棋譜を作成…", "棋譜を開く…"]),
                (
                    "編集",
                    vec![
                        "取り消す",
                        "やり直す",
                        "—",
                        "カット",
                        "コピー",
                        "ペースト",
                        "すべてを選択",
                    ]
                ),
                ("表示", vec!["サイドバーを非表示"]),
                ("ウインドウ", vec!["しまう", "拡大/縮小"]),
                ("ヘルプ", vec!["ObsShogi ガイド"]),
            ]
        );
    }

    #[test]
    fn command_items_are_the_registry_commands_in_the_spec() {
        assert_eq!(
            commands(),
            [
                "settings.open",
                "kifu.create",
                "fileSearch.open",
                "sidebar.toggle",
                "window.minimize",
                "window.zoom",
                "guide.open",
            ]
        );
    }

    #[test]
    fn edit_items_are_predefined_and_quit_is_not() {
        assert_eq!(
            predefined_kinds(),
            [
                Predefined::About,
                Predefined::Services,
                Predefined::Hide,
                Predefined::HideOthers,
                Predefined::ShowAll,
                Predefined::Undo,
                Predefined::Redo,
                Predefined::Cut,
                Predefined::Copy,
                Predefined::Paste,
                Predefined::SelectAll,
            ]
        );
    }

    #[test]
    fn the_pages_accelerators_are_readable_by_muda() {
        for text in [
            "Command+Comma",
            "Command+KeyN",
            "Command+KeyO",
            "Control+Command+KeyS",
            "Command+KeyM",
            "Shift+Command+KeyZ",
            "Alt+Command+ArrowLeft",
            "Command+F1",
            "Control+Alt+Shift+Command+Digit1",
            "Command+Slash",
            "Command+BracketLeft",
            "Command+Enter",
            QUIT_ACCELERATOR,
        ] {
            assert!(
                text.parse::<muda::accelerator::Accelerator>().is_ok(),
                "{text} を muda が読めない"
            );
        }
    }
}
