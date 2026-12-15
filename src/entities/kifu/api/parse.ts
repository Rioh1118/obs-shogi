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
 * 棋譜を `JKFData` にできなかったことを表す
 *
 * `message` はそのまま利用者に見せる想定で日本語で書く。`cause` には oxshogi の読み手や
 * 形式判定が返した理由が入るが、こちらは利用者向けではない。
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
  /**
   * 中身から判定した形式
   *
   * 拡張子とは独立に決まるので、`.kif` に CSA が入っていれば `"csa"` になる。
   * 保存形式は拡張子から決めているので（`file-tree/api/adapter.ts` の `kifuFormat`）、
   * この値と一致するとは限らない。
   */
  detectedFormat: KifuFormat;
  jkf: JKFData;
};

function stripBom(s: string): string {
  return s.replace(/^\uFEFF/, "");
}

/**
 * 画面が出す特殊な手の語。JKF の仕様にある語で、前の読み手（tsshogi）が書き出したのはこれだけ。
 *
 * oxshogi はほかの手（封じ手 `FUUJITE`、不戦勝 `FUSENSHO`、不戦敗 `FUSENPAI`、名前だけの手の `トライ` など）も
 * 書き出す。局面検索の索引はそれらを歩かず、変化の番号にも数えない（`src-tauri/src/search/index/index_builder.rs`
 * の `is_hidden_from_the_viewer`）。画面が出すと、当たりの位置が別の変化を指す。
 */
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

/** 画面が出さない特殊な手で線を切る。その手に付いた変化も消える。その手で始まる変化は空になる */
function cutAtHiddenSpecials(moves: JKFMove[]): JKFMove[] {
  const end = moves.findIndex((m) => m.special !== undefined && !SHOWN_SPECIALS.has(m.special));
  const shown = end === -1 ? moves : moves.slice(0, end);
  return shown.map((m) => (m.forks ? { ...m, forks: m.forks.map(cutAtHiddenSpecials) } : m));
}

/**
 * oxshogi が読んだ版を `JKFData` にする。棋譜テキストから `JKFData` を作る経路は全てここを通す。
 *
 * 表記（「同」・相対の表記）は `exportJKF` が全部の手に書くので、形式によって割れない。
 *
 * 「空の変化を含まない」は `JKFData` の不変条件なので、満たす責任は型を所有する
 * このスライスにある。呼び出し側で `sanitizeJkf` を掛けると、掛けたかどうかが
 * 型から読めない `JKFData` が生まれる。
 */
function jkfFromRecord(rec: KifuRecord): JKFData {
  const jkf = exportJKF(rec) as JKFData;
  return sanitizeJkf({ ...jkf, moves: cutAtHiddenSpecials(jkf.moves) });
}

/** 本譜の手数。`moves` の先頭は初期局面の要素なので数えない */
function countMoves(jkf: JKFData): number {
  return jkf.moves.length - 1;
}

/**
 * JKF の手の欄のうち、局面から決まるのに欠けているものを埋める（`completeJkfMoves`）。
 * JSON として読めない本文、`moves` の無い本文、開始局面を盤にできない本文はそのまま返し、断りは読み手に任せる。
 */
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

/**
 * 形式を決めて読む。読めなければ {@link KifuParseError} を投げる（oxshogi は読めない行で投げる）。
 */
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

/** 利用者に見せる断りに引く、読めなかった行の長さの上限 */
const QUOTED_LINE_LIMIT = 40;

function quoteLine(line: string): string {
  const chars = Array.from(line.trim());
  return chars.length > QUOTED_LINE_LIMIT
    ? `${chars.slice(0, QUOTED_LINE_LIMIT).join("")}…`
    : chars.join("");
}

/**
 * 形式が分かっている棋譜テキストを、開いて保存してよい `JKFData` にする。
 *
 * 投げるのは、空文字のとき、oxshogi の読み手が投げたとき、**指し手を1つも読めず、
 * 指し手の無い棋譜には書かれない行があるとき**（`firstLineOutsideMovelessKifu`）。
 * KIF、KI2、CSA のインポータは指し手を1つも読めなくても空の record を返すので、最後の検査が無いと
 * 読めなかった本文が0手の棋譜として開き、次の保存で上書きされる。
 *
 * 指し手の無い棋譜は、ヘッダ・初期局面・手番・指し手の見出し・コメントの行だけなら返す。
 * 新規作成した直後の棋譜はこの形。3手目から壊れた棋譜は2手として返る。
 *
 * 返り値は空の変化を含まない（`sanitizeJkf`）。
 *
 * 盤上で再生できない手を含む棋譜では投げず、未正規化のまま返る。その手以降へ `KifuPlayer.goto` は進めないので、
 * 局面を動かす側は `goto` が失敗しうる前提で境界を用意する。レンダ中に呼ぶと画面が落ちる。
 *
 * @throws {KifuParseError} 棋譜として読めなかったとき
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
 * 形式が分からない棋譜テキストを、判定した形式ごと `JKFData` にする
 *
 * 未正規化のまま返りうる点と、空の変化を含まない点は {@link parseKifuContentToJKF} と同じ。
 * **読めなかった入力が「0手の棋譜」として返ることがある**点は違う。
 * 指し手の無い本文を断る判定はここに無く、読めたかを決めるのは {@link readKifuText}。
 * 形式の判定そのものに失敗した場合は {@link KifuParseError} になる。
 *
 * @throws {KifuParseError} 形式を判定できないか、棋譜として読めなかったとき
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
 * 棋譜テキストを読めたかどうかの判定。
 *
 * `readable: false` の `message` はそのまま利用者に見せる想定で日本語で書く。`cause` は開発者向けで画面に出さない。
 * その場で何をすればよいかは含めない。貼り付けとファイルを開くのでは次の手が違うので、呼ぶ側が足す。
 */
export type KifuReadResult =
  | { readable: true; format: KifuFormat; moves: number; jkf: JKFData }
  | { readable: false; message: string; cause?: string };

/**
 * 棋譜テキストが棋譜として使えるかを判定する。
 *
 * **`parseKifuStringToJKF` が投げなかったことを「読めた」と読まない。** 棋譜でないただの文章がそのまま通り、
 * 通した先で中身の無いファイルが作られて元のテキストが失われる。
 *
 * 穴はパーサの性質で、棋譜テキストを受け取るどの経路にも在るので、この判定を呼ぶ側に写さない。
 * 判定できるのは「1手も読めなかった」までで、3手目から壊れた棋譜は「2手」として読める。
 */
export function readKifuText(raw: string): KifuReadResult {
  try {
    const { detectedFormat, jkf } = parseKifuStringToJKF(raw);
    const moves = countMoves(jkf);
    if (moves <= 0) {
      return { readable: false, message: "指し手を1つも読み取れませんでした。" };
    }
    // 呼ぶ側は対局者名や初期局面を出すのに要る。欄名を知る `playerNames` が読むので、ここでは解釈しない
    return { readable: true, format: detectedFormat, moves, jkf };
  } catch (e) {
    // `KifuParseError` の `message` は利用者に見せるために書かれた日本語。
    // それ以外（読み手の内部から抜けた `RangeError` など）は英文なので出さない
    if (e instanceof KifuParseError) {
      return { readable: false, message: e.message, cause: String(e.cause) };
    }
    return { readable: false, message: "棋譜として読み取れませんでした。", cause: String(e) };
  }
}
