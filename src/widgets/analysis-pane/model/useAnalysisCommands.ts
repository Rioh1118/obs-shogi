import { useGamePosition } from "@/entities/game";
import { useCommandHandlers } from "@/entities/keybinding";
import { useMateSearch } from "@/entities/mate-search";
import { useBoardOrientation } from "@/features/board-orientation";
import { useEngineSfen } from "@/features/trial-board";
import { useURLParams } from "@/shared/lib/router/useURLParams";
import { canToggleMateSearch } from "@/widgets/analysis-pane/lib/mateSearchToggle";
import { useAnalysisToggle } from "@/widgets/analysis-pane/model/useAnalysisToggle";

/**
 * 検討と盤の操作のボタンと同じ働きを、作業画面の操作として置く。
 *
 * **ボタンの部品の外で、ページのルートで1回だけ使う。** ボタンの部品に置くと、部品が落ちて
 * 境界に unmount された間は ⌘T も ⌘R も効かない（仕様の AC-K16 は「棋譜を開いているとき」）。
 * 押せるかは、ボタンの `disabled` と同じ関数で決める
 */
export function useAnalysisCommands(): void {
  const view = useGamePosition();
  const { openModal } = useURLParams();
  const { toggle: togglePov } = useBoardOrientation();
  const analysis = useAnalysisToggle();
  const mate = useMateSearch();
  const hasPosition = !!view.currentSfen;
  const { sfen: engineSfen } = useEngineSfen();

  useCommandHandlers("workspace", {
    "board.togglePov": { run: togglePov, canRun: () => view.hasKifu },
    "analysis.toggle": { run: () => void analysis.run(), canRun: () => analysis.canRun },
    "mateSearch.toggle": {
      run: () => void mate.toggle(),
      canRun: () => canToggleMateSearch(mate.state, mate.availability, engineSfen),
    },
    "positionSearch.open": { run: () => openModal("position-search"), canRun: () => hasPosition },
    "studyPositionSave.open": {
      run: () => openModal("study-position-save"),
      canRun: () => hasPosition,
    },
  });
}
