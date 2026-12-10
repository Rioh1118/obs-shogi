import { toOptionValues } from "@/entities/engine";
import { MULTIPV_OPTION, runtimeConfigOf, type EnginePreset } from "@/entities/engine-presets";
import type { GameStartRequest, Side } from "@/entities/game-session";

type PlayerSpec = GameStartRequest["settings"]["black"];

/**
 * 対局者として選べるもの。エンジンはプリセットの ID と、選んだ時の名前を持つ。
 *
 * 名前を持つのは、開いている間にプリセットが消えても、選択の欄に何を選んでいたかを出すため。
 */
export type PlayerChoice = { kind: "human" } | { kind: "engine"; presetId: string; label: string };

export const HUMAN_PLAYER: PlayerChoice = { kind: "human" };

/** 先手と後手の対局者と、人の名前 */
export type Players = Record<Side, { choice: PlayerChoice; humanName: string }>;

/**
 * 対局者の名前の上限（UTF-8 のバイト数）。Rust の `MAX_NAME_BYTES` の写しで、一致は
 * `src/__tests__/timeLimitCap.test.ts` が見る。超えると `start_game` が断る。
 */
const MAX_NAME_BYTES = 128;

export const NAME_TOO_LONG_MESSAGE = "名前が長すぎます（全角で42文字まで）";

/** エンジンの対局者はプリセットの名前を対局者名として送るので、同じ上限が掛かる */
export const PRESET_NAME_TOO_LONG_MESSAGE =
  "プリセットの名前が長すぎます（全角で42文字まで）。設定の「エンジン」で短くしてください";

export const PRESET_UNAVAILABLE_MESSAGE =
  "このプリセットは削除されたか、エンジン設定が揃っていません。ほかの対局者を選択するか、設定の「エンジン」で直してください";

/** 対局へ持ち込まない検討の値。`MultiPV` は 1 にする（仕様の「対局者のプリセットから送るもの」） */
const PLAY_OVERRIDES: Readonly<Record<string, string>> = { [MULTIPV_OPTION]: "1" };

/** 名前が上限を超えているか。数えるのは UTF-8 のバイト数 */
export function isNameTooLong(name: string): boolean {
  return new TextEncoder().encode(name).length > MAX_NAME_BYTES;
}

/** 選んだプリセットが、いま指せるか（あって、設定が揃っている） */
function playablePreset(
  choice: Extract<PlayerChoice, { kind: "engine" }>,
  presets: readonly EnginePreset[],
): EnginePreset | null {
  const preset = presets.find((candidate) => candidate.id === choice.presetId);
  return preset !== undefined && runtimeConfigOf(preset) !== null ? preset : null;
}

/** 対局者の欄の下に出す断り。押せるなら `null` */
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

/**
 * 選んだ対局者を、Rust へ渡す `PlayerSpec` にする。指せなければ `null`。
 *
 * エンジンの名前はプリセットの名前。エンジンが名乗る `id name` は長さを見ずに保持される値なので使わない
 * （`PlayerSpec` の doc）。送る値はプリセットの利用者の値で、`MultiPV` があれば 1 に替える。先読みは `ponder: false` で切る
 * （USI の名前は TS で組まない。`src/__tests__/usiNamesStayInRust.test.ts`）。評価関数と定跡はまだ送らない（Rust の `send_game_setup` が `bind` を通さない。
 * 仕様の「対局者のプリセットから送るもの」）。
 */
export function playerSpecOf(
  player: Players[Side],
  presets: readonly EnginePreset[],
): PlayerSpec | null {
  if (player.choice.kind === "human") return { kind: "human", name: player.humanName.trim() };

  const preset = playablePreset(player.choice, presets);
  const config = preset === null ? null : runtimeConfigOf(preset);
  if (preset === null || config === null) return null;

  return {
    kind: "engine",
    name: preset.label,
    enginePath: config.enginePath,
    options: toOptionValues(config).map((option) =>
      option.name in PLAY_OVERRIDES ? { ...option, value: PLAY_OVERRIDES[option.name] } : option,
    ),
    ponder: false,
  };
}

/** 対局者の選択肢に出すプリセット。設定の揃ったものだけ（`isPresetConfigured` と同じ述語） */
export function playablePresets(presets: readonly EnginePreset[]): EnginePreset[] {
  return presets.filter((preset) => runtimeConfigOf(preset) !== null);
}

/** 初回の対局者。先手は人、後手は設定の揃った最初のプリセット（無ければ人） */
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

/** 先後を入れ替える。対局者と名前を入れ替える */
export function swappedPlayers(players: Players): Players {
  return { black: players.white, white: players.black };
}
