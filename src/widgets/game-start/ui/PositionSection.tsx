import { HANDICAP_PRESETS } from "@/entities/kifu/model/handicap";
import Select from "@/shared/ui/Form/Select";
import type { GameStartForm } from "@/widgets/game-start/lib/form";
import type { CurrentPosition } from "@/widgets/game-start/model/useCurrentPosition";

const CURRENT = "current";

type Props = Pick<GameStartForm, "start" | "handicap"> & {
  current: CurrentPosition;
  problem: string | null;
  onChange: (patch: Partial<Pick<GameStartForm, "start" | "handicap">>) => void;
};

export default function PositionSection({ start, handicap, current, problem, onChange }: Props) {
  const options = current.usable
    ? [{ value: CURRENT, label: current.label } as const, ...HANDICAP_PRESETS]
    : HANDICAP_PRESETS;

  return (
    <div className="game-start__section">
      <Select
        label="開始局面"
        id="game-start-position"
        options={options}
        value={start === CURRENT ? CURRENT : handicap}
        onChange={(next) =>
          onChange(next === CURRENT ? { start: CURRENT } : { start: "handicap", handicap: next })
        }
      />
      {!current.usable && <p className="game-start__note">{current.note}</p>}
      {problem && (
        <p className="game-start__refusal" role="alert">
          {problem}
        </p>
      )}
    </div>
  );
}
