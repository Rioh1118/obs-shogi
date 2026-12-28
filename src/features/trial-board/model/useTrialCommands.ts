import { useGame } from "@/entities/game";
import { useCommandHandlers } from "@/entities/keybinding";
import { useEnterTrial } from "@/features/trial-board/model/useEnterTrial";
import { usePassTurn } from "@/features/trial-board/model/usePassTurn";
import { useRearrangeEscape } from "@/features/trial-board/model/useRearrangeEscape";

/** 検討盤の4つの操作を割り当ての範囲 `workspace` に登録して、局面の編集中の Escape キーをリッスンする。 */
export function useTrialCommands(): void {
  const enter = useEnterTrial();
  const passTurn = usePassTurn();
  const { view, exitTrial, toggleRearrange } = useGame();
  const inTrial = view.trial !== null;
  useRearrangeEscape();

  useCommandHandlers("workspace", {
    "trial.enter": { run: enter.run, canRun: () => !inTrial && enter.refusal === null },
    "trial.passTurn": { run: passTurn.run, canRun: () => passTurn.refusal === null },
    "trial.rearrange": { run: toggleRearrange, canRun: () => inTrial },
    "trial.exit": { run: exitTrial, canRun: () => inTrial },
  });
}
