import { useGame } from "@/entities/game";
import { useGameSession } from "@/entities/game-session";
import { passTurnRefusal, type PassTurnRefusal } from "../lib/passTurnRefusal";

/** 「手番を渡す」の働きと、押せない理由（押せるなら `null`） */
export function usePassTurn(): { run: () => void; refusal: PassTurnRefusal | null } {
  const { view, passTurn } = useGame();
  const { view: session } = useGameSession();
  const inGame = session.kind === "starting" || session.kind === "live";
  return { run: passTurn, refusal: passTurnRefusal(view.currentSfen, inGame) };
}
