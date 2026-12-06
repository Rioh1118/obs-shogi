import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";

/**
 * 操作の項目を押したときに Rust が送るイベントの名前。`src-tauri/src/app_menu.rs` の `COMMAND_EVENT` の写し。
 * 一致は `__tests__/appMenuWire.ratchet.test.ts` が見る
 */
const EVT_APP_MENU_COMMAND = "app-menu-command" as const;

/** macOS のメニューの操作の項目の、いまの状態。Rust の `CommandItemState` と同じ形 */
export type CommandItemState = {
  id: string;
  /** 押せるか。押せなければ灰色 */
  enabled: boolean;
  /** 右に出すキー（`Command+Comma`）。`null` なら出さない */
  accelerator: string | null;
  /** 語を変えるときだけ。`null` ならメニューが持つ語のまま */
  text: string | null;
};

/** メニューの操作の項目の状態を変える。macOS でだけ呼ぶ。ほかの OS にはこのコマンドが無く、呼ぶと失敗する */
export async function updateAppMenu(items: CommandItemState[]): Promise<void> {
  await invoke("update_app_menu", { items });
}

/** メニューの操作の項目を押したら、その操作の ID を渡す */
export function listenAppMenuCommand(onCommand: (id: string) => void): Promise<() => void> {
  return listen<string>(EVT_APP_MENU_COMMAND, (event) => onCommand(event.payload));
}
