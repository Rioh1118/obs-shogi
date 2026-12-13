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

/** 同じ名前の棋譜があったときに、番号を足して作り直す回数の上限 */
export const MAX_COPIES = 99;

/**
 * 名前全体の上限（UTF-8 のバイト数）。Linux（ext4 など）の255バイトがいちばん厳しく、
 * macOS（APFS）と Windows（NTFS）の255文字は、同じ名前の UTF-8 のバイト数より少なく数える
 */
const NAME_LIMIT_BYTES = 255;

const ELLIPSIS = "…";

const utf8 = new TextEncoder();

function bytesOf(text: string): number {
  return utf8.encode(text).length;
}

/** `limit` バイトに収まるよう末尾を切り、切ったら `…` を足す。字（コードポイント）の途中では切らない */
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

/**
 * 2人の名前を、合わせて `budget` バイトに収める。半分ずつ配り、片方が半分に満たなければ余りをもう片方へ回す
 */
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

/** 対局者の名前。空なら空のまま（`docs/spec/features/game-play.md` の AC-P17） */
export function playerName(player: Player): string {
  return player.name.trim();
}

/**
 * 記録先の棋譜の名前。`年月日_時刻 先手名 vs 後手名.形式`（仕様の「名前と置き場」）。
 *
 * 時刻は手元の時計。`copy` が2以上なら、拡張子の前に ` (copy)` を足す。
 * 名前全体が上限を超えるなら、対局者名を詰める（`playersPart`）。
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

/**
 * 開始のダイアログに出す名前の見本。時刻は押した時に決まるので、`年月日_時刻` の字のまま出す
 * （仕様の「開始のダイアログ」、AC-P13）。対局者名と形式は {@link recordFileName} と同じ規則で組む。
 */
export function recordFileNamePreview(black: Player, white: Player, format: KifuFormat): string {
  return `年月日_時刻${playersPart(black, white, format)}.${format}`;
}

/**
 * 保存のたびに隣に作る一時ファイルの、名前の後ろに足す字（Rust の `atomic_write`）。
 * 棋譜の名前が収まっても、一時ファイルの名前が上限を超えると保存のたびに失敗する
 */
const TEMP_SUFFIX = ".tmp";

/**
 * 名前のうち対局者名でない部分の、いちばん長いときのバイト数。`年月日_時刻`、` `、` vs `、` (99)`、`.形式` と、
 * 一時ファイルの `.tmp`
 */
function fixedBytes(format: KifuFormat): number {
  return bytesOf(`20261209_153012  vs  (${MAX_COPIES}).${format}${TEMP_SUFFIX}`);
}

/**
 * ` 先手名 vs 後手名`。空の名前は書かず、`vs` の左右で先後が分かるように残す。両方空なら何も書かない。
 *
 * 名前全体が上限を超えないよう、対局者名を詰める。番号の有無で詰め方を変えないよう、番号はいちばん長い
 * ` (99)` が付くとして数える。棋譜の中（ヘッダの `先手` `後手`）の名前は詰めない
 */
function playersPart(black: Player, white: Player, format: KifuFormat): string {
  const [blackName, whiteName] = fitNames(
    usableInFileName(playerName(black)),
    usableInFileName(playerName(white)),
    NAME_LIMIT_BYTES - fixedBytes(format),
  );
  if (blackName === "" && whiteName === "") return "";
  return ` ${`${blackName} vs ${whiteName}`.trim()}`;
}
