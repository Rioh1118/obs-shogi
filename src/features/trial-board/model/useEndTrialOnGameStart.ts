import { useEffect } from "react";
import { useGame } from "@/entities/game";
import { useGameSession } from "@/entities/game-session";

/**
 * 対局を始めたら検討盤を終える。対局を始めている間と対局中は検討盤を使えない（仕様の判断 S5）。
 *
 * 記録先が盤に載れば `game_loaded` で終わるが、載らない経路でもここで終える。
 * **ページのルートで1回だけ使う。**
 */
export function useEndTrialOnGameStart(): void {
  const { view: session } = useGameSession();
  const { exitTrial } = useGame();
  const inGame = session.kind === "starting" || session.kind === "live";

  useEffect(() => {
    if (inGame) exitTrial();
  }, [inGame, exitTrial]);
}
