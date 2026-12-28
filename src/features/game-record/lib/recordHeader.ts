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

function dateTimeLabel(at: Date): string {
  const date = `${at.getFullYear()}/${twoDigits(at.getMonth() + 1)}/${twoDigits(at.getDate())}`;
  const time = `${twoDigits(at.getHours())}:${twoDigits(at.getMinutes())}:${twoDigits(at.getSeconds())}`;
  return `${date} ${time}`;
}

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

export function timeControlLabel(blackTime: TimeLimit, whiteTime: TimeLimit): string {
  if (sameTimeLimit(blackTime, whiteTime)) return timeLimitLabel(blackTime);
  return `先手 ${timeLimitLabel(blackTime)}、後手 ${timeLimitLabel(whiteTime)}`;
}

/** 終局の時点で記録する、棋譜の情報の項目を返す。 */
export function recordEndFields(endedAt: Date): Record<string, string> {
  return { 終了日時: dateTimeLabel(endedAt) };
}

/** 対局が開始した時点の `開始日時` を返す。`recordHeaderFields` の値を上書きするために使用する。 */
export function recordStartedFields(startedAt: Date): Record<string, string> {
  return { 開始日時: dateTimeLabel(startedAt) };
}

/** 記録先の棋譜を作成する時点の、棋譜の情報の項目を返す。名前が空の対局者の項目は含まない。 */
export function recordHeaderFields(
  settings: GameSettings,
  startedAt: Date,
): Record<string, string> {
  const black = playerName(settings.black);
  const white = playerName(settings.white);
  return {
    ...(black === "" ? {} : { 先手: black }),
    ...(white === "" ? {} : { 後手: white }),
    開始日時: dateTimeLabel(startedAt),
    持ち時間: timeControlLabel(settings.blackTime, settings.whiteTime),
  };
}
