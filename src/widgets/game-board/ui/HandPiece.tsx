import type { Color, Kind } from "@/shared/lib/shogi/values";
import PieceImage from "@/entities/position/ui/PieceImage";

type Props = {
  kind: Kind;
  color: Color;
  marked: boolean;
  count: number;
  /** 枚数の領域を配置する場合に true である。1枚の場合は、領域だけを配置して、数を表示しない。 */
  showsCount: boolean;
  onPress: () => void;
};

export default function HandPiece({ kind, color, marked, count, showsCount, onPress }: Props) {
  return (
    <div className="hand-stack">
      <div className={`hand-piece ${marked ? "hand-piece--selected" : ""}`} data-hand-piece="true">
        <PieceImage kind={kind} color={color} onClick={onPress} />
      </div>
      {showsCount && <span className="hand-stack__count">{count > 1 ? count : ""}</span>}
    </div>
  );
}
