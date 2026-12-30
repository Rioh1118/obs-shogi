import { toOptionValues } from "@/entities/engine";
import { runtimeConfigOf, type EnginePreset } from "@/entities/engine-presets";
import type { GameStartRequest, Side } from "@/entities/game-session";
import { MAX_NAME_BYTES } from "@/shared/api/wire.gen";

type PlayerSpec = GameStartRequest["settings"]["black"];

/** 選択した対局者。`label` は、プリセットを削除した後も表示する、選択した時点の名前である。 */
export type PlayerChoice = { kind: "human" } | { kind: "engine"; presetId: string; label: string };

export const HUMAN_PLAYER: PlayerChoice = { kind: "human" };

export type Players = Record<Side, { choice: PlayerChoice; humanName: string }>;

export const NAME_TOO_LONG_MESSAGE = "名前が長すぎます（全角で42文字まで）";

export const PRESET_NAME_TOO_LONG_MESSAGE =
  "プリセットの名前が長すぎます（全角で42文字まで）。「設定」の「エンジン」タブで短くしてください";

export const PRESET_UNAVAILABLE_MESSAGE =
  "このプリセットは削除されたか、エンジン設定が揃っていません。ほかの対局者を選択するか、「設定」の「エンジン」タブで直してください";

export function isNameTooLong(name: string): boolean {
  return new TextEncoder().encode(name).length > MAX_NAME_BYTES;
}

function playablePreset(
  choice: Extract<PlayerChoice, { kind: "engine" }>,
  presets: readonly EnginePreset[],
): EnginePreset | null {
  const preset = presets.find((candidate) => candidate.id === choice.presetId);
  return preset !== undefined && runtimeConfigOf(preset) !== null ? preset : null;
}

/** 対局者の入力欄に表示するエラーの文を返す。問題がない場合は `null` を返す。 */
export function playerProblem(
  player: Players[Side],
  presets: readonly EnginePreset[],
): string | null {
  if (player.choice.kind === "human") {
    return isNameTooLong(player.humanName.trim()) ? NAME_TOO_LONG_MESSAGE : null;
  }
  const preset = playablePreset(player.choice, presets);
  if (preset === null) return PRESET_UNAVAILABLE_MESSAGE;
  return isNameTooLong(preset.label) ? PRESET_NAME_TOO_LONG_MESSAGE : null;
}

/** Rust に渡す対局者を返す。プリセットがない場合と、設定が不足している場合は `null` を返す。 */
export function playerSpecOf(
  player: Players[Side],
  presets: readonly EnginePreset[],
): PlayerSpec | null {
  if (player.choice.kind === "human") return { kind: "human", name: player.humanName.trim() };

  const preset = playablePreset(player.choice, presets);
  const config = preset === null ? null : runtimeConfigOf(preset);
  if (preset === null || config === null) return null;

  const name = preset.label;
  return {
    kind: "engine",
    name,
    enginePath: config.enginePath,
    options: toOptionValues(config),
    evalPath: config.evalPath,
    book: config.book,
    ponder: false,
  };
}

/** 対局に必要な設定が全部あるプリセットだけを返す。 */
function playablePresets(presets: readonly EnginePreset[]): EnginePreset[] {
  return presets.filter((preset) => runtimeConfigOf(preset) !== null);
}

export function hasPlayablePreset(presets: readonly EnginePreset[]): boolean {
  return playablePresets(presets).length > 0;
}

export function defaultPlayers(presets: readonly EnginePreset[]): Players {
  const [first] = playablePresets(presets);
  return {
    black: { choice: HUMAN_PLAYER, humanName: "" },
    white: {
      choice: first ? { kind: "engine", presetId: first.id, label: first.label } : HUMAN_PLAYER,
      humanName: "",
    },
  };
}

export function swappedPlayers(players: Players): Players {
  return { black: players.white, white: players.black };
}

const HUMAN_VALUE = "human";

export function choiceValueOf(choice: PlayerChoice): string {
  return choice.kind === "human" ? HUMAN_VALUE : choice.presetId;
}

/** `playerOptions` の `value` を、対局者に変換する。ない値は人にする。 */
export function choiceOfValue(value: string, presets: readonly EnginePreset[]): PlayerChoice {
  const preset = presets.find((candidate) => candidate.id === value);
  if (value === HUMAN_VALUE || preset === undefined) return HUMAN_PLAYER;
  return { kind: "engine", presetId: preset.id, label: preset.label };
}

/** 対局者の選択肢を返す。選択しているプリセットを使用できない場合は、使えないことを示す項目を追加する。 */
export function playerOptions(
  choice: PlayerChoice,
  presets: readonly EnginePreset[],
): { value: string; label: string }[] {
  const options = [
    { value: HUMAN_VALUE, label: "人" },
    ...playablePresets(presets).map(({ id, label }) => ({ value: id, label })),
  ];
  if (choice.kind === "engine" && !options.some((option) => option.value === choice.presetId)) {
    options.push({ value: choice.presetId, label: `${choice.label}（使えません）` });
  }
  return options;
}
