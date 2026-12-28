import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";

const EVT_APP_MENU_COMMAND = "app-menu-command" as const;

/** macOS のメニューの項目の状態。`id` は操作の ID である */
export type CommandItemState = {
  id: string;
  enabled: boolean;
  /** 項目の右に表示するキー。形式は `Command+Comma` である。`null` の場合は表示しない */
  accelerator: string | null;
  /** 項目の文言。`null` の場合は、Rust が定義した文言を変更しない */
  text: string | null;
};

/** macOS のメニューの項目の状態を変更する。他の OS では reject する */
export async function updateAppMenu(items: CommandItemState[]): Promise<void> {
  await invoke("update_app_menu", { items });
}

/**
 * macOS のメニューの項目が押されたことをリッスンして、解除する関数を返す。`onCommand` には操作の
 * ID を渡す
 */
export function listenAppMenuCommand(onCommand: (id: string) => void): Promise<() => void> {
  return listen<string>(EVT_APP_MENU_COMMAND, (event) => onCommand(event.payload));
}
