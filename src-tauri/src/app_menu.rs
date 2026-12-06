//! macOS のメニューバー。正本は `docs/spec/features/keybindings.md` の「macOS のメニュー」。
//!
//! 項目の並びと語はここが持つ。項目の灰色・右に出すキー・サイドバーの項目の語は、割り当てと
//! 「操作ができる状態か」を持つページが `update_app_menu` で送る（`src/entities/keybinding/model/appMenu.ts`）。
//! 操作の項目を押すと、操作の ID を [`COMMAND_EVENT`] で送り、ページがキーと同じ判定で操作を呼ぶ。
//!
//! Windows と Linux にはメニューを付けない（仕様の判断 K12）。このモジュールは macOS とテストでだけ組み、
//! メニューを組んで動かす所（`build`・`forward`・`update_app_menu`）は macOS だけにある。

#[cfg(target_os = "macos")]
use std::collections::HashMap;

#[cfg(target_os = "macos")]
use serde::{Deserialize, Serialize};
#[cfg(target_os = "macos")]
use tauri::menu::MenuItem;
#[cfg(target_os = "macos")]
use tauri::{AppHandle, Manager, Runtime};

/// 操作の項目を押したときにページへ送るイベントの名前。中身は操作の ID（`settings.open` など）
pub const COMMAND_EVENT: &str = "app-menu-command";

/// muda の決まった項目。キーは muda が決め（⌘H ⌥⌘H ⌘Z ⇧⌘Z ⌘X ⌘C ⌘V ⌘A）、押すと AppKit が動かす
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

/// メニューの1行
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum Entry {
    /// レジストリの操作。`id` は TS の `CommandId`。押せるかとキーはページが送るまで、押せずキーも無い
    Command {
        id: &'static str,
        label: &'static str,
    },
    Predefined {
        kind: Predefined,
        label: &'static str,
    },
    /// 終了。押すとウィンドウを閉じる。ページが閉じる要求を受けて、書き込み中と保存していない入力を確認する
    Quit {
        label: &'static str,
    },
    Separator,
}

/// 終了の項目の ID。操作の ID（`CommandItems`）と重ならない
#[cfg(target_os = "macos")]
const QUIT_ID: &str = "app-menu.quit";

/// 終了の項目のキー。ページの割り当てでは変えない（既定の表の `macosMenu`）
const QUIT_ACCELERATOR: &str = "Command+KeyQ";

/// メニューバーの1つのメニュー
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

/// メニューバーの中身。語は macOS のアプリに揃える（仕様の V6-1〜V6-4）。
///
/// **閉じる（⌘W）と全画面の項目は置かない**（仕様の判断 K14 と非ゴール）。
/// ヘルプの項目にキーを付けない。⌘? を付けると「⇧⌘/」と出て、押しても動かない（V2-15）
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

/// 操作の項目。ページが状態を送ってくるときに、ID で引く
#[cfg(target_os = "macos")]
struct CommandItems<R: Runtime>(HashMap<&'static str, MenuItem<R>>);

/// `LAYOUT` からメニューを組み、操作の項目を後で引けるように置く。`tauri::Builder::menu` に渡す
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

/// 操作の項目を押したら、操作の ID をページへ送る。決まった項目は AppKit が動かすので、ここへは来ても何もしない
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

/// ウィンドウを閉じる。`close` は × と同じ閉じる要求を出すので、ページの確認を通る。
///
/// 決まった終了の項目（`NSApp terminate:`）は `RunEvent::Exit` だけを出し、止められない。
/// ウィンドウが無いか閉じられなければ、前と同じく止めずに終わる。⌘Q で何も起きない形にはしない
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

/// ページが送る、操作の項目の1つの状態
#[cfg(target_os = "macos")]
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CommandItemState {
    /// 操作の ID
    id: String,
    /// 押せるか。押せなければ灰色
    enabled: bool,
    /// 右に出すキー（muda の書き方。`Command+Comma`）。`None` なら出さない
    accelerator: Option<String>,
    /// 語を変えるときだけ。`None` なら変えない
    text: Option<String>,
}

#[cfg(target_os = "macos")]
#[derive(Debug, thiserror::Error, Serialize)]
#[serde(
    tag = "kind",
    content = "detail",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
pub enum AppMenuError {
    /// `LAYOUT` に無い操作の ID。ページと Rust の項目がずれている
    #[error("the menu has no item for command {0}")]
    UnknownCommand(String),
    /// muda が項目の状態を変えられなかった。キーの書き方が読めないときは、ここに来ず、
    /// Tauri が黙ってキーを外す（書き方はテストの `the_pages_accelerators_are_readable_by_muda` が見る）
    #[error("failed to update menu item {id}: {message}")]
    Update { id: String, message: String },
}

/// 操作の項目の、押せるか・キー・語を変える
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

    /// メニューごとの項目の語。区切りは `—`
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

    /// 仕様の「macOS のメニュー」の表。閉じる（⌘W）と全画面の項目が無いことも、ここで固定する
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

    /// ページの `APP_MENU_COMMANDS` と同じ並び。TS 側のテスト
    /// （`src/entities/keybinding/api/__tests__/appMenuWire.ratchet.test.ts`）がこのファイルを読んで突き合わせる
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

    /// 編集の6つが決まった項目でないと、文字の欄で ⌘V も ⌘Z も効かない（V2-10）。
    /// 終了は決まった項目にしない。決まった項目は `NSApp terminate:` で終わり、閉じる前の確認を通らない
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

    /// ページ（`src/entities/keybinding/lib/menuAccelerator.ts`）が送るキーの書き方を、muda が読めること。
    /// 読めないと Tauri は黙ってキーを外し、項目の右にキーが出なくなる。並びは、既定の割り当てから出るもの全部と、
    /// 修飾キー・数字・記号・名前のあるキーの書き方の例。既定の割り当てから出るものが全部ここにあることは、
    /// `src/entities/keybinding/api/__tests__/appMenuWire.ratchet.test.ts` が見る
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
