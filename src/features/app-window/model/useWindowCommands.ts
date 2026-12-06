import { useCommandHandlers } from "@/entities/keybinding";
import { closeWindow, minimizeWindow, toggleMaximizeWindow } from "@/shared/api/window/appWindow";

/**
 * ウィンドウの操作と終了を、アプリ全体に置く。働きはタイトルバーのボタンと同じ。
 *
 * 終了もウィンドウを閉じる。ウィンドウは1つなので、閉じるボタンと同じ終わり方になる（仕様の AC-K23）。
 * macOS の終了はメニューの項目が受け、Rust がウィンドウを閉じる。どちらも閉じる要求を通るので、`CloseGuard` が確認する。
 * **ページの根で1回だけ使う。**
 */
export function useWindowCommands(): void {
  useCommandHandlers("app", {
    "window.minimize": { run: () => void minimizeWindow() },
    "window.zoom": { run: () => void toggleMaximizeWindow() },
    "window.close": { run: () => void closeWindow() },
    "app.quit": { run: () => void closeWindow() },
  });
}
