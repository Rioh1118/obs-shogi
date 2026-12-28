import { useCommandHandlers } from "@/entities/keybinding";
import { useURLParams } from "@/shared/lib/router/useURLParams";

/** 棋譜検索を開く操作 `fileSearch.open` を、割り当ての範囲 `workspace` に登録する。 */
export function useOpenFileSearchCommand(): void {
  const { openModal } = useURLParams();
  useCommandHandlers("workspace", { "fileSearch.open": { run: () => openModal("file-search") } });
}
