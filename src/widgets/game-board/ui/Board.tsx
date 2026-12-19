import Square from "@/widgets/game-board/ui/Square";
import { indexToCoords } from "@/entities/position/lib/boardCoords";
import { BOARD_SIZE } from "@/entities/position/model/board";
import "@/widgets/game-board/ui/Board.scss";
import PieceImage from "@/entities/position/ui/PieceImage";
import { useState } from "react";
import PromotionDialog from "@/widgets/game-board/ui/PromotionDialog";
import { useGame } from "@/entities/game";
import { squareMark } from "@/entities/position/lib/boardMarks";
import { squareKey, type Square as SquareCoords } from "@/entities/position/lib/positionDraft";
import { useTrialRearrange } from "@/features/trial-board";

/**
 * 9×9の升。押下を選択と着手へ渡す。
 *
 * 成るか選べる手では、移動先の升に成りの選択肢を出す（`state.promotionAsk`）。成るしかない手は聞かずに成る。
 * 聞いている間に盤が替わったときに選択肢を消すのは `gameReducer` で、ここは見張らない。
 *
 * 検討盤で駒を置き直している間は、押下を指し手でなく置き直しへ渡し、右クリックで駒を裏返す。
 * 重ねる予告と置けない升の目印は、局面を組むタブと同じ判定（`squareMark`）から引く。
 */
function Board() {
  const { state, view, selectSquare, answerPromotion } = useGame();
  const rearrange = useTrialRearrange();
  const [hovered, setHovered] = useState<SquareCoords | null>(null);

  const pieces = view.pieces;
  const selectedPosition = state.selectedPosition;
  const legalMoves = view.legalMoves;
  const lastMove = view.lastMove;
  const promotionAsk = state.promotionAsk;

  if (!pieces) {
    return <div className="board-loading">盤面を読み込み中…</div>;
  }

  const isReachable = (x: number, y: number) => {
    return legalMoves.some((move) => move.to.x === x && move.to.y === y);
  };

  const isLastMove = (x: number, y: number) => {
    if (!lastMove) return false;
    return lastMove.to.x === x && lastMove.to.y === y;
  };

  const isSelectedSquare = (x: number, y: number) =>
    selectedPosition?.type === "square" && selectedPosition.x === x && selectedPosition.y === y;

  const pieceAt = (x: number, y: number) => pieces.board[x - 1]?.[y - 1] ?? null;

  const handleSquareClick = (x: number, y: number) => {
    if (rearrange) {
      rearrange.pressSquare({ x, y });
      return;
    }
    if (promotionAsk) return;
    selectSquare(x, y);
  };

  const squares = Array.from({ length: BOARD_SIZE.TOTAL_SQUARES }, (_, index) => {
    const { x, y } = indexToCoords(index);
    const piece = pieceAt(x, y);
    const isPromotionSquare = promotionAsk?.to.x === x && promotionAsk.to.y === y;
    const rearrangeMark = rearrange && {
      ...squareMark(rearrange.position, rearrange.held, hovered, { x, y }),
      illegal: rearrange.inspection.illegalSquares.has(squareKey({ x, y })),
    };

    return (
      <Square
        key={index}
        x={x}
        y={y}
        isSelected={isSelectedSquare(x, y)}
        isReachable={isReachable(x, y)}
        isLastMove={isLastMove(x, y)}
        rearrangeMark={rearrangeMark ?? undefined}
        onClick={() => handleSquareClick(x, y)}
        onContextMenu={
          rearrange
            ? (event) => {
                // 置き直している間の右クリックは裏返し。OS のメニューは出さない
                event.preventDefault();
                rearrange.flipSquare({ x, y });
              }
            : undefined
        }
        onMouseEnter={rearrange ? () => setHovered({ x, y }) : undefined}
      >
        {piece && <PieceImage kind={piece.kind} color={piece.color} />}
        {isPromotionSquare && (
          <PromotionDialog
            kind={promotionAsk.piece}
            color={promotionAsk.color}
            onChoose={answerPromotion}
          />
        )}
      </Square>
    );
  });

  return (
    <div className="board-container" onMouseLeave={() => setHovered(null)}>
      <div className={`position${rearrange ? " position--rearranging" : ""}`}>
        <div className="position__grid">{squares}</div>
      </div>
    </div>
  );
}

export default Board;
