import { runtimeConfigOf, type EnginePreset } from "@/entities/engine-presets";
import type { FileTreeNode } from "@/entities/file-tree";
import type { Side } from "@/entities/game-session";
import {
  DEFAULT_HANDICAP,
  HANDICAP_PRESETS,
  type HandicapPreset,
} from "@/entities/kifu/model/handicap";
import { folderExists, RECORD_FOLDER } from "./recordFolder";
import { defaultSeats, HUMAN_SEAT, type SeatChoice, type Seats } from "./seat";
import {
  DEFAULT_TIME_CONTROL,
  digitsOf,
  MAX_MINUTES_FIELD,
  matchingChip,
  type TimeChipId,
  type TimeControl,
} from "./timeControl";

/** 記録先の形式。KI2 は各手の消費時間を書く欄を持たないので置かない（仕様の「開始のダイアログ」） */
export const RECORD_FORMATS = ["kif", "csa", "jkf"] as const;
export type RecordFormat = (typeof RECORD_FORMATS)[number];

/** 開始局面の種類 */
type StartKind = "current" | "handicap";

/** ダイアログの欄の値。規則と先後別の持ち時間はまだ無い（第2・第3） */
export type GameStartForm = {
  start: StartKind;
  handicap: HandicapPreset;
  seats: Seats;
  time: TimeControl;
  /** 押したチップ。欄を触ると外れる */
  chip: TimeChipId | null;
  /** 根からの相対パス（`recordFolder.ts`） */
  folder: string;
  format: RecordFormat;
};

/**
 * 記憶の形。`AppConfig.game_start` にこのまま書く。
 *
 * 設定ファイルは前の版も利用者も書くので、読むときは欄ごとに検査し、読めない欄は既定に戻す
 * （{@link readMemory}）。
 */
export type GameStartMemory = {
  start: StartKind;
  handicap: HandicapPreset;
  seats: Record<
    Side,
    { kind: "human" | "engine"; presetId: string | null; label: string; name: string }
  >;
  time: TimeControl;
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
  // 秒読みと加算を両方持つ形は、欄から入れられないので記憶として受けない
  if (Number(time.byoyomiSeconds) > 0 && Number(time.incrementSeconds) > 0) return null;
  return time;
}

/** 設定ファイルの欄を読む。読めない欄は `null` にし、既定は {@link initialForm} が決める */
export function readMemory(raw: unknown): Partial<GameStartMemory> {
  if (!isRecord(raw)) return {};
  const memory: Partial<GameStartMemory> = {};

  const start = oneOf(raw.start, ["current", "handicap"] as const);
  if (start) memory.start = start;
  const handicap = oneOf(raw.handicap, HANDICAP_VALUES);
  if (handicap) memory.handicap = handicap;

  if (isRecord(raw.seats)) {
    const seats = raw.seats;
    const read = SIDES.map((side) => {
      const seat = seats[side];
      if (!isRecord(seat)) return null;
      const kind = oneOf(seat.kind, ["human", "engine"] as const);
      const name = stringOf(seat.name);
      if (kind === null || name === null) return null;
      return { kind, presetId: stringOf(seat.presetId), label: stringOf(seat.label) ?? "", name };
    });
    if (read[0] && read[1]) memory.seats = { black: read[0], white: read[1] };
  }

  const time = readTime(raw.time);
  if (time) memory.time = time;
  const folder = stringOf(raw.folder);
  if (folder !== null) memory.folder = folder;
  const format = oneOf(raw.format, RECORD_FORMATS);
  if (format) memory.format = format;

  return memory;
}

/** 記憶した席を、いまのプリセットで座れる席にする。消えたか揃っていないプリセットは人 */
function seatChoiceOf(
  seat: GameStartMemory["seats"][Side],
  presets: readonly EnginePreset[],
): SeatChoice {
  if (seat.kind === "human" || seat.presetId === null) return HUMAN_SEAT;
  const preset = presets.find((candidate) => candidate.id === seat.presetId);
  if (preset === undefined || runtimeConfigOf(preset) === null) return HUMAN_SEAT;
  return { kind: "engine", presetId: preset.id, label: preset.label };
}

/**
 * 開いた時の欄の値（仕様の「記憶」）。
 *
 * - 開始局面: 記憶が無ければ、棋譜を開いていれば今の局面、無ければ手合割の平手。
 *   今の局面を記憶していても、棋譜を開いていなければ手合割の平手
 * - 席: 記憶したプリセットが消えたか揃っていなければ人
 * - フォルダ: 記憶したフォルダが無ければ `対局`
 */
export function initialForm(
  memory: Partial<GameStartMemory>,
  context: { hasKifu: boolean; presets: readonly EnginePreset[]; tree: FileTreeNode | null },
): GameStartForm {
  const remembered = memory.start ?? (context.hasKifu ? "current" : "handicap");
  const start: StartKind = remembered === "current" && context.hasKifu ? "current" : "handicap";
  const handicap =
    remembered === "handicap" ? (memory.handicap ?? DEFAULT_HANDICAP) : DEFAULT_HANDICAP;

  const rememberedSeats = memory.seats;
  const seats: Seats = rememberedSeats
    ? {
        black: {
          choice: seatChoiceOf(rememberedSeats.black, context.presets),
          humanName: rememberedSeats.black.name,
        },
        white: {
          choice: seatChoiceOf(rememberedSeats.white, context.presets),
          humanName: rememberedSeats.white.name,
        },
      }
    : defaultSeats(context.presets);

  const time = memory.time ?? DEFAULT_TIME_CONTROL;
  const folder =
    memory.folder !== undefined && folderExists(memory.folder, context.tree)
      ? memory.folder
      : RECORD_FOLDER;

  return {
    start,
    handicap,
    seats,
    time,
    chip: matchingChip(time),
    folder,
    format: memory.format ?? "kif",
  };
}

/** 押した時に記憶する値 */
export function memoryOf(form: GameStartForm): GameStartMemory {
  const seatMemory = (side: Side): GameStartMemory["seats"][Side] => {
    const { choice, humanName } = form.seats[side];
    return choice.kind === "human"
      ? { kind: "human", presetId: null, label: "", name: humanName }
      : { kind: "engine", presetId: choice.presetId, label: choice.label, name: humanName };
  };
  return {
    start: form.start,
    handicap: form.handicap,
    seats: { black: seatMemory("black"), white: seatMemory("white") },
    time: form.time,
    folder: form.folder,
    format: form.format,
  };
}
