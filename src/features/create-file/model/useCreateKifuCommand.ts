import { useCommandHandlers } from "@/entities/keybinding";
import { useURLParams } from "@/shared/lib/router/useURLParams";

/** 棋譜を作成するモーダルを開く操作 `kifu.create` を、割り当ての範囲 `workspace` に登録する。 */
export function useCreateKifuCommand(): void {
  const { openModal } = useURLParams();
  useCommandHandlers("workspace", { "kifu.create": { run: () => openModal("create-file") } });
}
