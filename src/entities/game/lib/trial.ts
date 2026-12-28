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

export function trialFrom(originSfen: string): TrialState {
  return {
    origin: originSfen,
    rows: [{ kind: "start", sfen: originSfen }],
    selected: 0,
    rearranging: false,
  };
}

function restartFrom(trial: TrialState, sfen: string): TrialState {
  return { ...trial, rows: [{ kind: "start", sfen }], selected: 0 };
}

function positionPart(sfen: string): string {
  return sfen.trim().split(/\s+/).slice(0, 3).join(" ");
}

function moveNumberOf(sfen: string): number {
  return Number(sfen.trim().split(/\s+/)[3]) || 1;
}

/** 検討盤の最初の行の局面が、元の局面と同じかを返す。SFEN の手数は比較しない */
export function startsAtOrigin(trial: TrialState): boolean {
  return positionPart(trial.rows[0].sfen) === positionPart(trial.origin);
}

export function selectedRowOf(trial: TrialState): TrialRow {
  return trial.rows[trial.selected];
}

/** 検討盤の元の局面の手番を返す。選択している行の局面の手番ではない */
export function originTurnOf(trial: TrialState): Color {
  return ShogiBoard.fromSfen(trial.origin).turn;
}

/**
 * 選択している行の次に `row` を追加して選択した検討盤を返す。選択している行より後の行は破棄する。
 */
export function pushTrialRow(trial: TrialState, row: TrialRow): TrialState {
  const rows = [...trial.rows.slice(0, trial.selected + 1), row];
  return { ...trial, rows, selected: rows.length - 1 };
}

function nextRowSfen(trial: TrialState, board: ShogiBoard): string {
  return board.toSFENString(moveNumberOf(trial.rows[0].sfen) + trial.selected + 1);
}

/**
 * `sfen` の局面を最初の行にした検討盤を返す。`sfen` の局面が、選択している行の局面と同じ場合は、
 * `trial` をそのまま返す。SFEN の手数は比較しないで、選択している行の手数を使用する。
 */
export function rearrangedTo(trial: TrialState, sfen: string): TrialState {
  const current = selectedRowOf(trial).sfen;
  if (positionPart(sfen) === positionPart(current)) return trial;
  const parts = sfen.trim().split(/\s+/).slice(0, 3);
  return restartFrom(trial, [...parts, String(moveNumberOf(current))].join(" "));
}

/**
 * 選択している行の局面の手番を相手に渡し、その局面を最初の行にした検討盤を返す。手番の側の玉に
 * 王手が掛かっている場合は `null` を返す。SFEN の手数は変更しない。
 */
export function passTurnFrom(trial: TrialState): TrialState | null {
  const { sfen } = selectedRowOf(trial);
  if (isSideToMoveInCheck(sfen)) return null;
  const board = ShogiBoard.fromSfen(sfen);
  board.turn = oppositeColor(board.turn);
  return restartFrom(trial, board.toSFENString(moveNumberOf(sfen)));
}

/**
 * 選択している行の局面で `move` を指した行を返す。
 *
 * @throws {Error} `move` を指すことができない場合
 */
export function moveRow(trial: TrialState, move: StandardMoveFormat): TrialRow {
  const board = ShogiBoard.fromSfen(selectedRowOf(trial).sfen);
  doMove(board, toIMoveMoveFormat(move));
  return { kind: "move", sfen: nextRowSfen(trial, board), move };
}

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
 * 検討盤の行に表示する文を、行の順に返す。最初の行は「元の局面」か「変えた局面」で、2行目以降は
 * 棋譜の指し手の一覧と同じ表記の指し手である。指し手を表記に変換できない行は、空の文字列になる。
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
