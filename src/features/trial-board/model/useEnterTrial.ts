import { useGame } from "@/entities/game";
import { useGameSession } from "@/entities/game-session";
import { trialEntryRefusal, type TrialEntryRefusal } from "@/features/trial-board/lib/refusals";

/** 検討盤に入る操作と、入れない理由を返す。`run` は `refusal` を検査しない。 */
export function useEnterTrial(): { run: () => void; refusal: TrialEntryRefusal | null } {
  const { view, enterTrial } = useGame();
  const { view: session } = useGameSession();
  const inGame = session.kind === "starting" || session.kind === "live";
  return { run: enterTrial, refusal: trialEntryRefusal(view.currentSfen, inGame) };
}
