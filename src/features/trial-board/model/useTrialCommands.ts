import { useGame } from "@/entities/game";
import { useCommandHandlers } from "@/entities/keybinding";
import { useEnterTrial } from "@/features/trial-board/model/useEnterTrial";
import { usePassTurn } from "@/features/trial-board/model/usePassTurn";
import { useRearrangeEscape } from "@/features/trial-board/model/useRearrangeEscape";

/**
 * 検討盤の操作を、作業画面の操作として置く。押せるかはボタンと同じ答えで決める。
 *
 * **ページのルートで1回だけ使う**（`useAnalysisCommands` と同じ理由）。
 * 駒を置き直している間の Esc もここで受ける。
 */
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
