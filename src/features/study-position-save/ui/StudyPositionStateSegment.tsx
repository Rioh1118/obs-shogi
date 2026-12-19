import {
  STUDY_POSITION_STATES,
  type StudyPositionState,
} from "@/entities/study-positions/model/types";
import type { KeyboardEvent } from "react";
import { moveRovingFocus } from "@/shared/lib/rovingFocus";
import "@/features/study-position-save/ui/StudyPositionStateSegment.scss";

type Props = {
  value: StudyPositionState;
  onChange: (value: StudyPositionState) => void;
  disabled?: boolean;
};

export default function StudyPositionStateSegment({ value, onChange, disabled = false }: Props) {
  const handleKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const next = moveRovingFocus(e, "radio");
    if (next !== null) onChange(STUDY_POSITION_STATES[next].value);
  };

  return (
    <div className="sp-state-seg" role="radiogroup" aria-label="研究状態" onKeyDown={handleKeyDown}>
      {STUDY_POSITION_STATES.map((opt) => (
        <button
          key={opt.value}
          type="button"
          role="radio"
          aria-checked={value === opt.value}
          tabIndex={value === opt.value ? 0 : -1}
          className={`sp-state-seg__item ${value === opt.value ? "sp-state-seg__item--active" : ""}`}
          onClick={() => onChange(opt.value)}
          disabled={disabled}
        >
          {opt.label}
        </button>
      ))}
    </div>
  );
}
