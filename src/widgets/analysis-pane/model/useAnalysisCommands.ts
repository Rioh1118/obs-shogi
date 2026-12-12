import { useGamePosition } from "@/entities/game";
import { useCommandHandlers } from "@/entities/keybinding";
import { useMateSearch } from "@/entities/mate-search";
import { useBoardOrientation } from "@/features/board-orientation";
import { useURLParams } from "@/shared/lib/router/useURLParams";
import { canToggleMateSearch } from "../lib/mateSearchToggle";
import { useAnalysisToggle } from "./useAnalysisToggle";

/**
 * 検討ビューの操作列のボタンと同じ働きを、作業画面の操作として置く。
 *
 * **操作列の外で、ページの根で1回だけ使う。** 操作列はドックで検討のタブを選んでいる間しか描かれないので、
 * 操作列に置くと、定跡のタブの間は ⌘T も ⌘R も効かない（仕様の AC-K16 は「棋譜を開いているとき」）。
 * 押せるかは、操作列のボタンの `disabled` と同じ関数で決める
 */
export function useAnalysisCommands(): void {
  const view = useGamePosition();
  const { openModal } = useURLParams();
  const { toggle: togglePov } = useBoardOrientation();
  const analysis = useAnalysisToggle();
  const mate = useMateSearch();
  const hasPosition = !!view.currentSfen;

  useCommandHandlers("workspace", {
    "board.togglePov": { run: togglePov, canRun: () => view.hasKifu },
    "analysis.toggle": { run: () => void analysis.run(), canRun: () => analysis.canRun },
    "mateSearch.toggle": {
      run: () => void mate.toggle(),
      canRun: () => canToggleMateSearch(mate.state, mate.availability, view.currentSfen),
    },
    "positionNavigation.open": { run: () => openModal("navigation"), canRun: () => hasPosition },
    "positionSearch.open": { run: () => openModal("position-search"), canRun: () => hasPosition },
    "studyPositionSave.open": {
      run: () => openModal("study-position-save"),
      canRun: () => hasPosition,
    },
  });
}
