import { useCallback } from "react";
import type { PointerEvent } from "react";
import { useGame } from "@/entities/game";
import { INSIDE_BOARD_SELECTOR } from "@/features/clear-board-selection/lib/boardMarkers";

/** 盤の升と駒台の外を押した場合に、駒の選択を解除するイベントハンドラを返す。 */
export function useClearBoardSelection() {
  const { state, clearSelection } = useGame();
  const hasSelection = state.selectedPosition !== null;

  return useCallback(
    (e: PointerEvent) => {
      if (!hasSelection) return;

      const el = e.target as HTMLElement | null;
      if (!el) return;
      if (el.closest(INSIDE_BOARD_SELECTOR)) return;

      clearSelection();
    },
    [hasSelection, clearSelection],
  );
}
