import { useGame } from "@/entities/game";
import { passTurnRefusal, type PassTurnRefusal } from "@/features/trial-board/lib/refusals";

/** 「手番を渡す」の働きと、押せない理由（押せるなら `null`） */
export function usePassTurn(): { run: () => void; refusal: PassTurnRefusal | null } {
  const { view, passTurn } = useGame();
  return { run: passTurn, refusal: passTurnRefusal(view.currentSfen, view.trial !== null) };
}
