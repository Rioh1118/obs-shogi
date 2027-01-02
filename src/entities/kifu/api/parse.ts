import {
  detectRecordFormat,
  exportJKF,
  importCSA,
  importJKFString,
  importKI2,
  importKIF,
  type Record as KifuRecord,
  type RecordFormatType,
} from "oxshogi";

import { completeJkfMoves, type LooseJkf } from "@/entities/kifu/lib/completeJkfMoves";
import { firstLineOutsideMovelessKifu } from "@/entities/kifu/lib/movelessKifu";
import { sanitizeJkf } from "@/entities/kifu/lib/sanitizeJkf";
import type { JKFData, JKFMove } from "@/entities/kifu/model/jkf";
import type { KifuFormat } from "@/entities/kifu/model/kifu";

/**
 * 棋譜を読み取れなかったエラー。`message` は画面に表示する日本語の文、`cause` は oxshogi が返した、
 * 開発者向けの原因である
 */
export class KifuParseError extends Error {
  readonly cause?: Error;
  constructor(message: string, cause?: Error) {
    super(message);
    this.name = "KifuParseError";
    this.cause = cause;
  }
}

export type DetectedKifu = {
  detectedFormat: KifuFormat;
  jkf: JKFData;
};

/**
 * 棋譜の文字列を読み取った結果。`message` は画面に表示する日本語の文、`cause` は開発者向けの
 * 原因である。`moves` は本譜の手数である
 */
export type KifuReadResult =
  | { readable: true; format: KifuFormat; moves: number; jkf: JKFData }
  | { readable: false; message: string; cause?: string };

/**
 * 指定した形式の文字列を、棋譜に変換する。返す棋譜は、最初の手がない変化を含まない
 * （`sanitizeJkf`）。
 *
 * 盤で再生できない手がある場合も、例外を発生させないで、棋譜を返す。その手より後の位置には
 * `KifuPlayer` で移動できない。
 *
 * @throws {KifuParseError} 空の文字列の場合、oxshogi が読み取れない場合、指し手が1つもなく、指し
 *   手がない棋譜には記載されない行がある場合
 */
export function parseKifu(raw: string, format: KifuFormat): JKFData {
  const jkf = importAs(format, kifuTextOf(raw), `棋譜(${format})を読み込めませんでした。`);
  if (moveCount(jkf) === 0) refuseUnreadLine(raw, format);
  return jkf;
}

/**
 * 形式を判定して、文字列を棋譜に変換する。`detectedFormat` は内容から判定した形式で、ファイルの
 * 拡張子と一致しない場合がある。
 *
 * 棋譜ではない文章を、指し手がない棋譜として返す場合がある。棋譜として使用できるかどうかは
 * `readKifuText` で判定する。盤で再生できない手の扱いは `parseKifu` と同じである。
 *
 * @throws {KifuParseError} 空の文字列の場合、形式を判定できない場合、oxshogi が読み取れない場合
 */
export function detectAndParseKifu(raw: string): DetectedKifu {
  const text = kifuTextOf(raw);
  if (/^[{[]/.test(text)) {
    return {
      detectedFormat: "jkf",
      jkf: importAs("jkf", text, "JKF(JSON)を読み込めませんでした。"),
    };
  }
  const detected = orParseError("棋譜の形式を判定できませんでした。", () =>
    detectRecordFormat(text),
  );
  const detectedFormat = KIFU_FORMAT_OF[detected];
  return {
    detectedFormat,
    jkf: importAs(detectedFormat, text, "棋譜を読み込めませんでした。"),
  };
}

/**
 * 文字列が棋譜として使用できるかどうかを判定する。本譜に手が1つもない場合は、`readable` が
 * 偽になる。途中に読み取れない行がある場合は、その前までの手がある棋譜を返す。例外を発生させない
 */
export function readKifuText(raw: string): KifuReadResult {
  try {
    const { detectedFormat, jkf } = detectAndParseKifu(raw);
    const moves = moveCount(jkf);
    return moves > 0
      ? { readable: true, format: detectedFormat, moves, jkf }
      : { readable: false, message: "指し手を1つも読み取れませんでした。" };
  } catch (e) {
    return e instanceof KifuParseError
      ? { readable: false, message: e.message, cause: String(e.cause) }
      : { readable: false, message: "棋譜として読み取れませんでした。", cause: String(e) };
  }
}

const IMPORT: Record<KifuFormat, (text: string) => KifuRecord> = {
  kif: (text) => importKIF(text).record,
  ki2: (text) => importKI2(text).record,
  csa: (text) => importCSA(text).record,
  jkf: (text) => importJKFString(withCompletedMoves(text)),
};

const KIFU_FORMAT_OF: Record<RecordFormatType, KifuFormat> = {
  KIF: "kif",
  KI2: "ki2",
  CSA: "csa",
  JKF: "jkf",
  USI: "jkf",
  SFEN: "jkf",
  USEN: "jkf",
};

function importAs(format: KifuFormat, text: string, failure: string): JKFData {
  const record = orParseError(failure, () => IMPORT[format](text));
  const jkf = exportJKF(record) as JKFData;
  return sanitizeJkf({ ...jkf, moves: cutAtHiddenSpecials(jkf.moves) });
}

function orParseError<T>(message: string, run: () => T): T {
  try {
    return run();
  } catch (e) {
    throw new KifuParseError(message, e instanceof Error ? e : new Error(String(e)));
  }
}

function kifuTextOf(raw: string): string {
  const text = raw.trim();
  if (!text) throw new KifuParseError("空の棋譜です。");
  return text;
}

function moveCount(jkf: JKFData): number {
  return jkf.moves.length - 1;
}

const QUOTED_LINE_LIMIT = 40;

function refuseUnreadLine(raw: string, format: KifuFormat): void {
  const unread = firstLineOutsideMovelessKifu(raw.replace(/^\uFEFF/, ""), format);
  if (!unread) return;

  const chars = Array.from(unread.text.trim());
  const quoted =
    chars.slice(0, QUOTED_LINE_LIMIT).join("") + (chars.length > QUOTED_LINE_LIMIT ? "…" : "");
  throw new KifuParseError(
    `指し手を1つも読み取れませんでした。${unread.lineNumber}行目「${quoted}」を${format.toUpperCase()}の行として読めません。形式と文字コードを確認してください。`,
  );
}

function withCompletedMoves(text: string): string {
  try {
    const parsed: unknown = JSON.parse(text);
    return isLooseJkf(parsed) ? JSON.stringify(completeJkfMoves(parsed)) : text;
  } catch {
    return text;
  }
}

function isLooseJkf(value: unknown): value is LooseJkf {
  return typeof value === "object" && value !== null && Array.isArray((value as LooseJkf).moves);
}

const SHOWN_SPECIALS: ReadonlySet<string> = new Set([
  "TORYO",
  "CHUDAN",
  "SENNICHITE",
  "TIME_UP",
  "ILLEGAL_MOVE",
  "+ILLEGAL_ACTION",
  "-ILLEGAL_ACTION",
  "JISHOGI",
  "KACHI",
  "HIKIWAKE",
  "MAX_MOVES",
  "MATTA",
  "TSUMI",
  "FUZUMI",
  "ERROR",
]);

function cutAtHiddenSpecials(moves: JKFMove[]): JKFMove[] {
  const end = moves.findIndex((m) => m.special !== undefined && !SHOWN_SPECIALS.has(m.special));
  const shown = end === -1 ? moves : moves.slice(0, end);
  return shown.map((m) => (m.forks ? { ...m, forks: m.forks.map(cutAtHiddenSpecials) } : m));
}
