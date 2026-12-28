import type { MouseEvent } from "react";
import type { JKFState } from "@/entities/kifu/model/jkf";
import { indexToCoords } from "@/entities/position/lib/boardCoords";
import { pieceAt, squareKey, type Square } from "@/entities/position/lib/positionDraft";
import { BOARD_SIZE } from "@/entities/position/model/board";
import PieceImage from "@/entities/position/ui/PieceImage";
import { squareMark } from "@/entities/position/lib/boardMarks";
import type { Held } from "@/features/position-editor/model/types";

type EditorBoardProps = {
  state: JKFState;
  held: Held | null;
  hovered: Square | null;
  illegalSquares: ReadonlySet<string>;
  onPressSquare: (sq: Square) => void;
  onFlipSquare: (sq: Square) => void;
  onHoverSquare: (sq: Square | null) => void;
};

function EditorBoard({
  state,
  held,
  hovered,
  illegalSquares,
  onPressSquare,
  onFlipSquare,
  onHoverSquare,
}: EditorBoardProps) {
  const heldFrom = held?.from === "square" ? held.sq : null;

  const handleContextMenu = (event: MouseEvent, sq: Square) => {
    event.preventDefault();
    onFlipSquare(sq);
  };

  return (
    <div className="pos-editor__board" onMouseLeave={() => onHoverSquare(null)}>
      <div className="pos-editor__grid">
        {Array.from({ length: BOARD_SIZE.TOTAL_SQUARES }, (_, index) => {
          const sq = indexToCoords(index);
          const piece = pieceAt(state, sq);
          const mark = squareMark(state, held, hovered, sq);

          const classes = [
            "pos-editor__square",
            heldFrom?.x === sq.x && heldFrom?.y === sq.y && "pos-editor__square--from",
            mark.blocked && "pos-editor__square--blocked",
            mark.takes && "pos-editor__square--takes",
            mark.swaps && "pos-editor__square--swaps",
            illegalSquares.has(squareKey(sq)) && "pos-editor__square--illegal",
          ].filter(Boolean);

          return (
            <div
              key={index}
              className={classes.join(" ")}
              data-x={sq.x}
              data-y={sq.y}
              onClick={() => onPressSquare(sq)}
              onContextMenu={(e) => handleContextMenu(e, sq)}
              onMouseEnter={() => onHoverSquare(sq)}
            >
              {piece && <PieceImage kind={piece.kind} color={piece.color} />}
            </div>
          );
        })}
      </div>
    </div>
  );
}

export default EditorBoard;
