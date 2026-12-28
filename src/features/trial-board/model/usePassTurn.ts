import { useGame } from "@/entities/game";
import { passTurnRefusal, type PassTurnRefusal } from "@/features/trial-board/lib/refusals";

/** 手番を渡す操作と、渡せない理由を返す。`run` は `refusal` を検査しない。 */
export function usePassTurn(): { run: () => void; refusal: PassTurnRefusal | null } {
  const { view, passTurn } = useGame();
  return { run: passTurn, refusal: passTurnRefusal(view.currentSfen, view.trial !== null) };
}
