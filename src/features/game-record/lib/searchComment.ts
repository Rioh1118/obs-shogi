import { createMoveByUSI, doMove, formatKIFMove, positionFromSFEN, type Move } from "oxshogi";

import { toSenteEvaluation, type AnalysisCandidate, type Evaluation } from "@/entities/engine";
import { GOTE_KIF_MARK, SENTE_KIF_MARK } from "@/shared/lib/turn";

/**
 * 読み筋のコメントの行の頭。ShogiGUI の書式で、対局中のエンジンの読みであることを表す
 * （`docs/spec/features/game-play.md` の「読み筋のコメント」）。
 * KIF の行は頭の `*` を1つ外して読むので、ファイルには `**対局` と書かれる
 */
const SEARCH_COMMENT_HEAD = "*対局";

/** 対局の書き手が書いた、読み筋のコメントの行か */
export function isSearchCommentLine(line: string): boolean {
  return line.startsWith(SEARCH_COMMENT_HEAD);
}

/**
 * 読み筋のコメントにある評価値。先手から見た値。
 *
 * 詰みの `mater` は詰ます側。`moves` は手数で、書かれていなければ `null`
 */
export type SearchCommentValue =
  | { kind: "centipawn"; value: number }
  | { kind: "mate"; mater: "sente" | "gote"; moves: number | null };

/**
 * 1つの手のコメントから、読み筋の行の評価値を読む。{@link searchCommentLine} が書く形と、同じ書式の ShogiGUI の棋譜を読む。
 *
 * 読むのは `*対局` で始まり `評価値 <値>` を含む最初の1行だけ。その行の値が整数でも
 * `詰N`・`-詰N`・`詰`・`-詰` でもなければ、後の行を見ずに `null` を返す
 * （`docs/spec/features/eval-view.md` の「評価値のグラフ」）
 */
export function searchCommentValue(comments: readonly string[]): SearchCommentValue | null {
  for (const line of comments) {
    if (!isSearchCommentLine(line)) continue;
    const token = /(?:^|\s)評価値 (\S+)/.exec(line)?.[1];
    if (token === undefined) continue;
    return parseValueToken(token);
  }
  return null;
}

function parseValueToken(token: string): SearchCommentValue | null {
  if (/^-?\d+$/.test(token)) return { kind: "centipawn", value: Number(token) };
  const mate = /^(-?)詰(\d+)?$/.exec(token);
  if (mate === null) return null;
  return {
    kind: "mate",
    mater: mate[1] === "-" ? "gote" : "sente",
    moves: mate[2] === undefined ? null : Number(mate[2]),
  };
}

/**
 * エンジンが指した手に付ける、読み筋のコメントの1行を組む。
 *
 * `*対局 時間 00:12.0 深さ 24 ノード数 9123456 評価値 -41 読み筋 ▲同　歩(25) △同　角(88)`
 *
 * - 評価値は先手から見た値に直す。詰みは `詰N`（先手が詰ます）／`-詰N`、手数の分からない詰みは `詰` ／ `-詰`
 * - 読み筋の先頭が指した手と同じなら外す
 * - 欠けている欄は書かない。書ける欄が1つも無ければ `null`
 *
 * @param sfenBefore 指す前の局面
 * @param search その手を決めた探索の読み。評価値は指した側から見た値のまま
 */
export function searchCommentLine(
  sfenBefore: string,
  usiMove: string,
  search: AnalysisCandidate,
): string | null {
  const position = positionFromSFEN(sfenBefore);
  if (position === undefined) return null;
  const blackMoved = position.color === "black";

  const fields: string[] = [];
  if (typeof search.time_ms === "number") fields.push(`時間 ${formatSearchTime(search.time_ms)}`);
  if (typeof search.depth === "number") fields.push(`深さ ${search.depth}`);
  if (typeof search.nodes === "number") fields.push(`ノード数 ${search.nodes}`);
  const evaluation = toSenteEvaluation(search.evaluation, blackMoved);
  if (evaluation !== null) fields.push(`評価値 ${formatSenteEvaluation(evaluation)}`);
  const pv = formatPv(sfenBefore, usiMove, search.pv_line);
  if (pv !== "") fields.push(`読み筋 ${pv}`);

  if (fields.length === 0) return null;
  return [SEARCH_COMMENT_HEAD, ...fields].join(" ");
}

/** `00:12.0` の形。分は2桁に満たなければ0で埋める */
function formatSearchTime(ms: number): string {
  const tenths = Math.floor(ms / 100);
  const minutes = Math.floor(tenths / 600);
  const seconds = Math.floor((tenths % 600) / 10);
  const tenth = tenths % 10;
  return `${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}.${tenth}`;
}

function formatSenteEvaluation(evaluation: Evaluation): string {
  const kind = evaluation.kind;
  if (kind === "Centipawn") return String(evaluation.value);
  if ("MateInMoves" in kind) {
    const moves = kind.MateInMoves;
    return moves < 0 ? `-詰${-moves}` : `詰${moves}`;
  }
  return kind.MateUnknown ? "詰" : "-詰";
}

/**
 * 読み筋を `▲同　歩(25) △同　角(88)` の形にする。指した手と同じ先頭は外し、指した後の局面から読む。
 * 盤上で指せない手に当たったら、その手の前で切る
 */
function formatPv(sfenBefore: string, usiMove: string, pvLine: readonly string[]): string {
  let sfen = sfenBefore;
  let rest = pvLine;
  let previous: Move | undefined;
  if (pvLine[0] === usiMove) {
    const played = createMoveByUSI(sfen, usiMove);
    const next = played && doMove(sfen, played);
    if (!played || !next) return "";
    sfen = next;
    previous = played;
    rest = pvLine.slice(1);
  }

  const texts: string[] = [];
  for (const usi of rest) {
    const move = createMoveByUSI(sfen, usi);
    if (move === undefined) break;
    const next = doMove(sfen, move);
    if (next === undefined) break;
    texts.push(
      (move.color === "black" ? SENTE_KIF_MARK : GOTE_KIF_MARK) +
        formatKIFMove(move, previous ? { prev: previous } : null),
    );
    sfen = next;
    previous = move;
  }
  return texts.join(" ");
}
