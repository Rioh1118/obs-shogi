import { runtimeConfigOf, type EnginePreset } from "@/entities/engine-presets";
import type { FileTreeNode } from "@/entities/file-tree";
import type { Side } from "@/entities/game-session";
import {
  DEFAULT_HANDICAP,
  HANDICAP_PRESETS,
  type HandicapPreset,
} from "@/entities/kifu/model/handicap";
import { folderExists, RECORD_FOLDER } from "@/widgets/game-start/lib/recordFolder";
import {
  defaultPlayers,
  HUMAN_PLAYER,
  type PlayerChoice,
  type Players,
} from "@/widgets/game-start/lib/player";
import {
  DEFAULT_TIME_CONTROL,
  digitsOf,
  MAX_MINUTES_FIELD,
  matchingChip,
  type TimeChipId,
  type TimeControl,
} from "@/widgets/game-start/lib/timeControl";

export const RECORD_FORMATS = ["kif", "csa", "jkf"] as const;
export type RecordFormat = (typeof RECORD_FORMATS)[number];

type StartKind = "current" | "handicap";

/** 対局を開始するモーダルの入力の値。 */
export type GameStartForm = {
  start: StartKind;
  handicap: HandicapPreset;
  players: Players;
  time: TimeControl;
  /** 選択しているチップ。入力欄を変更すると `null` になる。 */
  chip: TimeChipId | null;
  folder: string;
  format: RecordFormat;
};

export type GameStartMemory = {
  start: StartKind;
  handicap: HandicapPreset;
  players: Record<
    Side,
    { kind: "human" | "engine"; presetId: string | null; label: string; name: string }
  >;
  time: TimeControl;
  /** ワークスペースからの相対パス。 */
  folder: string;
  format: RecordFormat;
};

const SIDES: readonly Side[] = ["black", "white"];

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function stringOf(value: unknown): string | null {
  return typeof value === "string" ? value : null;
}

function oneOf<T extends string>(value: unknown, choices: readonly T[]): T | null {
  return typeof value === "string" && (choices as readonly string[]).includes(value)
    ? (value as T)
    : null;
}

const HANDICAP_VALUES = HANDICAP_PRESETS.map((preset) => preset.value);

function readTime(raw: unknown): TimeControl | null {
  if (!isRecord(raw)) return null;
  const fields = ["mainHours", "mainMinutes", "byoyomiSeconds", "incrementSeconds"] as const;
  const time = {} as TimeControl;
  for (const field of fields) {
    const value = stringOf(raw[field]);
    if (value === null || digitsOf(value) !== value) return null;
    time[field] = value;
  }
  if (time.mainMinutes !== "" && Number(time.mainMinutes) > MAX_MINUTES_FIELD) return null;
  if (Number(time.byoyomiSeconds) > 0 && Number(time.incrementSeconds) > 0) return null;
  return time;
}

/** 設定ファイルの値をプロパティごとに検査して、正しい値のプロパティだけを返す。 */
export function readMemory(raw: unknown): Partial<GameStartMemory> {
  if (!isRecord(raw)) return {};
  const memory: Partial<GameStartMemory> = {};

  const start = oneOf(raw.start, ["current", "handicap"] as const);
  if (start) memory.start = start;
  const handicap = oneOf(raw.handicap, HANDICAP_VALUES);
  if (handicap) memory.handicap = handicap;

  if (isRecord(raw.players)) {
    const players = raw.players;
    const read = SIDES.map((side) => {
      const player = players[side];
      if (!isRecord(player)) return null;
      const kind = oneOf(player.kind, ["human", "engine"] as const);
      const name = stringOf(player.name);
      if (kind === null || name === null) return null;
      return {
        kind,
        presetId: stringOf(player.presetId),
        label: stringOf(player.label) ?? "",
        name,
      };
    });
    if (read[0] && read[1]) memory.players = { black: read[0], white: read[1] };
  }

  const time = readTime(raw.time);
  if (time) memory.time = time;
  const folder = stringOf(raw.folder);
  if (folder !== null) memory.folder = folder;
  const format = oneOf(raw.format, RECORD_FORMATS);
  if (format) memory.format = format;

  return memory;
}

function playerChoiceOf(
  player: GameStartMemory["players"][Side],
  presets: readonly EnginePreset[],
): PlayerChoice {
  if (player.kind === "human" || player.presetId === null) return HUMAN_PLAYER;
  const preset = presets.find((candidate) => candidate.id === player.presetId);
  if (preset === undefined || runtimeConfigOf(preset) === null) return HUMAN_PLAYER;
  return { kind: "engine", presetId: preset.id, label: preset.label };
}

/**
 * モーダルを開いた時点の入力の値を返す。
 *
 * 前回の設定のうち、使用できないプリセットは人に、存在しないフォルダは `RECORD_FOLDER` に変更する。
 * 棋譜を開いていない場合は、開始局面を手合割にする。
 */
export function initialForm(
  memory: Partial<GameStartMemory>,
  context: { hasKifu: boolean; presets: readonly EnginePreset[]; tree: FileTreeNode | null },
): GameStartForm {
  const remembered = memory.start ?? (context.hasKifu ? "current" : "handicap");
  const start: StartKind = remembered === "current" && context.hasKifu ? "current" : "handicap";
  const handicap =
    remembered === "handicap" ? (memory.handicap ?? DEFAULT_HANDICAP) : DEFAULT_HANDICAP;

  const rememberedPlayers = memory.players;
  const players: Players = rememberedPlayers
    ? {
        black: {
          choice: playerChoiceOf(rememberedPlayers.black, context.presets),
          humanName: rememberedPlayers.black.name,
        },
        white: {
          choice: playerChoiceOf(rememberedPlayers.white, context.presets),
          humanName: rememberedPlayers.white.name,
        },
      }
    : defaultPlayers(context.presets);

  const time = memory.time ?? DEFAULT_TIME_CONTROL;
  const folder =
    memory.folder !== undefined && folderExists(memory.folder, context.tree)
      ? memory.folder
      : RECORD_FOLDER;

  return {
    start,
    handicap,
    players,
    time,
    chip: matchingChip(time),
    folder,
    format: memory.format ?? "kif",
  };
}

export function memoryOf(form: GameStartForm): GameStartMemory {
  const playerMemory = (side: Side): GameStartMemory["players"][Side] => {
    const { choice, humanName } = form.players[side];
    return choice.kind === "human"
      ? { kind: "human", presetId: null, label: "", name: humanName }
      : { kind: "engine", presetId: choice.presetId, label: choice.label, name: humanName };
  };
  return {
    start: form.start,
    handicap: form.handicap,
    players: { black: playerMemory("black"), white: playerMemory("white") },
    time: form.time,
    folder: form.folder,
    format: form.format,
  };
}
