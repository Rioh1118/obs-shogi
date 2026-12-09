import type { GameStartRequest } from "@/entities/game-session";
import type { KifuFormat } from "@/entities/kifu/model/kifu";

type Seat = GameStartRequest["settings"]["black"];

/** 人の席で名前が空のときの名前（`docs/spec/features/game-play.md` の AC-P17） */
const HUMAN_DEFAULT_NAME = "人";

/** ファイル名に使えない文字。制御文字（Unicode の Cc）は `isControl` で見る */
const UNUSABLE_CHARS = new Set(["/", "\\", ":", "*", "?", '"', "<", ">", "|"]);

function isControl(char: string): boolean {
  const code = char.charCodeAt(0);
  return code < 0x20 || (code >= 0x7f && code <= 0x9f);
}

function usableInFileName(name: string): string {
  return Array.from(name, (char) =>
    UNUSABLE_CHARS.has(char) || isControl(char) ? "_" : char,
  ).join("");
}

function twoDigits(value: number): string {
  return String(value).padStart(2, "0");
}

/** 席の名前。人の席で空なら「人」 */
export function seatName(seat: Seat): string {
  const name = seat.name.trim();
  if (name === "" && seat.kind === "human") return HUMAN_DEFAULT_NAME;
  return name;
}

/**
 * 記録先の棋譜の名前。`年月日_時刻 先手名 vs 後手名.形式`（仕様の「名前と置き場」）。
 *
 * 時刻は手元の時計。`copy` が2以上なら、拡張子の前に ` (copy)` を足す。
 */
export function recordFileName(
  startedAt: Date,
  black: Seat,
  white: Seat,
  format: KifuFormat,
  copy: number,
): string {
  const date = `${startedAt.getFullYear()}${twoDigits(startedAt.getMonth() + 1)}${twoDigits(startedAt.getDate())}`;
  const time = `${twoDigits(startedAt.getHours())}${twoDigits(startedAt.getMinutes())}${twoDigits(startedAt.getSeconds())}`;
  const players = `${usableInFileName(seatName(black))} vs ${usableInFileName(seatName(white))}`;
  const suffix = copy >= 2 ? ` (${copy})` : "";
  return `${date}_${time} ${players}${suffix}.${format}`;
}
