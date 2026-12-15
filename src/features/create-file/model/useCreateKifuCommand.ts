import { useCommandHandlers } from "@/entities/keybinding";
import { useURLParams } from "@/shared/lib/router/useURLParams";

/**
 * 棋譜を作成する操作を、作業画面に置く。既定のキーは ⌘N（Windows と Linux は Ctrl+N）。
 *
 * ようこそ画面の「棋譜を作成」と同じく、保存先（`dir=`）を渡さずに開く。保存先の既定はツリーのルート（`create-file.md`）。
 * **ページのルートで1回だけ使う。**
 */
export function useCreateKifuCommand(): void {
  const { openModal } = useURLParams();
  useCommandHandlers("workspace", { "kifu.create": { run: () => openModal("create-file") } });
}
