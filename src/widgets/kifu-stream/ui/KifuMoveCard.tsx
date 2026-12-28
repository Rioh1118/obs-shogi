import { memo, type MouseEvent } from "react";
import { GitBranch, MessageSquare } from "lucide-react";
import type { StreamRow } from "@/entities/game";
import { otherMovesOf } from "@/widgets/kifu-stream/lib/forkOptions";
import { kifuForkMenuId, kifuRowId } from "@/widgets/kifu-stream/lib/rowId";
import "@/widgets/kifu-stream/ui/KifuMoveCard.scss";

type RowButtonProps = {
  isOpen: boolean;
  tabIndex: number;
  onPress: (button: HTMLButtonElement) => void;
};

/** 行のクリックとして処理しないで、押したボタンを渡す。 */
const pressInRow = (onPress: RowButtonProps["onPress"]) => (e: MouseEvent<HTMLButtonElement>) => {
  e.stopPropagation();
  onPress(e.currentTarget);
};

function ForkButton({ row, isOpen, tabIndex, onPress }: RowButtonProps & { row: StreamRow }) {
  const others = otherMovesOf(row);

  return (
    <button
      type="button"
      className={isOpen ? "kifu-row__fork kifu-row__fork--open" : "kifu-row__fork"}
      onClick={pressInRow(onPress)}
      tabIndex={tabIndex}
      aria-haspopup="menu"
      aria-expanded={isOpen}
      aria-controls={isOpen ? kifuForkMenuId(row.te) : undefined}
      aria-label={`分岐を選択（${row.forkCount}）`}
      title="分岐を選択"
    >
      <GitBranch className="kifu-row__icon" size={12} aria-hidden="true" />
      <span className="kifu-row__count">
        {row.selectedForkIndex === null
          ? row.forkCount
          : `${row.selectedForkIndex + 1}/${row.forkCount}`}
      </span>
      <span className="kifu-row__others" title={others.join(" ")}>
        {others.map((move, i) => (
          <span key={i}>{move} </span>
        ))}
      </span>
    </button>
  );
}

function CommentButton({ count, isOpen, tabIndex, onPress }: RowButtonProps & { count: number }) {
  const isWritten = count > 0;
  const title = isWritten ? "コメントを開く" : "コメントを追加";
  const className = [
    "kifu-row__comment",
    isWritten && "kifu-row__comment--written",
    isOpen && "kifu-row__comment--open",
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <button
      type="button"
      className={className}
      onClick={pressInRow(onPress)}
      tabIndex={tabIndex}
      aria-pressed={isOpen}
      aria-label={isWritten ? `${title}（${count}）` : title}
      title={title}
    >
      <MessageSquare className="kifu-row__icon" size={13} aria-hidden="true" />
      {isWritten && <span className="kifu-row__count">{count}</span>}
    </button>
  );
}

type Props = {
  row: StreamRow;
  isActive: boolean;
  isForkMenuOpen: boolean;
  isCommentOpen: boolean;
  onGoTo: (te: number) => void;
  onToggleForkMenu: (te: number, anchorEl: HTMLButtonElement) => void;
  onOpenComment: (row: StreamRow, anchorEl: HTMLButtonElement) => void;
  onToggleMoveMenu: (te: number, anchorRect: DOMRect) => void;
};

const SIDE_LABEL = { sente: "先手", gote: "後手", none: "" } as const;

/** 棋譜の指し手の一覧の1行。 */
const KifuMoveCard = memo(function KifuMoveCard({
  row,
  isActive,
  isForkMenuOpen,
  isCommentOpen,
  onGoTo,
  onToggleForkMenu,
  onOpenComment,
  onToggleMoveMenu,
}: Props) {
  const isStart = row.te === 0;
  const hasComment = row.commentCount > 0;
  const tabIndex = isActive ? 0 : -1;

  const handleContextMenu = (e: MouseEvent<HTMLElement>) => {
    e.preventDefault();
    onToggleMoveMenu(row.te, e.currentTarget.getBoundingClientRect());
  };

  return (
    <div
      id={kifuRowId(row.te)}
      className={isActive ? "kifu-row kifu-row--active" : "kifu-row"}
      role="row"
      aria-selected={isActive}
      onClick={() => onGoTo(row.te)}
      onContextMenu={handleContextMenu}
      title={isStart ? "開始局面へ" : `${row.te}手目へ`}
    >
      <div className="kifu-row__num" role="gridcell">
        {isStart ? "" : row.te}
      </div>

      <div
        className="kifu-row__move"
        role="gridcell"
        aria-label={isStart ? "開始局面" : `${row.te}手目、${SIDE_LABEL[row.side]}、${row.text}`}
      >
        {row.text}
      </div>

      <div className="kifu-row__extra" role="gridcell">
        {row.forkCount > 0 && (
          <ForkButton
            row={row}
            isOpen={isForkMenuOpen}
            tabIndex={tabIndex}
            onPress={(button) => onToggleForkMenu(row.te, button)}
          />
        )}

        {hasComment && !isActive && (
          <span className="kifu-row__firstLine" title={row.comment}>
            {row.comment.split("\n")[0]}
          </span>
        )}

        <CommentButton
          count={row.commentCount}
          isOpen={isCommentOpen}
          tabIndex={tabIndex}
          onPress={(button) => onOpenComment(row, button)}
        />
      </div>

      {hasComment && isActive && (
        <div className="kifu-row__memo" role="gridcell">
          {row.comment}
        </div>
      )}
    </div>
  );
});

export default KifuMoveCard;
