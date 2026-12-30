import { memo } from "react";
import {
  studyPositionStateLabel,
  type StudyPosition,
} from "@/entities/study-positions/model/types";
import { titleOf } from "@/features/study-positions-manager/lib/positionTitle";
import { tesuuTextOf } from "@/features/study-positions-manager/lib/tesuuText";
import { formatShortDate } from "@/shared/lib/date";
import "@/features/study-positions-manager/ui/PositionListItem.scss";

const SHOWN_TAGS = 2;

function tagText(tags: readonly string[]): string {
  const hidden = tags.length - SHOWN_TAGS;
  return `${tags.slice(0, SHOWN_TAGS).join("、")}${hidden > 0 ? ` +${hidden}` : ""}`;
}

type Props = {
  position: StudyPosition;
  selected: boolean;
  onSelect: (id: string) => void;
};

function PositionListItem({ position, selected, onSelect }: Props) {
  const title = titleOf(position);
  const tesuuText = tesuuTextOf(position.sfen);

  return (
    <div
      className={`sp-list-item ${selected ? "sp-list-item--selected" : ""}`}
      onClick={() => onSelect(position.id)}
      role="option"
      aria-selected={selected}
    >
      <span className="sp-list-item__label" title={title}>
        {title}
      </span>
      <span className="sp-list-item__state">{studyPositionStateLabel(position.state)}</span>

      <span className="sp-list-item__facts">
        <span>{formatShortDate(position.updatedAt)}</span>
        {tesuuText && <span className="sp-list-item__tesuu">{tesuuText}</span>}
        {position.tags.length > 0 && (
          <span className="sp-list-item__tags" title={position.tags.join("、")}>
            {tagText(position.tags)}
          </span>
        )}
      </span>
    </div>
  );
}

export default memo(PositionListItem);
