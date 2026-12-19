import type { MouseEvent, ReactNode } from "react";
import "@/widgets/game-board/ui/Square.scss";
import { boardSquareMarker } from "@/features/clear-board-selection";

type SquareProps = {
  x: number;
  y: number;
  children?: ReactNode;
  isReachable?: boolean;
  isLastMove?: boolean;
  isSelected?: boolean;
  /** 駒を置き直している間の目印（`entities/position/lib/boardMarks` の `squareMark` と、反則に関わる升） */
  rearrangeMark?: { blocked: boolean; takes: boolean; swaps: boolean; illegal: boolean };
  onClick?: () => void;
  onContextMenu?: (event: MouseEvent) => void;
  onMouseEnter?: () => void;
};

function Square({
  x,
  y,
  children,
  isSelected = false,
  isReachable = false,
  isLastMove = false,
  rearrangeMark,
  onClick,
  onContextMenu,
  onMouseEnter,
}: SquareProps) {
  const classes = [
    "square",
    isReachable && "square__highlighted",
    isLastMove && "square__last-move",
    isSelected && "square--selected",
    rearrangeMark?.blocked && "square--blocked",
    rearrangeMark?.takes && "square--takes",
    rearrangeMark?.swaps && "square--swaps",
    rearrangeMark?.illegal && "square--illegal",
  ].filter(Boolean);
  return (
    <div
      className={classes.join(" ")}
      {...boardSquareMarker}
      data-x={x}
      data-y={y}
      onClick={onClick}
      onContextMenu={onContextMenu}
      onMouseEnter={onMouseEnter}
    >
      {children}
    </div>
  );
}

export default Square;
