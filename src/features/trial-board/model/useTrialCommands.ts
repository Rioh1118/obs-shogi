import { useGame } from "@/entities/game";
import { useCommandHandlers } from "@/entities/keybinding";
import { useEnterTrial } from "./useEnterTrial";
import { usePassTurn } from "./usePassTurn";

/**
 * 検討盤の操作を、作業画面の操作として置く。押せるかはボタンと同じ答えで決める。
 *
 * **ページのルートで1回だけ使う**（`useAnalysisCommands` と同じ理由）。
 */
export function useTrialCommands(): void {
  const enter = useEnterTrial();
  const passTurn = usePassTurn();
  const { view, exitTrial } = useGame();
  const inTrial = view.trial !== null;

  useCommandHandlers("workspace", {
    "trial.enter": { run: enter.run, canRun: () => !inTrial && enter.refusal === null },
    "trial.passTurn": { run: passTurn.run, canRun: () => passTurn.refusal === null },
    "trial.exit": { run: exitTrial, canRun: () => inTrial },
  });
}
