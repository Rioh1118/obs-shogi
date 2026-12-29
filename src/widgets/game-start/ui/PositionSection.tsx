import type { KeyboardEvent } from "react";
import { HANDICAP_PRESETS } from "@/entities/kifu/model/handicap";
import { moveRovingFocus } from "@/shared/lib/rovingFocus";
import Select from "@/shared/ui/Form/Select";
import type { GameStartForm } from "@/widgets/game-start/lib/form";
import SegmentButton from "@/widgets/game-start/ui/SegmentButton";
import StartSection from "@/widgets/game-start/ui/StartSection";

const START_OPTIONS = [
  ["current", "今の局面"],
  ["handicap", "手合割"],
] as const;

type Props = Pick<GameStartForm, "start" | "handicap"> & {
  currentUsable: boolean;
  note: string | null;
  problem: string | null;
  onChange: (patch: Partial<Pick<GameStartForm, "start" | "handicap">>) => void;
};

export default function PositionSection({
  start,
  handicap,
  currentUsable,
  note,
  problem,
  onChange,
}: Props) {
  const handleKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const next = moveRovingFocus(e, "radio");
    if (next !== null) onChange({ start: START_OPTIONS[next][0] });
  };

  return (
    <StartSection headingId="game-start-position" heading="開始局面">
      <div
        className="game-start__seg"
        role="radiogroup"
        aria-label="開始局面"
        onKeyDown={handleKeyDown}
      >
        {START_OPTIONS.map(([value, label]) => {
          const on = start === value;
          return (
            <SegmentButton
              key={value}
              on={on}
              role="radio"
              aria-checked={on}
              tabIndex={on ? 0 : -1}
              disabled={value === "current" && !currentUsable}
              onClick={() => onChange({ start: value })}
              data-initial-focus={on ? "" : undefined}
            >
              {label}
            </SegmentButton>
          );
        })}
      </div>
      {start === "handicap" && (
        <div className="game-start__inline-field">
          <Select
            label="手合割"
            id="game-start-handicap"
            options={HANDICAP_PRESETS}
            value={handicap}
            onChange={(next) => onChange({ handicap: next })}
          />
        </div>
      )}
      {note && <p className="game-start__note">{note}</p>}
      {problem && (
        <p className="game-start__refusal" role="alert">
          {problem}
        </p>
      )}
    </StartSection>
  );
}
