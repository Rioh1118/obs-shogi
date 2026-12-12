import { Color, formatKIFMove, Position, type Move } from "tsshogi";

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
  const position = Position.newBySFEN(sfenBefore);
  if (position === null) return null;
  const blackMoved = position.color === Color.BLACK;

  const fields: string[] = [];
  if (typeof search.time_ms === "number") fields.push(`時間 ${formatSearchTime(search.time_ms)}`);
  if (typeof search.depth === "number") fields.push(`深さ ${search.depth}`);
  if (typeof search.nodes === "number") fields.push(`ノード数 ${search.nodes}`);
  const evaluation = toSenteEvaluation(search.evaluation, blackMoved);
  if (evaluation !== null) fields.push(`評価値 ${formatSenteEvaluation(evaluation)}`);
  const pv = formatPv(position, usiMove, search.pv_line);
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
function formatPv(position: Position, usiMove: string, pvLine: readonly string[]): string {
  let rest = pvLine;
  let previous: Move | undefined;
  if (pvLine[0] === usiMove) {
    const played = position.createMoveByUSI(usiMove);
    if (played === null || !position.doMove(played)) return "";
    previous = played;
    rest = pvLine.slice(1);
  }

  const texts: string[] = [];
  for (const usi of rest) {
    const move = position.createMoveByUSI(usi);
    if (move === null) break;
    const text =
      (position.color === Color.BLACK ? SENTE_KIF_MARK : GOTE_KIF_MARK) +
      formatKIFMove(move, { prev: previous });
    if (!position.doMove(move)) break;
    texts.push(text);
    previous = move;
  }
  return texts.join(" ");
}
