import { useEffect, useRef } from "react";
import { useFileTree } from "@/entities/file-tree";
import { useGame } from "@/entities/game";
import type { JKFData } from "@/entities/kifu/model/jkf";
import { useNotify } from "@/shared/lib/notification/useNotifications";
import { kifuUnloadableNotice } from "@/app/providers/bridges/kifuUnloadableNotice";

/** ファイルツリーで開いている棋譜を、盤に表示する。名前の変更では、盤の局面を変更しない。 */
export function GameFileTreeBridge() {
  const { activeKifuPath, jkfData, kifuFormat } = useFileTree();
  const { loadGame, renameLoadedPath, resetGame } = useGame();
  const { notify } = useNotify();

  const loadedJkfDataRef = useRef<JKFData | null>(null);

  useEffect(() => {
    if (!(activeKifuPath && jkfData && kifuFormat)) {
      loadedJkfDataRef.current = null;
      resetGame();
      return;
    }

    if (loadedJkfDataRef.current === jkfData) {
      renameLoadedPath(activeKifuPath);
      return;
    }

    const load = async () => {
      const loaded = await loadGame(jkfData, activeKifuPath);
      if (loaded.success) loadedJkfDataRef.current = jkfData;
      else notify(kifuUnloadableNotice(activeKifuPath, loaded.error));
    };
    void load();
  }, [activeKifuPath, jkfData, kifuFormat, loadGame, renameLoadedPath, resetGame, notify]);

  return null;
}
