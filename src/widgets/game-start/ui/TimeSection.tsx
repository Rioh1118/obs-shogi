import NumberField from "@/shared/ui/Form/NumberField";
import type { GameStartForm } from "@/widgets/game-start/lib/form";
import {
  steppedTimeField,
  TIME_CHIPS,
  withTimeField,
  type TimeControl,
  type TimeField,
} from "@/widgets/game-start/lib/timeControl";
import SegmentButton from "@/widgets/game-start/ui/SegmentButton";
import StartSection from "@/widgets/game-start/ui/StartSection";

const TIME_GROUPS: readonly {
  name: string;
  fields: readonly { field: TimeField; label: string; unit: string }[];
}[] = [
  {
    name: "持ち時間",
    fields: [
      { field: "mainHours", label: "持ち時間（時間）", unit: "時間" },
      { field: "mainMinutes", label: "持ち時間（分）", unit: "分" },
    ],
  },
  { name: "秒読み", fields: [{ field: "byoyomiSeconds", label: "秒読み（秒）", unit: "秒" }] },
  { name: "加算", fields: [{ field: "incrementSeconds", label: "加算（秒）", unit: "秒" }] },
];

type Props = Pick<GameStartForm, "time" | "chip"> & {
  problem: string | null;
  onChange: (next: Pick<GameStartForm, "time" | "chip">) => void;
};

export default function TimeSection({ time, chip, problem, onChange }: Props) {
  const handleTimeChange = (next: TimeControl | null) => {
    if (next !== null) onChange({ time: next, chip: null });
  };

  return (
    <StartSection headingId="game-start-time" heading="持ち時間">
      <div className="game-start__seg" role="group" aria-label="持ち時間のチップ">
        {TIME_CHIPS.map(({ id, label, value }) => (
          <SegmentButton
            key={id}
            on={chip === id}
            aria-pressed={chip === id}
            onClick={() => onChange({ time: value, chip: id })}
          >
            {label}
          </SegmentButton>
        ))}
      </div>
      <div className="game-start__time">
        {TIME_GROUPS.map(({ name, fields }) => (
          <div className="game-start__time-group" key={name}>
            <span className="game-start__time-label" aria-hidden="true">
              {name}
            </span>
            {fields.map(({ field, label, unit }) => (
              <NumberField
                key={field}
                id={`game-start-${field}`}
                label={label}
                unit={unit}
                value={time[field]}
                invalid={problem !== null}
                describedBy={problem ? "game-start-time-problem" : undefined}
                onChange={(text) => handleTimeChange(withTimeField(time, field, text))}
                onStep={(delta) => handleTimeChange(steppedTimeField(time, field, delta))}
              />
            ))}
          </div>
        ))}
      </div>
      {problem && (
        <p className="game-start__refusal" id="game-start-time-problem" role="alert">
          {problem}
        </p>
      )}
    </StartSection>
  );
}
