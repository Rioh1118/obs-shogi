import { useEffect } from "react";
import { useGame } from "@/entities/game";
import { useGameSession } from "@/entities/game-session";

/** 対局の開始の処理が始まった時点で、検討盤を終了する。作業画面で1か所だけで使用する。 */
export function useEndTrialOnGameStart(): void {
  const { view: session } = useGameSession();
  const { exitTrial } = useGame();
  const inGame = session.kind === "starting" || session.kind === "live";

  useEffect(() => {
    if (inGame) exitTrial();
  }, [inGame, exitTrial]);
}
