import {
  STUDY_POSITION_STATES,
  type StudyPositionState,
} from "@/entities/study-positions/model/types";
import type { KeyboardEvent } from "react";
import { moveRovingFocus } from "@/shared/lib/rovingFocus";
import "@/features/study-positions-manager/ui/StateTabNav.scss";

type Props = {
  value: StudyPositionState | null;
  onChange: (value: StudyPositionState | null) => void;
  counts: Partial<Record<StudyPositionState, number>>;
  totalCount: number;
};

const TABS: { value: StudyPositionState | null; label: string }[] = [
  { value: null, label: "全て" },
  ...STUDY_POSITION_STATES,
];

export default function StateTabNav({ value, onChange, counts, totalCount }: Props) {
  const handleKeyDown = (e: KeyboardEvent<HTMLElement>) => {
    const next = moveRovingFocus(e, "tab");
    if (next !== null) onChange(TABS[next].value);
  };

  return (
    <nav className="state-tab-nav" role="tablist" aria-label="研究状態" onKeyDown={handleKeyDown}>
      {TABS.map((tab) => {
        const count = tab.value === null ? totalCount : (counts[tab.value] ?? 0);
        const isActive = value === tab.value;
        return (
          <button
            key={tab.value ?? "all"}
            type="button"
            role="tab"
            aria-selected={isActive}
            tabIndex={isActive ? 0 : -1}
            className={`state-tab-nav__tab ${isActive ? "state-tab-nav__tab--active" : ""}`}
            onClick={() => onChange(tab.value)}
          >
            <span className="state-tab-nav__label">{tab.label}</span>
            <span className="state-tab-nav__count">{count}</span>
          </button>
        );
      })}
    </nav>
  );
}
