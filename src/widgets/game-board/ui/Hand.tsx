import { useMemo, useState, type MouseEvent, type PointerEvent } from "react";
import { useGame } from "@/entities/game";
import { standMark } from "@/entities/position/lib/boardMarks";
import { stackHand } from "@/entities/position/lib/stackHand";
import { handAreaMarker } from "@/features/clear-board-selection";
import { useTrialRearrange } from "@/features/trial-board";
import { Color, type Kind } from "@/shared/lib/shogi/values";
import { arrangeHand, numberPieces } from "@/widgets/game-board/lib/arrangeHand";
import HandPiece from "@/widgets/game-board/ui/HandPiece";
import "@/widgets/game-board/ui/Hand.scss";

function isOnPiece(target: EventTarget): boolean {
  return target instanceof Element && target.closest('[data-hand-piece="true"]') !== null;
}

type Props = {
  isSente: boolean;
  /** `stand` は盤の横の駒台、`strip` は盤の上下の、1列の駒台である。 */
  form?: "stand" | "strip";
};

function Hand({ isSente, form = "stand" }: Props) {
  const { state, view, selectHand, clearSelection } = useGame();
  const rearrange = useTrialRearrange();
  const [pressed, setPressed] = useState<{ kind: Kind; nth: number } | null>(null);

  const color = isSente ? Color.Black : Color.White;
  const handPieces = view.pieces?.hands[color];
  const { rows, isGrouped } = useMemo(() => {
    if (form === "strip") {
      return { rows: numberPieces([stackHand(handPieces ?? [])]), isGrouped: true };
    }
    const arranged = arrangeHand(handPieces ?? []);
    const topToBottom = isSente ? arranged.rows : [...arranged.rows].reverse();
    return { rows: numberPieces(topToBottom), isGrouped: arranged.isGrouped };
  }, [handPieces, isSente, form]);

  const { selectedPosition } = state;
  const selectedKind =
    selectedPosition?.type === "hand" && selectedPosition.color === color
      ? selectedPosition.kind
      : null;
  const isMarked = (kind: Kind, nth: number) =>
    selectedKind === kind && pressed?.kind === kind && pressed.nth === nth;

  const mark = rearrange && standMark(rearrange.position, rearrange.held, null, color);

  const handlePiecePress = (kind: Kind, nth: number) => {
    if (rearrange) {
      setPressed({ kind, nth });
      rearrange.pressStand(color, kind);
      return;
    }
    if (color !== view.currentTurn || isMarked(kind, nth)) {
      clearSelection();
      return;
    }
    setPressed({ kind, nth });
    selectHand(color, kind);
  };

  const handleAreaPointerDown = (e: PointerEvent) => {
    if (rearrange || !selectedPosition || isOnPiece(e.target)) return;
    clearSelection();
  };

  const handleAreaClick = (e: MouseEvent) => {
    if (rearrange && !isOnPiece(e.target)) rearrange.pressStand(color, null);
  };

  return (
    <div
      className={[
        "hand-container",
        isSente ? "player-hand" : "opponent-hand",
        form === "strip" && "hand-container--strip",
        isGrouped && "hand-container--grouped",
        mark?.drop && "hand-container--drop",
        mark?.dest && "hand-container--dest",
        mark?.blocked && "hand-container--blocked",
      ]
        .filter(Boolean)
        .join(" ")}
      {...handAreaMarker}
      onPointerDown={handleAreaPointerDown}
      onClick={handleAreaClick}
    >
      {rows.map((items, i) => (
        <div key={i} className="hand-row">
          {items.map(({ kind, count, nth }) => (
            <HandPiece
              key={`${kind}-${nth}`}
              kind={kind}
              color={color}
              marked={isMarked(kind, nth)}
              count={count}
              showsCount={isGrouped}
              onPress={() => handlePiecePress(kind, nth)}
            />
          ))}
        </div>
      ))}
    </div>
  );
}

export default Hand;
