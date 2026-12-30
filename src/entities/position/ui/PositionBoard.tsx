import { stackHand } from "@/entities/position/lib/stackHand";
import type { PreviewData } from "@/entities/position/model/preview";
import BoardPreview from "@/entities/position/ui/BoardPreview";
import PieceImage from "@/entities/position/ui/PieceImage";
import { Color } from "@/shared/lib/shogi/values";
import { turnLabel } from "@/shared/lib/turn";
import "@/entities/position/ui/PositionBoard.scss";

type SideProps = { position: PreviewData; color: Color };

function Side({ position, color }: SideProps) {
  const label = turnLabel(color);

  return (
    <div className="position-board__side">
      <span className="position-board__who">
        {label}
        {position.turn === color && <span className="position-board__turn">手番</span>}
      </span>
      <div className="position-board__stand" role="group" aria-label={`${label}の持ち駒`}>
        {stackHand(position.hands[color]).map(({ kind, count }) => (
          <span key={kind} className="position-board__piece">
            <PieceImage kind={kind} color={color} />
            {count > 1 && <span className="position-board__count">{count}</span>}
          </span>
        ))}
      </div>
    </div>
  );
}

/** 操作できない盤と、盤の上下の駒台。使用する側が、盤の幅を CSS 変数の `--board-w` で指定する。 */
export default function PositionBoard({ position }: { position: PreviewData }) {
  return (
    <div className="position-board">
      <Side position={position} color={Color.White} />
      <BoardPreview pieces={position.board} />
      <Side position={position} color={Color.Black} />
    </div>
  );
}
