import { useEffect, useRef } from "react";
import { useFileTree } from "@/entities/file-tree";
import { useGame } from "@/entities/game";
import type { JKFData } from "@/entities/kifu/model/jkf";
import { useNotify } from "@/shared/lib/notification/useNotifications";
import { getBaseName } from "@/shared/lib/path";
import { describeKifuLoadFailure, kifuLoadFailureTier } from "@/entities/game/lib/kifuLoadFailure";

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

    const run = async () => {
      const res = await loadGame(jkfData, activeKifuPath);
      if (res.success) {
        loadedJkfDataRef.current = jkfData;
        return;
      }

      notify({
        tier: kifuLoadFailureTier(res.error),
        presentation: "modal",
        dedupeKey: `kifu-unloadable:${activeKifuPath}`,
        title: `「${getBaseName(activeKifuPath)}」を盤に並べられませんでした`,
        body:
          `${describeKifuLoadFailure(res.error)}` +
          "直してから開き直すか、別の棋譜を選択してください。" +
          "盤に前の棋譜が残っている場合、その棋譜は表示だけになり、編集しても保存されません——" +
          "続けて編集するには、その棋譜をツリーでもう一度選択してください。",
      });
    };

    void run();
  }, [activeKifuPath, jkfData, kifuFormat, loadGame, renameLoadedPath, resetGame, notify]);

  return null;
}
