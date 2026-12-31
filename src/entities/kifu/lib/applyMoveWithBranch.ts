import type { JKFMove, JKFMoveMove } from "@/entities/kifu/model/jkf";
import { attackersOf } from "@/shared/lib/shogi/attackers";
import { legalDropsOf, legalMovesFrom } from "@/shared/lib/shogi/legalMoves";
import { relativeNotation } from "@/shared/lib/shogi/notation";
import type { KifuPlayer } from "@/entities/kifu/lib/kifuPlayer";
import { eqMove } from "@/entities/kifu/lib/eqMove";
import { resolveLine } from "@/entities/kifu/lib/resolveLine";

/**
 * `player` の現在の局面で `move` を指して、1手進む。同じ手が本譜または変化にある場合は、その手順に
 * 進む。ない場合は、`player.kifu` に、手順の最後の手または新しい変化として追加する。
 *
 * `player.kifu` を直接変更する。新しい手として追加した `move` は複製しないで棋譜に格納して、
 * `color`、`piece`、`same`、`capture`、`promote`、`relative` を設定する。渡した `move` を、他の
 * 処理で使用しない。
 *
 * @returns 棋譜に手を追加した場合は `true`、棋譜にある手順に進んだだけの場合は `false`
 * @throws {Error} 新しい手が、終局の後の手、合法手ではない手、`to` がない手の場合。棋譜は変更しない
 */
export function applyMoveWithBranch(player: KifuPlayer, move: JKFMoveMove): boolean {
  const curTesuu = player.tesuu;

  const nextFormat = getNextMoveFormat(player, curTesuu);
  if (nextFormat?.move && eqMove(nextFormat.move, move)) {
    player.forward();
    return false;
  }

  if (nextFormat?.forks) {
    for (let i = 0; i < nextFormat.forks.length; i++) {
      const forkLine = nextFormat.forks[i];
      const forkFirst = forkLine?.[0];
      if (forkFirst?.move && eqMove(forkFirst.move, move)) {
        player.forkAndForward(i);
        return false;
      }
    }
  }

  const current = player.currentStream[curTesuu];
  if (current?.special) {
    throw new Error("終局した局面の後には指せません");
  }
  normalizeNewMove(player, current?.move, move);

  if (nextFormat) {
    if (!nextFormat.forks) {
      nextFormat.forks = [];
    }
    const newForkIndex = nextFormat.forks.length;
    nextFormat.forks.push([{ move }]);
    player.forkAndForward(newForkIndex);
    return true;
  }

  appendToCurrentLine(player, { move });
  player.forward();
  return true;
}

function normalizeNewMove(
  player: KifuPlayer,
  prev: JKFMoveMove | undefined,
  move: JKFMoveMove,
): void {
  const to = move.to;
  if (!to) {
    throw new Error("移動先の無い手は棋譜に足せません");
  }
  const shogi = player.shogi;
  move.color = shogi.turn;
  if (move.from) {
    if (prev?.to && prev.to.x === to.x && prev.to.y === to.y) {
      move.same = true;
    }
    const captured = shogi.get(to.x, to.y);
    if (captured) {
      move.capture = captured.kind;
    }
    if (!move.piece) {
      const moved = shogi.get(move.from.x, move.from.y);
      if (!moved) throw new Error("動かす駒が無い手は棋譜に足せません");
      move.piece = moved.kind;
    }
    const from = move.from;
    const legal = legalMovesFrom(shogi.toSFENString(), from).find(
      (candidate) => candidate.to.x === to.x && candidate.to.y === to.y,
    );
    if (!legal) {
      throw new Error("その局面で指せない手は棋譜に足せません");
    }
    if (move.promote && legal.promotion === "never") {
      throw new Error("成れない駒・位置で成る手は棋譜に足せません");
    }
    if (!move.promote && legal.promotion === "forced") {
      throw new Error("行き所の無い駒は成らずに進められません");
    }
    if (!move.promote && legal.promotion === "optional") {
      move.promote = false;
    }
    const relative = relativeNotation(shogi, { from, to, piece: move.piece });
    if (relative) move.relative = relative;
  } else {
    const sfen = shogi.toSFENString();
    const droppable = legalDropsOf(sfen, shogi.turn, move.piece).some(
      (drop) => drop.to.x === to.x && drop.to.y === to.y,
    );
    if (!droppable) {
      throw new Error("その局面で指せない手は棋譜に足せません");
    }
    if (attackersOf(sfen, to, { color: shogi.turn, kind: move.piece }).length > 0) {
      move.relative = "H";
    }
  }
}

function appendToCurrentLine(player: KifuPlayer, entry: JKFMove): void {
  const stream = player.currentStream;
  const { line } = resolveLine(player.kifu, player.getForkPointers(), player.tesuu + 1);
  line.push(entry);
  stream.push(entry);
}

function getNextMoveFormat(player: KifuPlayer, tesuu: number): JKFMove | undefined {
  const currentStream = player.currentStream;

  if (!currentStream || tesuu + 1 >= currentStream.length) {
    return undefined;
  }

  return currentStream[tesuu + 1];
}
