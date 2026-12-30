import NumberField from "@/shared/ui/Form/NumberField";
import type { GameStartForm } from "@/widgets/game-start/lib/form";
import {
  steppedTimeField,
  TIME_CHIPS,
  withTimeField,
  type TimeControl,
  type TimeField,
} from "@/widgets/game-start/lib/timeControl";
import StartSection from "@/widgets/game-start/ui/StartSection";

const TIME_FIELDS: readonly {
  field: TimeField;
  /** 入力欄の上に表示する名前。前の入力欄と同じ名前の場合は、省略する */
  caption?: string;
  label: string;
  unit: string;
}[] = [
  { field: "mainHours", caption: "持ち時間", label: "持ち時間（時間）", unit: "時間" },
  { field: "mainMinutes", label: "持ち時間（分）", unit: "分" },
  { field: "byoyomiSeconds", caption: "秒読み", label: "秒読み（秒）", unit: "秒" },
  { field: "incrementSeconds", caption: "加算", label: "加算（秒）", unit: "秒" },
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
      <div className="game-start__chips" role="group" aria-label="持ち時間の候補">
        {TIME_CHIPS.map(({ id, label, value }) => (
          <button
            key={id}
            type="button"
            className={`game-start__chip${chip === id ? " is-on" : ""}`}
            aria-pressed={chip === id}
            onClick={() => onChange({ time: value, chip: id })}
          >
            {label}
          </button>
        ))}
      </div>
      <div className="game-start__time">
        {TIME_FIELDS.map(({ field, caption, label, unit }) => (
          <div className="game-start__time-field" key={field}>
            <span className="game-start__caption" aria-hidden="true">
              {caption}
            </span>
            <NumberField
              id={`game-start-${field}`}
              label={label}
              unit={unit}
              value={time[field]}
              invalid={problem !== null}
              describedBy={problem ? "game-start-time-problem" : undefined}
              onChange={(text) => handleTimeChange(withTimeField(time, field, text))}
              onStep={(delta) => handleTimeChange(steppedTimeField(time, field, delta))}
            />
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
