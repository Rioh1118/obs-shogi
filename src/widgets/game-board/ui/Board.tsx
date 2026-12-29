import { useState, type MouseEvent } from "react";
import { useGame } from "@/entities/game";
import { indexToCoords } from "@/entities/position/lib/boardCoords";
import { squareKey, type Square as SquareCoords } from "@/entities/position/lib/positionDraft";
import { BOARD_SIZE } from "@/entities/position/model/board";
import PieceImage from "@/entities/position/ui/PieceImage";
import { useTrialRearrange } from "@/features/trial-board";
import { playMarksOf, rearrangeMarksOf } from "@/widgets/game-board/lib/squareMarks";
import PromotionDialog from "@/widgets/game-board/ui/PromotionDialog";
import Square from "@/widgets/game-board/ui/Square";
import "@/widgets/game-board/ui/Board.scss";

const SQUARES = Array.from({ length: BOARD_SIZE.TOTAL_SQUARES }, (_, index) =>
  indexToCoords(index),
);

function Board() {
  const { state, view, selectSquare, answerPromotion } = useGame();
  const rearrange = useTrialRearrange();
  const [hovered, setHovered] = useState<SquareCoords | null>(null);
  const { pieces, legalMoves, lastMove } = view;
  const { selectedPosition, promotionAsk } = state;

  if (!pieces) {
    return <div className="board-loading">盤面を読み込み中…</div>;
  }

  const playMarks = playMarksOf(selectedPosition, legalMoves, lastMove);
  const rearrangeMarks = rearrange && rearrangeMarksOf(rearrange, hovered);
  const promotionKey = promotionAsk && squareKey(promotionAsk.to);

  const handlersOf = (sq: SquareCoords) => {
    if (!rearrange) {
      return { onClick: () => !promotionAsk && selectSquare(sq.x, sq.y) };
    }
    return {
      onClick: () => rearrange.pressSquare(sq),
      onContextMenu: (event: MouseEvent) => {
        event.preventDefault();
        rearrange.flipSquare(sq);
      },
      onMouseEnter: () => setHovered(sq),
    };
  };

  return (
    <div className="board-container" onMouseLeave={() => setHovered(null)}>
      <div className={`position${rearrange ? " position--rearranging" : ""}`}>
        <div className="position__grid">
          {SQUARES.map((sq) => {
            const key = squareKey(sq);
            const piece = pieces.board[sq.x - 1]?.[sq.y - 1];
            return (
              <Square
                key={key}
                x={sq.x}
                y={sq.y}
                {...playMarks(sq)}
                rearrangeMark={rearrangeMarks?.(sq)}
                {...handlersOf(sq)}
              >
                {piece && <PieceImage kind={piece.kind} color={piece.color} />}
                {promotionAsk && key === promotionKey && (
                  <PromotionDialog
                    kind={promotionAsk.piece}
                    color={promotionAsk.color}
                    onChoose={answerPromotion}
                  />
                )}
              </Square>
            );
          })}
        </div>
      </div>
    </div>
  );
}

export default Board;
