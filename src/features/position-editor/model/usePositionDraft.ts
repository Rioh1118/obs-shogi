import { oppositeColor } from "@/shared/lib/shogi/board";
import type { Color } from "@/shared/lib/shogi/values";
import { useCallback, useMemo, useState } from "react";
import type { JKFState } from "@/entities/kifu/model/jkf";
import {
  pressSquareOn,
  pressStandOn,
  type Held,
  type Pressed,
} from "@/entities/position/lib/positionPress";
import {
  cycleOnBoard,
  pieceAt,
  serializeDraft,
  setTurn,
  squareKey,
  type CycleStep,
  type HandKind,
  type Square,
} from "@/entities/position/lib/positionDraft";

type DraftState = {
  state: JKFState;
  held: Held | null;
  cycles: ReadonlyMap<string, CycleStep>;
  baseline: string;
};

function withPressed(prev: DraftState, next: Pressed): DraftState {
  if (next.state === prev.state && next.held === prev.held) return prev;
  return { ...prev, state: next.state, held: next.held };
}

/**
 * 編集中の局面と、編集する関数を返す。`makeSeed` は、マウントした時点だけで呼び出す。
 *
 * `isDirty` は、現在の局面が、最後に設定した元の局面と異なるかどうかを示す。編集して元の局面に戻した場合は `false` である。
 */
export function usePositionDraft(makeSeed: () => JKFState) {
  const [draft, setDraft] = useState<DraftState>(() => {
    const seed = makeSeed();
    return { state: seed, held: null, cycles: new Map(), baseline: serializeDraft(seed) };
  });

  const isDirty = useMemo(
    () => serializeDraft(draft.state) !== draft.baseline,
    [draft.state, draft.baseline],
  );

  const release = useCallback(() => {
    setDraft((prev) => (prev.held === null ? prev : { ...prev, held: null }));
  }, []);

  const pressSquare = useCallback((sq: Square) => {
    setDraft((prev) => withPressed(prev, pressSquareOn(prev.state, prev.held, sq)));
  }, []);

  const pressStand = useCallback((color: Color, kind: HandKind | null) => {
    setDraft((prev) => withPressed(prev, pressStandOn(prev.state, prev.held, color, kind)));
  }, []);

  const flipSquare = useCallback((sq: Square) => {
    setDraft((prev) => {
      if (!pieceAt(prev.state, sq)) return prev;

      const key = squareKey(sq);
      const { state, step } = cycleOnBoard(prev.state, sq, prev.cycles.get(key));
      return { ...prev, state, held: null, cycles: new Map(prev.cycles).set(key, step) };
    });
  }, []);

  const toggleTurn = useCallback(() => {
    setDraft((prev) => ({
      ...prev,
      state: setTurn(prev.state, oppositeColor(prev.state.color)),
    }));
  }, []);

  const loadSeed = useCallback((next: JKFState) => {
    setDraft({ state: next, held: null, cycles: new Map(), baseline: serializeDraft(next) });
  }, []);

  return {
    state: draft.state,
    held: draft.held,
    pressSquare,
    pressStand,
    flipSquare,
    toggleTurn,
    release,
    loadSeed,
    isDirty,
  };
}

export type PositionDraft = ReturnType<typeof usePositionDraft>;
