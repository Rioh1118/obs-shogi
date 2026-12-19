import type { GameStartRequest } from "@/entities/game-session";
import { playerName } from "@/features/game-record/lib/recordFileName";

type GameSettings = GameStartRequest["settings"];
type TimeLimit = GameSettings["blackTime"];

const SECOND_MS = 1000;
const MINUTE_SECONDS = 60;
const HOUR_SECONDS = 3600;

function twoDigits(value: number): string {
  return String(value).padStart(2, "0");
}

/** KIF の `開始日時` の書き方（`2026/12/09 15:30:12`）。手元の時計で書く */
function dateTimeLabel(at: Date): string {
  const date = `${at.getFullYear()}/${twoDigits(at.getMonth() + 1)}/${twoDigits(at.getDate())}`;
  const time = `${twoDigits(at.getHours())}:${twoDigits(at.getMinutes())}:${twoDigits(at.getSeconds())}`;
  return `${date} ${time}`;
}

/** 持ち時間の本体。1時間以上なら時間と分で書く（`1時間30分`）。0なら `0分` */
function mainLabel(mainMs: number): string {
  const total = Math.floor(mainMs / SECOND_MS);
  const hours = Math.floor(total / HOUR_SECONDS);
  const minutes = Math.floor((total % HOUR_SECONDS) / MINUTE_SECONDS);
  const seconds = total % MINUTE_SECONDS;
  const parts = [
    hours > 0 ? `${hours}時間` : "",
    minutes > 0 || (hours === 0 && seconds === 0) ? `${minutes}分` : "",
    seconds > 0 ? `${seconds}秒` : "",
  ];
  return parts.join("");
}

function secondsOf(ms: number): number {
  return Math.floor(ms / SECOND_MS);
}

/** 片側の持ち時間の書き方。秒読み・加算は秒で書き、区切りは半角の `+` */
function timeLimitLabel(limit: TimeLimit): string {
  const hasMain = limit.mainMs > 0;
  const parts: string[] = hasMain ? [mainLabel(limit.mainMs)] : [];
  if (limit.byoyomiMs > 0) {
    parts.push(
      hasMain ? `秒読み${secondsOf(limit.byoyomiMs)}秒` : `1手${secondsOf(limit.byoyomiMs)}秒`,
    );
  }
  if (limit.incrementMs > 0) parts.push(`加算${secondsOf(limit.incrementMs)}秒`);
  if (parts.length === 0) return `${mainLabel(0)}切れ負け`;
  if (parts.length === 1 && hasMain) return `${parts[0]}切れ負け`;
  return parts.join("+");
}

function sameTimeLimit(a: TimeLimit, b: TimeLimit): boolean {
  return a.mainMs === b.mainMs && a.byoyomiMs === b.byoyomiMs && a.incrementMs === b.incrementMs;
}

/**
 * 記録先の棋譜の `持ち時間` の値（`docs/spec/features/game-play.md` の「`持ち時間` の書き方」）。
 * 先後で違えば `先手 10分切れ負け、後手 5分切れ負け` のように両方を書く
 */
export function timeControlLabel(blackTime: TimeLimit, whiteTime: TimeLimit): string {
  if (sameTimeLimit(blackTime, whiteTime)) return timeLimitLabel(blackTime);
  return `先手 ${timeLimitLabel(blackTime)}、後手 ${timeLimitLabel(whiteTime)}`;
}

/** 終局した時に記録先の棋譜のヘッダへ書く欄 */
export function recordEndFields(endedAt: Date): Record<string, string> {
  return { 終了日時: dateTimeLabel(endedAt) };
}

/** 始まりきった時に書き直す欄（AC-P44）。押した時の値を、始まりきった時刻で上書きする */
export function recordStartedFields(startedAt: Date): Record<string, string> {
  return { 開始日時: dateTimeLabel(startedAt) };
}

/**
 * 押した時に記録先の棋譜のヘッダへ書く欄（AC-P17）。`startedAt` は名前の時刻と同じ瞬間を渡す。
 * `開始日時` は始まりきった時に `recordStartedFields` で書き直す。
 * `手合割` は書き始めの棋譜が持つ（`recordStartJkf`）
 */
export function recordHeaderFields(
  settings: GameSettings,
  startedAt: Date,
): Record<string, string> {
  const black = playerName(settings.black);
  const white = playerName(settings.white);
  return {
    // 名前が空の対局者は欄ごと書かない
    ...(black === "" ? {} : { 先手: black }),
    ...(white === "" ? {} : { 後手: white }),
    開始日時: dateTimeLabel(startedAt),
    持ち時間: timeControlLabel(settings.blackTime, settings.whiteTime),
  };
}
