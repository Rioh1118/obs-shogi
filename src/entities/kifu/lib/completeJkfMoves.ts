import type { JKFData, JKFMoveMove, JKFPlace, JKFTime } from "@/entities/kifu/model/jkf";
import { ShogiBoard } from "@/shared/lib/shogi/board";
import { Color } from "@/shared/lib/shogi/values";

type Totals = [number, number];

/** 欄が欠けているかもしれない JKF の手。読み手に渡す前の、ファイルの中身そのもの */
type LooseMove = {
  move?: Partial<JKFMoveMove>;
  time?: { now?: JKFTime; total?: JKFTime };
  forks?: LooseMove[][];
};

/** 欄が欠けているかもしれない JKF。`moves` 以外の欄はそのまま返す */
export type LooseJkf = { initial?: JKFData["initial"]; moves: LooseMove[] };

/**
 * 手の欄のうち局面から決まるもの（`color`・盤の手の `piece`・`same` だけの手の `to`・`time.total`）が
 * 欠けていれば、開始局面から指し進めて埋めた写しを返す。
 *
 * 前の読み手（tsshogi）はこれらを局面から決めて読んだので、欄を省いた JKF（手書きや他の道具の出力）も
 * 開けた。oxshogi は欄が欠けると読まず、`same` だけの手は直前の手の行き先に指さない。
 * 盤で指せない手に当たったら、その線の残りは埋めない（読み手が断りを出す）。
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

/** `color` の側の消費時間に `now` を足し、足した後の合計を返す */
function addTime(totals: Totals, color: Color, now: JKFTime): JKFTime {
  const side = color === Color.Black ? 0 : 1;
  totals[side] += ((now.h ?? 0) * 60 + now.m) * 60 + now.s;
  const total = totals[side];
  return { h: Math.floor(total / 3600), m: Math.floor((total % 3600) / 60), s: total % 60 };
}
