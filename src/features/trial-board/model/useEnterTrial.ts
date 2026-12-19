import { useGame } from "@/entities/game";
import { useGameSession } from "@/entities/game-session";
import { trialEntryRefusal, type TrialEntryRefusal } from "@/features/trial-board/lib/refusals";

/** 「検討盤に入る」の働きと、入れない理由（入れるなら `null`） */
export function useEnterTrial(): { run: () => void; refusal: TrialEntryRefusal | null } {
  const { view, enterTrial } = useGame();
  const { view: session } = useGameSession();
  const inGame = session.kind === "starting" || session.kind === "live";
  return { run: enterTrial, refusal: trialEntryRefusal(view.currentSfen, inGame) };
}
