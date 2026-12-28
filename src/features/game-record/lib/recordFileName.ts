import type { GameStartRequest } from "@/entities/game-session";
import type { KifuFormat } from "@/entities/kifu/model/kifu";

type Player = GameStartRequest["settings"]["black"];

// Windows がファイル名に使用できない文字。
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

/** 同じ名前のファイルがある場合に試行する、`recordFileName` の `copy` の最大値 */
export const MAX_COPIES = 99;

// ext4 のファイル名の上限は255バイトである。APFS と NTFS の上限は255文字なので、バイト数で制限すると3つの条件を満たす。
const NAME_LIMIT_BYTES = 255;

const ELLIPSIS = "…";

const utf8 = new TextEncoder();

function bytesOf(text: string): number {
  return utf8.encode(text).length;
}

function fitBytes(name: string, limit: number): string {
  if (bytesOf(name) <= limit) return name;
  const room = limit - bytesOf(ELLIPSIS);
  let kept = "";
  for (const char of name) {
    if (bytesOf(kept + char) > room) break;
    kept += char;
  }
  return `${kept.trimEnd()}${ELLIPSIS}`;
}

function fitNames(black: string, white: string, budget: number): [string, string] {
  const blackBytes = bytesOf(black);
  const whiteBytes = bytesOf(white);
  if (blackBytes + whiteBytes <= budget) return [black, white];
  const half = Math.floor(budget / 2);
  if (blackBytes <= half) return [black, fitBytes(white, budget - blackBytes)];
  if (whiteBytes <= half) return [fitBytes(black, budget - whiteBytes), white];
  return [fitBytes(black, half), fitBytes(white, half)];
}

function twoDigits(value: number): string {
  return String(value).padStart(2, "0");
}

export function playerName(player: Player): string {
  return player.name.trim();
}

/**
 * 記録先の棋譜のファイル名を返す。使用できない文字は `_` に置き換えて、長い対局者の名前は短縮する。
 *
 * @param copy 同じ名前のファイルがある場合の番号。2以上の場合は、名前の末尾に追加する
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
  return `${date}_${time}${playersPart(black, white, format)}${suffix}.${format}`;
}

/** 対局を開始する前に表示する、ファイル名の例を返す。日時は「年月日_時刻」と記載する。 */
export function recordFileNamePreview(black: Player, white: Player, format: KifuFormat): string {
  return `年月日_時刻${playersPart(black, white, format)}.${format}`;
}

const TEMP_SUFFIX = ".tmp";

function fixedBytes(format: KifuFormat): number {
  return bytesOf(`20261209_153012  vs  (${MAX_COPIES}).${format}${TEMP_SUFFIX}`);
}

function playersPart(black: Player, white: Player, format: KifuFormat): string {
  const [blackName, whiteName] = fitNames(
    usableInFileName(playerName(black)),
    usableInFileName(playerName(white)),
    NAME_LIMIT_BYTES - fixedBytes(format),
  );
  if (blackName === "" && whiteName === "") return "";
  return ` ${`${blackName} vs ${whiteName}`.trim()}`;
}
