import { Color, type Kind } from "@/shared/lib/shogi/values";
import PieceImage from "@/entities/position/ui/PieceImage";
import { arrangeHand, type HandItem } from "@/widgets/game-board/lib/arrangeHand";
import "@/widgets/game-board/ui/Hand.scss";
import { useMemo, useState, type PointerEvent } from "react";
import { useGame } from "@/entities/game";
import { handAreaMarker } from "@/features/clear-board-selection";
import { standMark } from "@/entities/position/lib/boardMarks";
import { useTrialRearrange } from "@/features/trial-board";

type HandProps = {
  isSente: boolean;
};

function Hand({ isSente }: HandProps) {
  const { state, view, selectHand, clearSelection } = useGame();
  const rearrange = useTrialRearrange();
  const [markedPiece, setMarkedPiece] = useState<{
    kind: Kind;
    nth: number;
  } | null>(null);

  const hands = view.pieces?.hands;
  const currentTurn = view.currentTurn;
  const selectedPosition = state.selectedPosition;

  const color = isSente ? Color.Black : Color.White;
  const handPieces = hands?.[color];

  const { rows, isGrouped } = useMemo(() => arrangeHand(handPieces ?? []), [handPieces]);
  const shownRows = isSente ? rows : [...rows].reverse();
  const isCurrentTurn = color === currentTurn;

  const isThisHandSelected = selectedPosition?.type === "hand" && selectedPosition.color === color;

  const isMarked = (pieceKind: Kind, nth: number) => {
    return (
      isThisHandSelected &&
      selectedPosition.kind === pieceKind &&
      markedPiece?.kind === pieceKind &&
      markedPiece.nth === nth
    );
  };

  const handlePieceClick = (pieceKind: Kind, nth: number) => {
    if (rearrange) {
      setMarkedPiece({ kind: pieceKind, nth });
      rearrange.pressStand(color, pieceKind);
      return;
    }
    if (!isCurrentTurn) {
      clearSelection();
      return;
    }

    if (isMarked(pieceKind, nth)) {
      clearSelection();
      return;
    }

    setMarkedPiece({ kind: pieceKind, nth });
    selectHand(color, pieceKind);
  };

  const handleHandAreaPointerDown = (e: PointerEvent) => {
    if (rearrange || !state.selectedPosition) return;

    const el = e.target as HTMLElement | null;
    if (!el) return;

    if (el.closest('[data-hand-piece="true"]')) return;

    clearSelection();
  };

  const mark = rearrange && standMark(rearrange.position, rearrange.held, null, color);

  const seenOfKind = new Map<Kind, number>();

  const renderItem = ({ kind, count }: HandItem) => {
    const nth = seenOfKind.get(kind) ?? 0;
    seenOfKind.set(kind, nth + 1);

    return (
      <div key={`${kind}-${nth}`} className="hand-stack">
        <div
          className={`hand-piece ${isMarked(kind, nth) ? "hand-piece--selected" : ""}`}
          data-hand-piece="true"
        >
          <PieceImage kind={kind} color={color} onClick={() => handlePieceClick(kind, nth)} />
        </div>
        {isGrouped && <span className="hand-stack__count">{count > 1 ? count : ""}</span>}
      </div>
    );
  };

  return (
    <div
      className={[
        "hand-container",
        isSente ? "player-hand" : "opponent-hand",
        isGrouped ? "hand-container--grouped" : "",
        mark?.drop ? "hand-container--drop" : "",
        mark?.dest ? "hand-container--dest" : "",
        mark?.blocked ? "hand-container--blocked" : "",
      ]
        .filter(Boolean)
        .join(" ")}
      {...handAreaMarker}
      onPointerDown={handleHandAreaPointerDown}
      onClick={
        rearrange
          ? (e) => {
              if ((e.target as HTMLElement).closest('[data-hand-piece="true"]')) return;
              rearrange.pressStand(color, null);
            }
          : undefined
      }
    >
      {shownRows.map((items, i) => (
        <div key={i} className="hand-row">
          {items.map(renderItem)}
        </div>
      ))}
    </div>
  );
}

export default Hand;
