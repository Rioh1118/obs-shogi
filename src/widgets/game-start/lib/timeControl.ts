import type { GameStartRequest } from "@/entities/game-session";
import { MAX_TIME_MS } from "@/shared/api/wire.gen";

type TimeLimit = GameStartRequest["settings"]["blackTime"];

/** 持ち時間の入力の値。単位は、時間、分、秒、秒である。入力した文字列のまま保持する。 */
export type TimeControl = {
  mainHours: string;
  mainMinutes: string;
  byoyomiSeconds: string;
  incrementSeconds: string;
};

export type TimeField = keyof TimeControl;

export const TIME_CHIPS = [
  {
    id: "sudden3m",
    label: "3分切れ負け",
    value: { mainHours: "0", mainMinutes: "3", byoyomiSeconds: "0", incrementSeconds: "0" },
  },
  {
    id: "byoyomi10m30s",
    label: "10分＋秒読み30秒",
    value: { mainHours: "0", mainMinutes: "10", byoyomiSeconds: "30", incrementSeconds: "0" },
  },
  {
    id: "byoyomi30s",
    label: "1手30秒",
    value: { mainHours: "0", mainMinutes: "0", byoyomiSeconds: "30", incrementSeconds: "0" },
  },
  {
    id: "increment1m10s",
    label: "1分＋加算10秒",
    value: { mainHours: "0", mainMinutes: "1", byoyomiSeconds: "0", incrementSeconds: "10" },
  },
] as const satisfies readonly { id: string; label: string; value: TimeControl }[];

export type TimeChipId = (typeof TIME_CHIPS)[number]["id"];

export const DEFAULT_TIME_CONTROL: TimeControl = TIME_CHIPS[2].value;

export const MAX_MINUTES_FIELD = 59;

const MS_PER_HOUR = 3_600_000;
const MS_PER_MINUTE = 60_000;
const MS_PER_SECOND = 1_000;

export function digitsOf(text: string): string {
  return Array.from(text, (char) => {
    const code = char.charCodeAt(0);
    if (code >= 0xff10 && code <= 0xff19) return String.fromCharCode(code - 0xff10 + 0x30);
    return char;
  })
    .filter((char) => char >= "0" && char <= "9")
    .join("");
}

function numberOf(text: string): number {
  const digits = digitsOf(text);
  return digits === "" ? 0 : Number(digits);
}

/**
 * 1つの入力欄を変更した後の値を返す。分が59を超える場合は `null` を返す。
 *
 * 全角の数字は半角に変換する。秒読みと加算は、一方を1以上にすると、もう一方を0にする。
 */
export function withTimeField(
  control: TimeControl,
  field: TimeField,
  text: string,
): TimeControl | null {
  const digits = digitsOf(text);
  if (field === "mainMinutes" && digits !== "" && Number(digits) > MAX_MINUTES_FIELD) return null;

  const next = { ...control, [field]: digits };
  if (field === "byoyomiSeconds" && numberOf(digits) > 0) next.incrementSeconds = "0";
  if (field === "incrementSeconds" && numberOf(digits) > 0) next.byoyomiSeconds = "0";
  return next;
}

/** 入力欄の値を1だけ変更した後の値を返す。範囲を超える場合は `null` を返す。 */
export function steppedTimeField(
  control: TimeControl,
  field: TimeField,
  delta: 1 | -1,
): TimeControl | null {
  const next = numberOf(control[field]) + delta;
  if (next < 0) return null;
  return withTimeField(control, field, String(next));
}

/** 単位をミリ秒に変換する。空の入力欄は0にする。 */
export function toTimeLimit(control: TimeControl): TimeLimit {
  return {
    mainMs:
      numberOf(control.mainHours) * MS_PER_HOUR + numberOf(control.mainMinutes) * MS_PER_MINUTE,
    byoyomiMs: numberOf(control.byoyomiSeconds) * MS_PER_SECOND,
    incrementMs: numberOf(control.incrementSeconds) * MS_PER_SECOND,
  };
}

export type TimeProblem = "empty" | "tooLong";

export const TIME_PROBLEM_MESSAGES: Record<TimeProblem, string> = {
  empty: "持ち時間・秒読み・加算のいずれかを入力してください",
  tooLong: "持ち時間・秒読み・加算は、それぞれ24時間までです",
};

/** 対局を開始できない理由を返す。開始できる場合は `null` を返す。 */
export function timeProblem(control: TimeControl): TimeProblem | null {
  const limit = toTimeLimit(control);
  const parts = [limit.mainMs, limit.byoyomiMs, limit.incrementMs];
  if (parts.some((ms) => !(ms <= MAX_TIME_MS))) return "tooLong";
  if (parts.every((ms) => ms === 0)) return "empty";
  return null;
}

export function matchingChip(control: TimeControl): TimeChipId | null {
  const limit = toTimeLimit(control);
  const chip = TIME_CHIPS.find((candidate) => {
    const value = toTimeLimit(candidate.value);
    return (
      value.mainMs === limit.mainMs &&
      value.byoyomiMs === limit.byoyomiMs &&
      value.incrementMs === limit.incrementMs
    );
  });
  return chip?.id ?? null;
}
