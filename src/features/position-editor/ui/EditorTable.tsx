import { useState } from "react";
import { pieceAt, type Square } from "@/entities/position/lib/positionDraft";
import { Color } from "@/shared/lib/shogi/values";
import type { PositionDraft } from "@/features/position-editor/model/usePositionDraft";
import EditorBoard from "@/features/position-editor/ui/EditorBoard";
import EditorGhost from "@/features/position-editor/ui/EditorGhost";
import EditorStand from "@/features/position-editor/ui/EditorStand";
import EditorTurn from "@/features/position-editor/ui/EditorTurn";

type EditorTableProps = {
  draft: PositionDraft;
  illegalSquares: ReadonlySet<string>;
};

/** 盤、2つの駒台、手番と、ポインタの位置に表示する、選択している駒 */
function EditorTable({ draft, illegalSquares }: EditorTableProps) {
  const { state, held, pressSquare, pressStand, flipSquare, toggleTurn } = draft;
  const [hovered, setHovered] = useState<Square | null>(null);

  const heldPiece = held?.from === "square" ? pieceAt(state, held.sq) : held;
  const stand = { state, held, hovered, onPressStand: pressStand };

  return (
    <>
      <div className="pos-editor__position">
        <div className="pos-editor__table">
          <EditorStand {...stand} color={Color.White} />
          <EditorTurn color={state.color} onToggle={toggleTurn} />
          <EditorBoard
            state={state}
            held={held}
            hovered={hovered}
            illegalSquares={illegalSquares}
            onPressSquare={pressSquare}
            onFlipSquare={flipSquare}
            onHoverSquare={setHovered}
          />
          <EditorStand {...stand} color={Color.Black} />
        </div>
      </div>

      {heldPiece && <EditorGhost kind={heldPiece.kind} color={heldPiece.color} />}
    </>
  );
}

export default EditorTable;
