import type { Color } from "@/shared/lib/shogi/values";
import type { MouseEvent } from "react";
import type { JKFState } from "@/entities/kifu/model/jkf";
import {
  HAND_KINDS,
  handCount,
  type HandKind,
  type Square,
} from "@/entities/position/lib/positionDraft";
import PieceImage from "@/entities/position/ui/PieceImage";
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
  const heldHere = held?.from === "hand" && held.color === color ? held.kind : null;
  const mark = standMark(state, held, hovered, color);

  const classes = [
    "pos-editor__stand",
    mark.drop && "pos-editor__stand--drop",
    mark.blocked && "pos-editor__stand--blocked",
    mark.dest && "pos-editor__stand--dest",
  ].filter(Boolean);

  const handleStackClick = (event: MouseEvent, kind: HandKind) => {
    event.stopPropagation();
    onPressStand(color, kind);
  };

  const label = turnLabel(color);

  return (
    <div className="pos-editor__stand-row">
      <span>
        {label}
        {state.color === color && <span className="pos-editor__turn">手番</span>}
      </span>
      <div
        className={classes.join(" ")}
        data-color={color}
        role="group"
        aria-label={`${label}の駒台`}
        onClick={held === null ? undefined : () => onPressStand(color, null)}
      >
        {HAND_KINDS.map((kind) => {
          const count = handCount(state, color, kind);
          if (count === 0) return null;

          return (
            <span
              key={kind}
              className={`pos-editor__stack${heldHere === kind ? " pos-editor__stack--held" : ""}`}
              data-kind={kind}
              onClick={(e) => handleStackClick(e, kind)}
            >
              <PieceImage kind={kind} color={color} />
              {count > 1 && <span className="pos-editor__count">{count}</span>}
            </span>
          );
        })}
      </div>
    </div>
  );
}

export default EditorStand;
