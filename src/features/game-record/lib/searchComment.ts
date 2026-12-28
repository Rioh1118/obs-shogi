import { createMoveByUSI, doMove, formatKIFMove, positionFromSFEN, type Move } from "oxshogi";

import { toSenteEvaluation, type AnalysisCandidate, type Evaluation } from "@/entities/engine";
import { GOTE_KIF_MARK, SENTE_KIF_MARK } from "@/shared/lib/turn";

// ShogiGUI の読み筋のコメントの形式。KIF のコメントの行は先頭の `*` を1つ除いて読み取るので、ファイルでは `**対局` になる。
const SEARCH_COMMENT_HEAD = "*対局";

export function isSearchCommentLine(line: string): boolean {
  return line.startsWith(SEARCH_COMMENT_HEAD);
}

/** 読み筋のコメントの評価値。`centipawn` の `value` は、先手が有利な場合に正になる。`moves` は、手数がない詰みの場合に `null` */
export type SearchCommentValue =
  | { kind: "centipawn"; value: number }
  | { kind: "mate"; mater: "sente" | "gote"; moves: number | null };

/** 最初の読み筋のコメントの評価値を返す。評価値がない場合と、読み取れない場合は `null` を返す。 */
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
