import { useCommandHandlers } from "@/entities/keybinding";
import { useURLParams } from "@/shared/lib/router/useURLParams";

/**
 * 棋譜検索を開く操作を、作業画面に置く。既定のキーは Shift の2回押し。
 *
 * **ページのルートで1回だけ使う。** 作業画面の操作なので、別のモーダルやメニューが開いている間は開かない。
 * 開くと、そのモーダルの `modal=` を書き換えて黙って閉じることになる。
 */
export function useOpenFileSearchCommand(): void {
  const { openModal } = useURLParams();
  useCommandHandlers("workspace", { "fileSearch.open": { run: () => openModal("file-search") } });
}
