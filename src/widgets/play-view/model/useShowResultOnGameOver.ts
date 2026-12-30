import { useEffect, useEffectEvent } from "react";
import { useGameSession } from "@/entities/game-session";
import { useURLParams } from "@/shared/lib/router/useURLParams";

/** 対局が終局した時点で、ドックの「対局」のタブを表示する。作業画面で1か所だけで使用する。 */
export function useShowResultOnGameOver(): void {
  const { view } = useGameSession();
  const { updateParams } = useURLParams();
  const endedId = view.kind === "over" ? view.gameId : null;

  const showPlayTab = useEffectEvent(() => updateParams({ dock: "play" }));

  useEffect(() => {
    if (endedId !== null) showPlayTab();
  }, [endedId]);
}
