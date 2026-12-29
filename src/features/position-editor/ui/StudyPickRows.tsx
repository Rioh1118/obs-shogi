import { useEffect, type MouseEvent } from "react";
import {
  studyPositionStateLabel,
  type StudyPosition,
} from "@/entities/study-positions/model/types";
import type { StudyChoice } from "@/features/position-editor/model/useStudyPicker";

const rowId = (position: StudyPosition) => `pos-editor-study-${position.id}`;

type StudyPickRowsProps = {
  choices: StudyChoice[];
  selected: StudyChoice | null;
  /** 一覧が空の場合に表示する文 */
  emptyText: string;
  onSelect: (id: string) => void;
  onPick: (position: StudyPosition) => void;
};

function StudyPickRows({ choices, selected, emptyText, onSelect, onPick }: StudyPickRowsProps) {
  const selectedRowId = selected ? rowId(selected.position) : undefined;

  // ブラウザは `aria-activedescendant` で指定した要素をスクロールしないので、スクリプトでスクロールする。
  // https://www.w3.org/WAI/ARIA/apg/practices/keyboard-interface/#kbd_focus_activedescendant
  useEffect(() => {
    if (!selectedRowId) return;
    document.getElementById(selectedRowId)?.scrollIntoView({ block: "nearest" });
  }, [selectedRowId]);

  return (
    <div
      className="pos-editor__picker-rows"
      role="listbox"
      aria-label="課題局面"
      aria-activedescendant={selectedRowId}
    >
      {choices.length === 0 && <p className="pos-editor__picker-empty">{emptyText}</p>}
      {choices.map((choice) => (
        <StudyPickRow
          key={choice.position.id}
          choice={choice}
          isSelected={choice === selected}
          onSelect={onSelect}
          onPick={onPick}
        />
      ))}
    </div>
  );
}

type StudyPickRowProps = Pick<StudyPickRowsProps, "onSelect" | "onPick"> & {
  choice: StudyChoice;
  isSelected: boolean;
};

function StudyPickRow({
  choice: { position, isBroken },
  isSelected,
  onSelect,
  onPick,
}: StudyPickRowProps) {
  const classes = [
    "pos-editor__picker-row",
    isSelected && "is-looking",
    isBroken && "is-broken",
  ].filter(Boolean);

  const handleClick = (e: MouseEvent) => {
    if (e.detail >= 2 && isSelected) onPick(position);
    else onSelect(position.id);
  };

  return (
    <div
      id={rowId(position)}
      className={classes.join(" ")}
      role="option"
      aria-selected={isSelected}
      aria-disabled={isBroken}
      title={isBroken ? "保存されている局面の綴りが壊れていて、盤に載せられません" : undefined}
      onClick={isBroken ? undefined : handleClick}
    >
      <span className="pos-editor__picker-label">{position.label || "（タイトルなし）"}</span>
      <span className="pos-editor__picker-state">
        {isBroken ? "読めません" : studyPositionStateLabel(position.state)}
      </span>
    </div>
  );
}

export default StudyPickRows;
