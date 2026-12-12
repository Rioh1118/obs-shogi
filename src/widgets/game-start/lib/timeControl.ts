import type { GameStartRequest } from "@/entities/game-session";

type TimeLimit = GameStartRequest["settings"]["blackTime"];

/**
 * ダイアログが持つ持ち時間。欄は打った文字列のまま持ち、数に直すのは {@link toTimeLimit} だけにする。
 *
 * 数で持つと、空にした欄に `Number("")` の 0 が居座り、全角の数字は `NaN` になって消せなくなる。
 */
export type TimeControl = {
  mainHours: string;
  mainMinutes: string;
  byoyomiSeconds: string;
  incrementSeconds: string;
};

export type TimeField = keyof TimeControl;

/** 持ち時間のチップ。並びと名前は仕様の「開始のダイアログ」 */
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

/** 初回の既定。1手30秒 */
export const DEFAULT_TIME_CONTROL: TimeControl = TIME_CHIPS[2].value;

/**
 * 持ち時間・秒読み・加算のそれぞれの上限。Rust の `MAX_TIME_MS` の写しで、一致は
 * `src/__tests__/timeLimitCap.test.ts` が見る。
 *
 * 写さないと、超えた値で押せてしまい、`start_game` に英文で断られる。
 */
const MAX_TIME_MS = 24 * 60 * 60 * 1000;

/** 分の欄の上限。60 分は 1 時間の欄で入れる */
export const MAX_MINUTES_FIELD = 59;

const MS_PER_HOUR = 3_600_000;
const MS_PER_MINUTE = 60_000;
const MS_PER_SECOND = 1_000;

/** 全角の数字を半角にし、数字以外を落とす。欄に打てるのは数字だけ */
export function digitsOf(text: string): string {
  return Array.from(text, (char) => {
    const code = char.charCodeAt(0);
    // 全角の ０〜９
    if (code >= 0xff10 && code <= 0xff19) return String.fromCharCode(code - 0xff10 + 0x30);
    return char;
  })
    .filter((char) => char >= "0" && char <= "9")
    .join("");
}

/** 欄の値を数にする。空は 0 */
function numberOf(text: string): number {
  const digits = digitsOf(text);
  return digits === "" ? 0 : Number(digits);
}

/**
 * 欄に値を入れた後の持ち時間。入れられない値なら `null`（欄は直前の値のまま）。
 *
 * 分の欄には 60 以上を入れられない。秒読みと加算は排他で、片方に 0 でない値を入れると
 * もう片方を 0 に戻す。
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

/** 欄の値を1つ増やすか減らした後の持ち時間。0 より下と、分の欄の 59 より上へは動かない */
export function steppedTimeField(
  control: TimeControl,
  field: TimeField,
  delta: 1 | -1,
): TimeControl | null {
  const next = numberOf(control[field]) + delta;
  if (next < 0) return null;
  return withTimeField(control, field, String(next));
}

/** Rust へ渡す片側の持ち時間 */
export function toTimeLimit(control: TimeControl): TimeLimit {
  return {
    mainMs:
      numberOf(control.mainHours) * MS_PER_HOUR + numberOf(control.mainMinutes) * MS_PER_MINUTE,
    byoyomiMs: numberOf(control.byoyomiSeconds) * MS_PER_SECOND,
    incrementMs: numberOf(control.incrementSeconds) * MS_PER_SECOND,
  };
}

/** 押せない理由。断りの文言は {@link TIME_PROBLEM_MESSAGES} */
export type TimeProblem = "empty" | "tooLong";

export const TIME_PROBLEM_MESSAGES: Record<TimeProblem, string> = {
  empty: "持ち時間・秒読み・加算のいずれかを入力してください",
  tooLong: "持ち時間・秒読み・加算は、それぞれ24時間までです",
};

/**
 * 持ち時間の行に出す断り。押せるなら `null`。
 *
 * 上限を先に見る。打った桁が大きすぎて数にならない（`Infinity`）値も上限で断る。
 */
export function timeProblem(control: TimeControl): TimeProblem | null {
  const limit = toTimeLimit(control);
  const parts = [limit.mainMs, limit.byoyomiMs, limit.incrementMs];
  if (parts.some((ms) => !(ms <= MAX_TIME_MS))) return "tooLong";
  if (parts.every((ms) => ms === 0)) return "empty";
  return null;
}

/** 今の値と同じチップ。無ければ `null`。開いた時に立てるチップを決める */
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
