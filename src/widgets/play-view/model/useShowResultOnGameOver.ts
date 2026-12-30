import { useEffect, useEffectEvent } from "react";
import { useWorkspaceLayout } from "@/entities/app-config";
import { useGameSession } from "@/entities/game-session";
import { useNotify } from "@/shared/lib/notification/useNotifications";
import { useURLParams, type ModalType } from "@/shared/lib/router/useURLParams";

const SIDE_PANELS: readonly ModalType[] = ["position-search", "study-position-save", "game-start"];

/**
 * 対局が終局した時点で、ドックの「対局」のタブを表示する。作業画面で1か所だけで使用する。
 *
 * ドックが見えない間は、終局したことを通知する。局面検索のパネルがドックを隠している場合は、パネルを閉じる。
 */
export function useShowResultOnGameOver(): void {
  const { view } = useGameSession();
  const { params, updateParams, closeModal } = useURLParams();
  const { notify } = useNotify();
  const isWideBoard = useWorkspaceLayout() === "wide-board";
  const endedId = view.kind === "over" ? view.gameId : null;

  const showResult = useEffectEvent(() => {
    const { modal } = params;
    if (isWideBoard && modal === "position-search") {
      closeModal({ skipReturn: true, also: { dock: "play" } });
      return;
    }
    updateParams({ dock: "play" });
    const isDockVisible = !modal || (!isWideBoard && SIDE_PANELS.includes(modal));
    if (isDockVisible) return;
    notify({
      presentation: "toast",
      tier: "info",
      title: "対局が終了しました",
      body: "結果は「対局」のタブに表示しています。",
      autoDismiss: true,
    });
  });

  useEffect(() => {
    if (endedId !== null) showResult();
  }, [endedId]);
}
