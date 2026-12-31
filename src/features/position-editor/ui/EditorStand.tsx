import { useState, type MouseEvent } from "react";
import type { JKFState } from "@/entities/kifu/model/jkf";
import {
  HAND_KINDS,
  handCount,
  type HandKind,
  type Square,
} from "@/entities/position/lib/positionDraft";
import { standRows } from "@/entities/position/lib/arrangeHand";
import PieceImage from "@/entities/position/ui/PieceImage";
import { Color } from "@/shared/lib/shogi/values";
import { turnLabel } from "@/shared/lib/turn";
import { standMark } from "@/entities/position/lib/boardMarks";
import type { Held } from "@/entities/position/lib/positionPress";

type EditorStandProps = {
  state: JKFState;
  color: Color;
  held: Held | null;
  hovered: Square | null;
  onPressStand: (color: Color, kind: HandKind | null) => void;
};

function EditorStand({ state, color, held, hovered, onPressStand }: EditorStandProps) {
  const [pressed, setPressed] = useState<{ kind: HandKind; nth: number } | null>(null);
  const heldHere = held?.from === "hand" && held.color === color ? held.kind : null;
  const isHeld = (kind: HandKind, nth: number) =>
    heldHere === kind && pressed?.kind === kind && pressed.nth === nth;
  const pieces = HAND_KINDS.flatMap((kind) =>
    Array<HandKind>(handCount(state, color, kind)).fill(kind),
  );
  const { rows, isGrouped } = standRows(pieces, color);
  const mark = standMark(state, held, hovered, color);

  const classes = [
    "pos-editor__stand",
    isGrouped && "pos-editor__stand--grouped",
    mark.drop && "pos-editor__stand--drop",
    mark.blocked && "pos-editor__stand--blocked",
    mark.dest && "pos-editor__stand--dest",
  ].filter(Boolean);

  const handleStackClick = (event: MouseEvent, kind: HandKind, nth: number) => {
    event.stopPropagation();
    setPressed({ kind, nth });
    onPressStand(color, kind);
  };

  const label = turnLabel(color);
  const isTurn = state.color === color;
  const side = color === Color.Black ? "sente" : "gote";

  return (
    <div className={`pos-editor__stand-row pos-editor__stand-row--${side}`}>
      <span className={isTurn ? "pos-editor__who--turn" : undefined}>
        {label}
        {isTurn && <span className="pos-editor__turn">手番</span>}
      </span>
      <div
        className={classes.join(" ")}
        data-color={color}
        role="group"
        aria-label={`${label}の駒台`}
        onClick={held === null ? undefined : () => onPressStand(color, null)}
      >
        {rows.map((items, i) => (
          <div key={i} className="pos-editor__stand-line">
            {items.map(({ kind, count, nth }) => (
              <span
                key={`${kind}-${nth}`}
                className={`pos-editor__stack${isHeld(kind, nth) ? " pos-editor__stack--held" : ""}`}
                data-kind={kind}
                onClick={(e) => handleStackClick(e, kind, nth)}
              >
                <PieceImage kind={kind} color={color} />
                {count > 1 && <span className="pos-editor__count">{count}</span>}
              </span>
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}

export default EditorStand;
