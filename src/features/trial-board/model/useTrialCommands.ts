import { useGame } from "@/entities/game";
import { useCommandHandlers } from "@/entities/keybinding";
import { usePassTurn } from "./usePassTurn";

/**
 * 検討盤の操作を、作業画面の操作として置く。押せるかはボタンと同じ答えで決める。
 *
 * **ページのルートで1回だけ使う**（`useAnalysisCommands` と同じ理由）。
 */
export function useTrialCommands(): void {
  const passTurn = usePassTurn();
  const { view, exitTrial } = useGame();

  useCommandHandlers("workspace", {
    "trial.passTurn": { run: passTurn.run, canRun: () => passTurn.refusal === null },
    "trial.exit": { run: exitTrial, canRun: () => view.trial !== null },
  });
}
