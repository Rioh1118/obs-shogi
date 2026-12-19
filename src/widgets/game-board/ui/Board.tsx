import { Color, type Kind } from "@/shared/lib/shogi/values";
import Square from "@/widgets/game-board/ui/Square";
import { indexToCoords } from "@/entities/position/lib/boardCoords";
import { BOARD_SIZE } from "@/entities/position/model/board";
import "@/widgets/game-board/ui/Board.scss";
import PieceImage from "@/entities/position/ui/PieceImage";
import { useEffect, useState } from "react";
import PromotionDialog from "@/widgets/game-board/ui/PromotionDialog";
import { useGame } from "@/entities/game";
import { squareMark } from "@/entities/position/lib/boardMarks";
import { squareKey, type Square as SquareCoords } from "@/entities/position/lib/positionDraft";
import { useTrialRearrange } from "@/features/trial-board";

/**
 * 9×9の升。押下を選択と着手へ渡す。
 *
 * 成るか選べる手では移動先の升に成りの選択肢を出し、答えを待ってから指す。
 * 成るしかない手は聞かずに成る。
 *
 * 検討盤で駒を置き直している間は、押下を指し手でなく置き直しへ渡し、右クリックで駒を裏返す。
 * 重ねる予告と置けない升の目印は、局面を組むタブと同じ判定（`squareMark`）から引く。
 */
function Board() {
  const { state, view, selectSquare, clearSelection } = useGame();
  const rearrange = useTrialRearrange();
  const [hovered, setHovered] = useState<SquareCoords | null>(null);

  const pieces = view.pieces;
  const currentSfen = view.currentSfen;
  const selectedPosition = state.selectedPosition;
  const legalMoves = view.legalMoves;
  const lastMove = view.lastMove;

  const [pendingPromotion, setPendingPromotion] = useState<{
    x: number;
    y: number;
    kind: Kind;
    color: Color;
    sfen: string | null;
    inTrial: boolean;
    resolve: (promote: boolean) => void;
  } | null>(null);

  // 待っている間に別の操作で局面が動いたら、選択肢と選択を消す。見るのは盤の局面と検討盤にいるかで、手数では見ない。
  // 検討盤の行を移っても棋譜の手数は変わらない
  const inTrial = view.trial !== null;
  useEffect(() => {
    if (
      pendingPromotion &&
      pieces &&
      (currentSfen !== pendingPromotion.sfen || inTrial !== pendingPromotion.inTrial)
    ) {
      setPendingPromotion(null);
      clearSelection();
    }
  }, [pendingPromotion, currentSfen, inTrial, pieces, clearSelection]);

  // 成るかを選んでいる間に駒の置き直しを始めたら、選択肢を閉じる。開いたままだと、
  // 選択肢を押した操作が置き直しの升の押下として扱われる。
  // 待っている約束は解決しない。解決すると、置き直す前に作った `selectSquare` で手を指してしまう
  const rearranging = rearrange !== null;
  useEffect(() => {
    if (rearranging && pendingPromotion) setPendingPromotion(null);
  }, [rearranging, pendingPromotion]);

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

  const handleSquareClick = async (x: number, y: number) => {
    if (rearrange) {
      rearrange.pressSquare({ x, y });
      return;
    }
    if (pendingPromotion) {
      return;
    }

    if (selectedPosition?.type === "square") {
      if (selectedPosition.x === x && selectedPosition.y === y) {
        clearSelection();
        return;
      }

      const targetMove = legalMoves.find((move) => move.to.x === x && move.to.y === y);

      if (targetMove) {
        const fromPiece = pieceAt(selectedPosition.x, selectedPosition.y);
        if (!fromPiece) return;

        let promote: boolean | undefined = undefined;

        if (targetMove.promotion === "forced") {
          promote = true;
        } else if (targetMove.promotion === "optional") {
          promote = await new Promise((resolve) => {
            setPendingPromotion({
              x,
              y,
              kind: fromPiece.kind,
              color: fromPiece.color,
              sfen: currentSfen,
              inTrial,
              resolve,
            });
          });
        }

        selectSquare(x, y, promote);
        return;
      }
    }
    selectSquare(x, y);
  };

  const handleChoosePromotion = (promote: boolean) => {
    pendingPromotion?.resolve(promote);
    setTimeout(() => setPendingPromotion(null), 0);
  };

  const squares = Array.from({ length: BOARD_SIZE.TOTAL_SQUARES }, (_, index) => {
    const { x, y } = indexToCoords(index);
    const piece = pieceAt(x, y);
    const isPromotionSquare =
      pendingPromotion !== null && pendingPromotion.x === x && pendingPromotion.y === y;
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
            kind={pendingPromotion.kind}
            color={pendingPromotion.color}
            onChoose={handleChoosePromotion}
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
