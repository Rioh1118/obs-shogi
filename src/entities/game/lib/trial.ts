import { doMove } from "@/entities/kifu/lib/kifuPlayer";
import { oppositeColor, ShogiBoard } from "@/shared/lib/shogi/board";
import { isSideToMoveInCheck } from "@/shared/lib/shogi/inCheck";
import { formatMoveSequence } from "@/shared/lib/shogi/moveText";
import type { BoardMove, Color } from "@/shared/lib/shogi/values";
import type {
  GameView,
  PiecePlacement,
  StandardMoveFormat,
  TrialRow,
  TrialState,
} from "@/entities/game/model/types";
import { copyPieces } from "@/entities/game/lib/cursorView";
import { toIMoveMoveFormat } from "@/entities/game/lib/moveConverter";
import { toUsiMove } from "@/entities/game/lib/usiMove";

/** 棋譜の局面を元の局面として、検討盤を始める */
export function trialFrom(originSfen: string): TrialState {
  return {
    origin: originSfen,
    rows: [{ kind: "start", sfen: originSfen }],
    selected: 0,
    rearranging: false,
  };
}

/** `sfen` を手を指し始める局面にして、一覧をやり直す。元の局面は変えない */
function restartFrom(trial: TrialState, sfen: string): TrialState {
  return { ...trial, rows: [{ kind: "start", sfen }], selected: 0 };
}

/** SFEN の手数の欄を除いた部分。駒の配置・手番・持ち駒が同じなら同じ文字列になる */
function positionPart(sfen: string): string {
  return sfen.trim().split(/\s+/).slice(0, 3).join(" ");
}

function moveNumberOf(sfen: string): number {
  return Number(sfen.trim().split(/\s+/)[3]) || 1;
}

/** 一覧の手を指し始めた局面が、元の局面と同じか（手番を2回渡して戻ったときも同じ） */
export function startsAtOrigin(trial: TrialState): boolean {
  return positionPart(trial.rows[0].sfen) === positionPart(trial.origin);
}

/** 盤に出している行 */
export function selectedRowOf(trial: TrialState): TrialRow {
  return trial.rows[trial.selected];
}

/** 元の局面の手番。ヘッダは検討盤の間も棋譜の手番を出し、棋譜の位置は元の局面から動かない */
export function originTurnOf(trial: TrialState): Color {
  return ShogiBoard.fromSfen(trial.origin).turn;
}

/**
 * 選んでいる行の後ろへ1行を足し、その行を選ぶ。選んでいる行より後の行は消す
 * （検討盤の一覧は変化を持たない1本の線）。
 */
export function pushTrialRow(trial: TrialState, row: TrialRow): TrialState {
  const rows = [...trial.rows.slice(0, trial.selected + 1), row];
  return { ...trial, rows, selected: rows.length - 1 };
}

/**
 * 次に足す行の SFEN を書く。手数の欄は元の局面の手数に行の番号を足した値。
 *
 * 0 番の行が棋譜の `currentSfen` と同じ文字列になるので、棋譜盤で読んだ候補手のキャッシュ
 * （鍵は SFEN の全体）が検討盤の0番の行にも当たる。
 */
function nextRowSfen(trial: TrialState, board: ShogiBoard): string {
  return board.toSFENString(moveNumberOf(trial.rows[0].sfen) + trial.selected + 1);
}

/**
 * 置き直した局面 `sfen` から一覧をやり直した検討盤。局面が盤の局面と同じなら `trial` をそのまま返す。
 *
 * 手数の欄は選んでいた行のまま。0行目から置き直して元の配置に戻すと、元の SFEN と同じ文字列になる。
 * 指した後の行から戻したときは手数の欄だけが違うが、「元の局面」かは `startsAtOrigin` が手数を除いて比べる。
 */
export function rearrangedTo(trial: TrialState, sfen: string): TrialState {
  const current = selectedRowOf(trial).sfen;
  if (positionPart(sfen) === positionPart(current)) return trial;
  const parts = sfen.trim().split(/\s+/).slice(0, 3);
  return restartFrom(trial, [...parts, String(moveNumberOf(current))].join(" "));
}

/**
 * 選んでいる行の局面の手番を相手に渡し、その局面から一覧をやり直した検討盤。
 * 手番の側の玉に王手がかかっていれば `null`。
 *
 * 手数の欄は渡す前の局面のまま。元の局面で2回渡すと元の局面と同じ文字列に戻り、候補手のキャッシュに当たる。
 */
export function passTurnFrom(trial: TrialState): TrialState | null {
  const { sfen } = selectedRowOf(trial);
  if (isSideToMoveInCheck(sfen)) return null;
  const board = ShogiBoard.fromSfen(sfen);
  board.turn = oppositeColor(board.turn);
  return restartFrom(trial, board.toSFENString(moveNumberOf(sfen)));
}

/** 選んでいる行の局面で `move` を指した行。投げるのは指せない手を渡したとき */
export function moveRow(trial: TrialState, move: StandardMoveFormat): TrialRow {
  const board = ShogiBoard.fromSfen(selectedRowOf(trial).sfen);
  doMove(board, toIMoveMoveFormat(move));
  return { kind: "move", sfen: nextRowSfen(trial, board), move };
}

/** `GameView` の盤の局面の欄を、検討盤の選んでいる行から組む */
export function trialBoardView(
  trial: TrialState,
): Pick<GameView, "pieces" | "lastMove" | "currentTurn" | "currentSfen"> {
  const row = selectedRowOf(trial);
  const board = ShogiBoard.fromSfen(row.sfen);
  return {
    pieces: copyPieces(board) satisfies PiecePlacement,
    lastMove: row.kind === "move" ? highlightOf(row.move) : null,
    currentTurn: board.turn,
    currentSfen: row.sfen,
  };
}

function highlightOf(move: StandardMoveFormat): BoardMove {
  return { from: move.from, to: move.to, kind: move.piece, color: move.color };
}

/**
 * 行ごとの表記。手の行は棋譜の一覧と同じ書式（`☖８四歩`）。
 *
 * 0行目は「元の局面」か「変えた局面」。指した手は0行目からの1つの手順として書くので「同」が付く。
 */
export function trialRowTexts(trial: TrialState): string[] {
  const texts: string[] = [];
  const runStart = trial.rows[0].sfen;
  let runUsi: string[] = [];
  for (const row of trial.rows) {
    if (row.kind === "start") {
      texts.push(startsAtOrigin(trial) ? "元の局面" : "変えた局面");
      continue;
    }
    const usi = toUsiMove(row.move);
    if (usi === null) {
      texts.push("");
      continue;
    }
    runUsi = [...runUsi, usi];
    const formatted = formatMoveSequence(runStart, runUsi);
    texts.push(formatted.length === runUsi.length ? formatted[formatted.length - 1].move : "");
  }
  return texts;
}
