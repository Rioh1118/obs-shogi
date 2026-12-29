import type { EnginePreset } from "@/entities/engine-presets";
import { sideLabel, SIDES, type Side } from "@/entities/game-session";
import Button from "@/shared/ui/Button/Button";
import Select from "@/shared/ui/Form/Select";
import TextInput from "@/shared/ui/Form/TextInput";
import {
  choiceOfValue,
  choiceValueOf,
  playerOptions,
  swappedPlayers,
  type Players,
} from "@/widgets/game-start/lib/player";
import StartSection from "@/widgets/game-start/ui/StartSection";

type PlayerFieldProps = {
  side: Side;
  player: Players[Side];
  presets: readonly EnginePreset[];
  problem: string | null;
  onChange: (player: Players[Side]) => void;
};

function PlayerField({ side, player, presets, problem, onChange }: PlayerFieldProps) {
  const { choice, humanName } = player;
  const label = sideLabel(side);
  const problemId = `game-start-${side}-problem`;

  return (
    <div className="game-start__player">
      <div className="game-start__player-row">
        <Select
          label={label}
          id={`game-start-${side}`}
          options={playerOptions(choice, presets)}
          value={choiceValueOf(choice)}
          onChange={(value) => onChange({ ...player, choice: choiceOfValue(value, presets) })}
        />
        {choice.kind === "human" && (
          <div className="game-start__name">
            <TextInput
              label={`${label}の名前`}
              id={`game-start-${side}-name`}
              placeholder="名前（任意）"
              value={humanName}
              onChange={(event) => onChange({ ...player, humanName: event.target.value })}
              aria-invalid={problem ? true : undefined}
              aria-describedby={problem ? problemId : undefined}
            />
          </div>
        )}
      </div>
      {problem && (
        <p className="game-start__refusal" id={problemId} role="alert">
          {problem}
        </p>
      )}
    </div>
  );
}

type Props = {
  players: Players;
  presets: readonly EnginePreset[];
  problems: Record<Side, string | null>;
  onChange: (players: Players) => void;
};

export default function PlayersSection({ players, presets, problems, onChange }: Props) {
  return (
    <StartSection headingId="game-start-players" heading="対局者">
      {SIDES.map((side) => (
        <PlayerField
          key={side}
          side={side}
          player={players[side]}
          presets={presets}
          problem={problems[side]}
          onChange={(player) => onChange({ ...players, [side]: player })}
        />
      ))}
      <div>
        <Button size="sm" onClick={() => onChange(swappedPlayers(players))}>
          先後を入れ替える
        </Button>
      </div>
    </StartSection>
  );
}
