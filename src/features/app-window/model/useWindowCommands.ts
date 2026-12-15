import { useCommandHandlers } from "@/entities/keybinding";
import { useWindowActions } from "@/shared/lib/useWindowActions";

/**
 * ウィンドウの操作と終了を、アプリ全体に置く。働きはタイトルバーのボタンと同じ。
 *
 * 終了もウィンドウを閉じる。ウィンドウは1つなので、閉じるボタンと同じ終わり方になる（仕様の AC-K23）。
 * macOS の終了はメニューの項目が受け、Rust がウィンドウを閉じる。どちらも閉じる要求を通るので、`CloseGuard` が確認する。
 * **ページのルートで1回だけ使う。**
 */
export function useWindowCommands(): void {
  const { minimize, toggleMaximize, close } = useWindowActions();
  useCommandHandlers("app", {
    "window.minimize": { run: minimize },
    "window.zoom": { run: toggleMaximize },
    "window.close": { run: close },
    "app.quit": { run: close },
  });
}
