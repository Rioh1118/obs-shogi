import type { JKFData, JKFMoveMove, JKFPlace, JKFTime } from "@/entities/kifu/model/jkf";
import { ShogiBoard } from "@/shared/lib/shogi/board";
import { Color } from "@/shared/lib/shogi/values";

type Totals = [number, number];

type LooseMove = {
  move?: Partial<JKFMoveMove>;
  time?: { now?: JKFTime; total?: JKFTime };
  forks?: LooseMove[][];
};

/** 指し手のプロパティの一部がない場合がある JKF */
export type LooseJkf = { initial?: JKFData["initial"]; moves: LooseMove[] };

/**
 * 指し手のプロパティのうち、局面から決定できる値（`color`、盤の駒の `piece`、`same` の手の `to`、
 * `time.total`）を設定した複製を返す。盤で再生できない手がある場合は、その手順の残りの手に
 * 設定しない。
 *
 * oxshogi の JKF の読み取りは、この値がない手を受け付けない。
 *
 * @throws {Error} 開始局面（`initial`）から盤を作成できない場合
 */
export function completeJkfMoves<T extends LooseJkf>(jkf: T): T {
  const moves = structuredClone(jkf.moves);
  fillLine(moves, ShogiBoard.fromInitial(jkf.initial), undefined, [0, 0]);
  return { ...jkf, moves };
}

function fillLine(
  moves: LooseMove[],
  board: ShogiBoard,
  lastTo: JKFPlace | undefined,
  totals: Totals,
): void {
  for (const element of moves) {
    for (const fork of element.forks ?? []) {
      fillLine(fork, board.clone(), lastTo, [...totals]);
    }
    const move = element.move;
    if (!move) continue;

    const color = board.turn;
    move.color ??= color;
    move.to ??= move.same ? lastTo : undefined;
    const { from, to } = move;
    if (element.time?.now) {
      const total = addTime(totals, color, element.time.now);
      element.time.total ??= total;
    }

    try {
      if (!to) return;
      if (from) {
        const onBoard = board.get(from.x, from.y);
        if (!onBoard) return;
        move.piece ??= onBoard.kind;
        board.move(from.x, from.y, to.x, to.y, move.promote ?? false);
      } else {
        if (!move.piece) return;
        board.drop(to.x, to.y, move.piece, color);
      }
    } catch {
      return;
    }
    lastTo = to;
  }
}

function addTime(totals: Totals, color: Color, now: JKFTime): JKFTime {
  const side = color === Color.Black ? 0 : 1;
  totals[side] += ((now.h ?? 0) * 60 + now.m) * 60 + now.s;
  const total = totals[side];
  return { h: Math.floor(total / 3600), m: Math.floor((total % 3600) / 60), s: total % 60 };
}
