import type { JKFData, JKFMove } from "@/entities/kifu/model/jkf";
import type { KifuFormat } from "@/entities/kifu/model/kifu";
import { sanitizeJkf } from "@/entities/kifu/lib/sanitizeJkf";
import { completeJkfMoves, type LooseJkf } from "@/entities/kifu/lib/completeJkfMoves";
import { firstLineOutsideMovelessKifu } from "@/entities/kifu/lib/movelessKifu";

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

/**
 * 棋譜を読み取れなかったエラー。`message` は画面に表示する日本語の文、`cause` は oxshogi が返した、
 * 開発者向けの原因である
 */
export class KifuParseError extends Error {
  readonly cause?: Error | string;
  constructor(message: string, cause?: Error | string) {
    super(message);
    this.name = "KifuParseError";
    this.cause = cause;
  }
}

export type ParsedKifu = {
  detectedFormat: KifuFormat;
  jkf: JKFData;
};

function stripBom(s: string): string {
  return s.replace(/^\uFEFF/, "");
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

function jkfFromRecord(rec: KifuRecord): JKFData {
  const jkf = exportJKF(rec) as JKFData;
  return sanitizeJkf({ ...jkf, moves: cutAtHiddenSpecials(jkf.moves) });
}

function countMoves(jkf: JKFData): number {
  return jkf.moves.length - 1;
}

function withCompletedMoves(text: string): string {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return text;
  }
  if (!isLooseJkf(parsed)) return text;
  try {
    return JSON.stringify(completeJkfMoves(parsed));
  } catch {
    return text;
  }
}

function isLooseJkf(value: unknown): value is LooseJkf {
  return typeof value === "object" && value !== null && Array.isArray((value as LooseJkf).moves);
}

function importRecord(text: string, format: KifuFormat, message: string): KifuRecord {
  try {
    switch (format) {
      case "csa":
        return importCSA(text).record;
      case "ki2":
        return importKI2(text).record;
      case "kif":
        return importKIF(text).record;
      case "jkf":
        return importJKFString(withCompletedMoves(text));
    }
  } catch (e) {
    throw new KifuParseError(message, e instanceof Error ? e : String(e));
  }
}

function kifuFormatOf(type: RecordFormatType): KifuFormat {
  switch (type) {
    case "CSA":
      return "csa";
    case "KI2":
      return "ki2";
    case "KIF":
      return "kif";
    default:
      return "jkf";
  }
}

const QUOTED_LINE_LIMIT = 40;

function quoteLine(line: string): string {
  const chars = Array.from(line.trim());
  return chars.length > QUOTED_LINE_LIMIT
    ? `${chars.slice(0, QUOTED_LINE_LIMIT).join("")}…`
    : chars.join("");
}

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
export function parseKifuContentToJKF(raw: string, format: KifuFormat): JKFData {
  const withoutBom = stripBom(raw);
  const text = withoutBom.trim();
  if (!text) throw new KifuParseError("空の棋譜です。");

  const jkf = jkfFromRecord(importRecord(text, format, `棋譜(${format})を読み込めませんでした。`));

  if (countMoves(jkf) === 0) {
    const unread = firstLineOutsideMovelessKifu(withoutBom, format);
    if (unread) {
      throw new KifuParseError(
        `指し手を1つも読み取れませんでした。${unread.lineNumber}行目「${quoteLine(unread.text)}」を${format.toUpperCase()}の行として読めません。形式と文字コードを確認してください。`,
      );
    }
  }
  return jkf;
}

/**
 * 形式を判定して、文字列を棋譜に変換する。`detectedFormat` は内容から判定した形式で、ファイルの
 * 拡張子と一致しない場合がある。
 *
 * 棋譜ではない文章を、指し手がない棋譜として返す場合がある。棋譜として使用できるかどうかは
 * `readKifuText` で判定する。盤で再生できない手の扱いは `parseKifuContentToJKF` と同じである。
 *
 * @throws {KifuParseError} 空の文字列の場合、形式を判定できない場合、oxshogi が読み取れない場合
 */
export function parseKifuStringToJKF(raw: string): ParsedKifu {
  const text = stripBom(raw).trim();
  if (!text) throw new KifuParseError("空の棋譜です。");

  if (text.startsWith("{") || text.startsWith("[")) {
    const rec = importRecord(text, "jkf", "JKF(JSON)を読み込めませんでした。");
    return { detectedFormat: "jkf", jkf: jkfFromRecord(rec) };
  }

  let fmt: RecordFormatType;
  try {
    fmt = detectRecordFormat(text);
  } catch (e) {
    throw new KifuParseError(
      "棋譜形式の判定に失敗しました。",
      e instanceof Error ? e.message : String(e),
    );
  }

  const detectedFormat = kifuFormatOf(fmt);
  const rec = importRecord(text, detectedFormat, "棋譜を読み込めませんでした。");
  return { detectedFormat, jkf: jkfFromRecord(rec) };
}

/**
 * 棋譜の文字列を読み取った結果。`message` は画面に表示する日本語の文、`cause` は開発者向けの
 * 原因である。`moves` は本譜の手数である
 */
export type KifuReadResult =
  | { readable: true; format: KifuFormat; moves: number; jkf: JKFData }
  | { readable: false; message: string; cause?: string };

/**
 * 文字列が棋譜として使用できるかどうかを判定する。本譜に手が1つもない場合は、`readable` が
 * 偽になる。途中に読み取れない行がある場合は、その前までの手がある棋譜を返す。例外を発生させない
 */
export function readKifuText(raw: string): KifuReadResult {
  try {
    const { detectedFormat, jkf } = parseKifuStringToJKF(raw);
    const moves = countMoves(jkf);
    if (moves <= 0) {
      return { readable: false, message: "指し手を1つも読み取れませんでした。" };
    }
    return { readable: true, format: detectedFormat, moves, jkf };
  } catch (e) {
    if (e instanceof KifuParseError) {
      return { readable: false, message: e.message, cause: String(e.cause) };
    }
    return { readable: false, message: "棋譜として読み取れませんでした。", cause: String(e) };
  }
}
