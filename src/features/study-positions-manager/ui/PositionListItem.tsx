import { memo } from "react";
import {
  studyPositionStateLabel,
  type StudyPosition,
} from "@/entities/study-positions/model/types";
import { formatShortDate } from "@/shared/lib/date";
import { turnTextOf } from "@/features/study-positions-manager/lib/turnText";
import "@/features/study-positions-manager/ui/PositionListItem.scss";

const SHOWN_TAGS = 2;

type Props = {
  position: StudyPosition;
  selected: boolean;
  onSelect: (id: string) => void;
};

function PositionListItem({ position, selected, onSelect }: Props) {
  const turnText = turnTextOf(position.sfen);
  const hiddenTags = position.tags.length - SHOWN_TAGS;

  return (
    <div
      className={`sp-list-item ${selected ? "sp-list-item--selected" : ""}`}
      onClick={() => onSelect(position.id)}
      role="option"
      aria-selected={selected}
    >
      <span className="sp-list-item__label">{position.label || "（タイトルなし）"}</span>
      <span className="sp-list-item__date">{formatShortDate(position.updatedAt)}</span>

      <span className="sp-list-item__tags">
        <span className="sp-list-item__state">{studyPositionStateLabel(position.state)}</span>
        {position.tags.slice(0, SHOWN_TAGS).map((tag) => (
          <span key={tag} className="sp-list-item__tag">
            #{tag}
          </span>
        ))}
        {hiddenTags > 0 && <span className="sp-list-item__tagMore">+{hiddenTags}</span>}
      </span>
      {turnText && <span className="sp-list-item__meta">{turnText}</span>}
    </div>
  );
}

export default memo(PositionListItem);
