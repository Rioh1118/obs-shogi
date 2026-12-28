import { useCommandHandlers } from "@/entities/keybinding";
import { useWindowActions } from "@/shared/lib/useWindowActions";

/** ウィンドウの操作とアプリの終了を、割り当ての範囲 `app` に登録する。 */
export function useWindowCommands(): void {
  const { minimize, toggleMaximize, close } = useWindowActions();
  useCommandHandlers("app", {
    "window.minimize": { run: minimize },
    "window.zoom": { run: toggleMaximize },
    "window.close": { run: close },
    "app.quit": { run: close },
  });
}
