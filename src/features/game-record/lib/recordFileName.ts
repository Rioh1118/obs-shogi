import type { GameStartRequest } from "@/entities/game-session";
import type { KifuFormat } from "@/entities/kifu/model/kifu";

type Player = GameStartRequest["settings"]["black"];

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

/** 対局者の名前。空なら空のまま（`docs/spec/features/game-play.md` の AC-P17） */
export function playerName(player: Player): string {
  return player.name.trim();
}

/**
 * 記録先の棋譜の名前。`年月日_時刻 先手名 vs 後手名.形式`（仕様の「名前と置き場」）。
 *
 * 時刻は手元の時計。`copy` が2以上なら、拡張子の前に ` (copy)` を足す。
 */
export function recordFileName(
  startedAt: Date,
  black: Player,
  white: Player,
  format: KifuFormat,
  copy: number,
): string {
  const date = `${startedAt.getFullYear()}${twoDigits(startedAt.getMonth() + 1)}${twoDigits(startedAt.getDate())}`;
  const time = `${twoDigits(startedAt.getHours())}${twoDigits(startedAt.getMinutes())}${twoDigits(startedAt.getSeconds())}`;
  const suffix = copy >= 2 ? ` (${copy})` : "";
  return `${date}_${time}${playersPart(black, white)}${suffix}.${format}`;
}

/**
 * 開始のダイアログに出す名前の見本。時刻は始まりきった時に決まるので、`年月日_時刻` の字のまま出す
 * （仕様の「開始のダイアログ」、AC-P13）。対局者名と形式は {@link recordFileName} と同じ規則で組む。
 */
export function recordFileNamePreview(black: Player, white: Player, format: KifuFormat): string {
  return `年月日_時刻${playersPart(black, white)}.${format}`;
}

/**
 * ` 先手名 vs 後手名`。空の名前は書かず、`vs` の左右で先後が分かるように残す。両方空なら何も書かない
 */
function playersPart(black: Player, white: Player): string {
  const blackName = usableInFileName(playerName(black));
  const whiteName = usableInFileName(playerName(white));
  if (blackName === "" && whiteName === "") return "";
  return ` ${`${blackName} vs ${whiteName}`.trim()}`;
}
