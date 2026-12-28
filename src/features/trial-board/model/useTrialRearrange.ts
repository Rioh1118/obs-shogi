import type { Color, Kind } from "@/shared/lib/shogi/values";
import { useCallback, useMemo } from "react";
import { useGame, type SelectedPosition } from "@/entities/game";
import type { JKFState } from "@/entities/kifu/model/jkf";
import { inspectPosition, type PositionInspection } from "@/entities/position/lib/inspectPosition";
import {
  cycleOnBoard,
  isHandKind,
  pieceAt,
  stateFromSfen,
  stateToSfen,
  type Square,
} from "@/entities/position/lib/positionDraft";
import {
  pressSquareOn,
  pressStandOn,
  type Held,
  type Pressed,
} from "@/entities/position/lib/positionPress";

export type TrialRearrange = {
  position: JKFState;
  held: Held | null;
  inspection: PositionInspection;
  pressSquare: (sq: Square) => void;
  /** 駒台を押した場合の処理。`kind` が `null` の場合は、駒がない位置を押したことを示す */
  pressStand: (color: Color, kind: Kind | null) => void;
  flipSquare: (sq: Square) => void;
};

function heldOf(selected: SelectedPosition | null): Held | null {
  if (selected === null) return null;
  if (selected.type === "square") return { from: "square", sq: { x: selected.x, y: selected.y } };
  return isHandKind(selected.kind)
    ? { from: "hand", kind: selected.kind, color: selected.color }
    : null;
}

function selectionOf(held: Held | null): SelectedPosition | null {
  if (held === null) return null;
  return held.from === "square"
    ? { type: "square", x: held.sq.x, y: held.sq.y }
    : { type: "hand", color: held.color, kind: held.kind };
}

/** 検討盤の局面を編集する状態と操作を返す。編集していない場合は `null` を返す。 */
export function useTrialRearrange(): TrialRearrange | null {
  const { state, view, rearrangeTo } = useGame();
  const rearranging = view.trial?.rearranging ?? false;
  const sfen = view.currentSfen;

  const position = useMemo(
    () => (rearranging && sfen ? stateFromSfen(sfen) : null),
    [rearranging, sfen],
  );
  const inspection = useMemo(() => (position ? inspectPosition(position) : null), [position]);
  const held = heldOf(state.selectedPosition);

  const apply = useCallback(
    (from: JKFState, next: Pressed) => {
      if (sfen === null) return;
      rearrangeTo(next.state === from ? sfen : stateToSfen(next.state), selectionOf(next.held));
    },
    [sfen, rearrangeTo],
  );

  if (!position || !inspection) return null;

  return {
    position,
    held,
    inspection,
    pressSquare: (sq) => apply(position, pressSquareOn(position, held, sq)),
    pressStand: (color, kind) =>
      apply(
        position,
        pressStandOn(position, held, color, kind !== null && isHandKind(kind) ? kind : null),
      ),
    flipSquare: (sq) => {
      if (!pieceAt(position, sq)) return;
      apply(position, { state: cycleOnBoard(position, sq).state, held: null });
    },
  };
}
