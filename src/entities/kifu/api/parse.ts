import type { JKFData } from "@/entities/kifu/model/jkf";
import type { KifuFormat } from "@/entities/kifu/model/kifu";
import { sanitizeJkf } from "@/entities/kifu/lib/sanitizeJkf";
import { cloneJkf } from "@/entities/kifu/lib/cloneJkf";
import { firstLineOutsideMovelessKifu } from "@/entities/kifu/lib/movelessKifu";

import { Normalizer } from "json-kifu-format";
import {
  detectRecordFormat,
  RecordFormatType,
  importKIF,
  importKI2,
  importCSA,
  importJKFString,
  exportJKF,
  type ImmutableRecord,
} from "tsshogi";

/**
 * 棋譜を `JKFData` にできなかったことを表す
 *
 * `message` はそのまま利用者に見せる想定で日本語で書く。`cause` には tsshogi や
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
 * どの形式から読んでも表記が揃うようにする
 *
 * 戻り値は表示だけでなく保存にも使われる正規形。ここで足した `same` / `relative` は
 * 書き戻したファイルにも出る。
 *
 * 「同」や相対表記は棋譜テキストに書かれていた分しか入らない。CSA には「同」の表記が
 * 無いため、これを通さないと同じ手が形式によって「☖２二銀」と「☖同　銀」に割れる。
 * 手を足す側（`applyMoveWithBranch`）は足した1手しか正規化しないので、
 * ここで揃わなかった手は開いている間ずっと揃わない。
 *
 * 盤上で再生できない手を含む棋譜では正規化が throw する。そのときは元をそのまま返すが、
 * 揃わないのは表記だけではない。**その手より先へは進めない**（`goto` がそこで失敗する）。
 */
function normalizeNotation(jkf: JKFData): JKFData {
  try {
    // 正規化は失敗した手に color / same / capture などを書き込んでから throw する。
    // 「同」を tsshogi が先に埋めるのは KIF と KI2 だけで、CSA と JKF は埋めない。
    // コピーを渡さないと、それらの形式で中途半端に書き換わった棋譜が保存側まで流れる。
    return Normalizer.normalizeMinimal(cloneJkf(jkf));
  } catch {
    // 開けること自体を優先して未正規化のまま返す。
    return jkf;
  }
}

/**
 * CSA の `$EVENT` を、tsshogi が入れた `表題` の欄から `棋戦` の欄へ移す
 *
 * tsshogi は `$EVENT` を `表題` として読む（`node_modules/tsshogi/dist/esm/csa.mjs` の、
 * CSA の欄名を tsshogi の欄へ写す表）。保存で CSA を書く変換クレートは `棋戦` だけを `$EVENT` に書き、
 * `表題` を書かない。移さないと、CSA で保存したときに棋戦（`$EVENT`）がファイルから消える。
 * CSA に `表題` に当たる行は無いので、CSA から読んだ `表題` は必ず `$EVENT` から来ている。
 */
function readCsaEventAsEvent(jkf: JKFData): JKFData {
  const { 表題: event, ...rest } = jkf.header ?? {};
  if (event === undefined) return jkf;
  return { ...jkf, header: { ...rest, 棋戦: event } };
}

/**
 * tsshogi が読んだ棋譜を `JKFData` にする。棋譜テキストから `JKFData` を作る経路は全てここを通す。
 *
 * 「空の変化を含まない」は `JKFData` の不変条件なので、満たす責任は型を所有する
 * このスライスにある。呼び出し側で `sanitizeJkf` を掛けると、掛けたかどうかが
 * 型から読めない `JKFData` が生まれる。
 */
function jkfFromRecord(rec: ImmutableRecord, format: KifuFormat): JKFData {
  const jkf = sanitizeJkf(normalizeNotation(exportJKF(rec) as JKFData));
  return format === "csa" ? readCsaEventAsEvent(jkf) : jkf;
}

/** 本譜の手数。`moves` の先頭は初期局面の要素なので数えない */
function countMoves(jkf: JKFData): number {
  return jkf.moves.length - 1;
}

function importRecord(text: string, format: KifuFormat) {
  switch (format) {
    case "csa":
      return importCSA(text);
    case "ki2":
      return importKI2(text);
    case "kif":
      return importKIF(text);
    case "jkf":
      return importJKFString(text);
  }
}

function kifuFormatOf(type: RecordFormatType): KifuFormat {
  switch (type) {
    case RecordFormatType.CSA:
      return "csa";
    case RecordFormatType.KI2:
      return "ki2";
    case RecordFormatType.KIF:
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
 * 投げるのは、空文字のとき、tsshogi が `Error` を返したとき、**指し手を1つも読めず、
 * 指し手の無い棋譜には書かれない行があるとき**（`firstLineOutsideMovelessKifu`）。
 * KIF、KI2、CSA のインポータは指し手を1つも読めなくても空の record を返すので、最後の検査が無いと
 * 読めなかった本文が0手の棋譜として開き、次の保存で上書きされる。
 *
 * 指し手の無い棋譜は、ヘッダ・初期局面・手番・指し手の見出し・コメントの行だけなら返す。
 * 新規作成した直後の棋譜はこの形。3手目から壊れた棋譜は2手として返る。
 *
 * 返り値は空の変化を含まない（`sanitizeJkf`）。
 *
 * 盤上で再生できない手を含む棋譜では投げず、未正規化のまま返る。その手以降へ `JKFPlayer.goto` は進めないので、
 * 局面を動かす側は `goto` が失敗しうる前提で境界を用意する。レンダ中に呼ぶと画面が落ちる。
 *
 * @throws {KifuParseError} 棋譜として読めなかったとき
 */
export function parseKifuContentToJKF(raw: string, format: KifuFormat): JKFData {
  const withoutBom = stripBom(raw);
  const text = withoutBom.trim();
  if (!text) throw new KifuParseError("空の棋譜です。");

  const rec = importRecord(text, format);
  if (rec instanceof Error) {
    throw new KifuParseError(`棋譜(${format})を読み込めませんでした。`, rec);
  }
  const jkf = jkfFromRecord(rec, format);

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
    const rec = importJKFString(text);
    if (rec instanceof Error) throw new KifuParseError("JKF(JSON)を読み込めませんでした。", rec);
    return { detectedFormat: "jkf", jkf: jkfFromRecord(rec, "jkf") };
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
  const rec = importRecord(text, detectedFormat);
  if (rec instanceof Error) throw new KifuParseError("棋譜を読み込めませんでした。", rec);

  return { detectedFormat, jkf: jkfFromRecord(rec, detectedFormat) };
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
    // それ以外（tsshogi の内部から抜けた `RangeError` など）は英文なので出さない
    if (e instanceof KifuParseError) {
      return { readable: false, message: e.message, cause: String(e.cause) };
    }
    return { readable: false, message: "棋譜として読み取れませんでした。", cause: String(e) };
  }
}
