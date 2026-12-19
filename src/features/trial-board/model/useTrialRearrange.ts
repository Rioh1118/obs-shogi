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

/** 駒を置き直している間の盤。押下は局面を組むタブと同じ規則で置き直しになる */
export type TrialRearrange = {
  /** 盤の局面。目印（`squareMark` / `standMark`）はこれと `held` から引く */
  position: JKFState;
  held: Held | null;
  /** 反則の局面の断りと、赤い線で囲む升 */
  inspection: PositionInspection;
  pressSquare: (sq: Square) => void;
  /** `kind` は駒台の中の駒を押したときだけ渡す。駒台の空いた所を押したら `null` */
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

/**
 * 検討盤で駒を置き直している間の盤（`docs/spec/features/trial-board.md` の「駒を置き直す」）。
 * 置き直していなければ `null`。
 *
 * 局面は検討盤の盤の局面から毎回組み、押した結果を `rearrangeTo` で検討盤へ戻す。
 * 下書きを別に持たないのは、置き直している間も「手番を渡す」と行の移動が盤の局面を変えるため
 * （2つ持つと、どちらが正しい局面か分からなくなる）。
 *
 * 裏返しの巡目は覚えない。`cycleFrom` は覚えが無くても 不成 → 成 → 相手の不成 → 相手の成 を回る。
 */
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
