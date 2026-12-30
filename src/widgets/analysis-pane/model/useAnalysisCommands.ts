import { useGamePosition } from "@/entities/game";
import { useCommandHandlers } from "@/entities/keybinding";
import { useMateSearch } from "@/entities/mate-search";
import { useBoardOrientation } from "@/features/board-orientation";
import { usePositionSearchToggle } from "@/features/position-search/model/usePositionSearchToggle";
import { useEngineSfen } from "@/features/trial-board";
import { useURLParams } from "@/shared/lib/router/useURLParams";
import { canToggleMateSearch } from "@/widgets/analysis-pane/lib/mateSearchToggle";
import { useAnalysisToggle } from "@/widgets/analysis-pane/model/useAnalysisToggle";

/** 検討と盤の操作を、キーを割り当てる操作として登録する。1つの画面で1回だけ呼び出す。 */
export function useAnalysisCommands(): void {
  const view = useGamePosition();
  const { openModal } = useURLParams();
  const { toggle: togglePov } = useBoardOrientation();
  const analysis = useAnalysisToggle();
  const mate = useMateSearch();
  const positionSearch = usePositionSearchToggle();
  const hasPosition = !!view.currentSfen;
  const { sfen: engineSfen } = useEngineSfen();

  useCommandHandlers("workspace", {
    "board.togglePov": { run: togglePov, canRun: () => view.hasKifu },
    "analysis.toggle": { run: () => void analysis.run(), canRun: () => analysis.canRun },
    "mateSearch.toggle": {
      run: () => void mate.toggle(),
      canRun: () => canToggleMateSearch(mate.state, mate.availability, engineSfen),
    },
    "positionSearch.open": { run: positionSearch.toggle, canRun: () => hasPosition },
    "studyPositionSave.open": {
      run: () => openModal("study-position-save"),
      canRun: () => hasPosition,
    },
  });
}
