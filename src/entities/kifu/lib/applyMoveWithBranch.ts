import type { JKFMove, JKFMoveMove } from "@/entities/kifu/model/jkf";
import { attackersOf } from "@/shared/lib/shogi/attackers";
import { legalDropsOf, legalMovesFrom } from "@/shared/lib/shogi/legalMoves";
import { relativeNotation } from "@/shared/lib/shogi/notation";
import type { KifuPlayer } from "@/entities/kifu/lib/kifuPlayer";
import type { ForkPointer } from "@/entities/kifu/model/cursor";
import { eqMove } from "@/entities/kifu/lib/eqMove";
import { resolveLine } from "@/entities/kifu/lib/resolveLine";

export type ApplyMoveResult = {
  /** 既存の手（本譜 or 既存分岐）を使ったか */
  usedExisting: boolean;
  /** 棋譜に新しい分岐を1本足したか */
  createdNew: boolean;
  /** 適用後の手数 */
  tesuu: number;

  /** 現在ルートの分岐選択の履歴 */
  forkPointers: ForkPointer[];
};

/**
 * 現在の局面に move を適用する。
 * 1. 同じ手が本譜にあれば forward()
 * 2. 同じ手が forks にあれば forkAndForward()
 * 3. 無ければ新規分岐（次手が無ければ線の末尾）として追加
 *
 * 渡した `move` は棋譜が所有する。コピーせずそのまま収まり、正規化が
 * `color` / `piece` / `same` / `capture` / `promote` / `relative` を書き加える。
 * 呼び出し側は同じオブジェクトを使い回さないこと。
 *
 * **正規化するのは足した1手だけ。** 棋譜の他の手には触らない。
 *
 * @throws {Error} 終局の手（投了など）の後に足そうとしたとき、`move.to` が無いとき、
 *   盤上で指せない手のとき。いずれも棋譜を書き換える前に投げる
 */
export function applyMoveWithBranch(player: KifuPlayer, move: JKFMoveMove): ApplyMoveResult {
  const curTesuu = player.tesuu;

  // 1) 本譜の次の手へ合流
  const nextFormat = getNextMoveFormat(player, curTesuu);
  if (nextFormat?.move && eqMove(nextFormat.move, move)) {
    player.forward();
    return buildResult(player, "existing");
  }

  // 2) 既存変化合流
  if (nextFormat?.forks) {
    for (let i = 0; i < nextFormat.forks.length; i++) {
      const forkLine = nextFormat.forks[i];
      const forkFirst = forkLine?.[0];
      if (forkFirst?.move && eqMove(forkFirst.move, move)) {
        player.forkAndForward(i);
        return buildResult(player, "existing");
      }
    }
  }

  // 3) 新規追加
  //
  // 棋譜全体を正規化し直さない。足した1手の表記だけを埋める。全体を正規化すると、どこか1手でも
  // 盤上で指せない手があるとそこで投げ、1箇所の壊れた変化のせいで無関係な局面にも1手も足せなくなる。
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
    return buildResult(player, "created");
  }

  // 末端（次手が存在しない）: 今いる線の末尾に足す
  appendToCurrentLine(player, { move });
  player.forward();
  return buildResult(player, "created");
}

/**
 * 現局面で指す `move` に、`Normalizer.normalizeMinimal` が1手ぶんに書き足す情報を埋める
 *
 * 相対表記（`relative`）を埋めないと、分岐一覧で「3九金(49)」と「3九金打」が
 * 同じ文字列になり読み分けられない。
 *
 * その局面の合法手（oxshogi）に無い手は、棋譜に触る前に投げる。
 */
function normalizeNewMove(
  player: KifuPlayer,
  prev: JKFMoveMove | undefined,
  move: JKFMoveMove,
): void {
  // JKF で `to` が無いのは終局などの特殊な手だけで、盤から入る手には必ずある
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
    // 盤（`ShogiBoard.move`）は成れるかを見ずに成らせ、戻すときは成駒を生駒に戻す。
    // 成駒に「成」を付けた手を通すと、1手戻るたびに と金が歩に化ける
    if (move.promote && legal.promotion === "never") {
      throw new Error("成れない駒・位置で成る手は棋譜に足せません");
    }
    // 行き所の無い駒（1段目の歩など）は `promote` が偽でも盤が成らせる。
    // そのまま足すと棋譜には「不成」と残り、戻すと `undoMove` が成駒を盤に置き去りにする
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

/**
 * 今いる線（本譜か、降りている変化）の末尾に1手足し、`player` から見えるようにする
 *
 * `player.currentStream` は線を繋いだ**写し**で、棋譜の配列を足しても伸びない。
 * `KifuPlayer` は写しを、選んだ変化が変わったときにしか作り直さない（作り直しは非公開）ので、
 * 写しの側にも同じ手を足す。写しは棋譜を足す前に取る —— 未構築のまま足すと、
 * 棋譜から組まれた写しに同じ手がもう1つ乗る。
 */
function appendToCurrentLine(player: KifuPlayer, entry: JKFMove): void {
  const stream = player.currentStream;
  const { line } = resolveLine(player.kifu, player.getForkPointers(), player.tesuu + 1);
  line.push(entry);
  stream.push(entry);
}

function buildResult(player: KifuPlayer, outcome: "existing" | "created"): ApplyMoveResult {
  const fps = (player.getForkPointers?.() ?? []) as ForkPointer[];
  return {
    usedExisting: outcome === "existing",
    createdNew: outcome === "created",
    tesuu: player.tesuu,
    forkPointers: fps,
  };
}

function getNextMoveFormat(player: KifuPlayer, tesuu: number): JKFMove | undefined {
  const currentStream = player.currentStream;

  if (!currentStream || tesuu + 1 >= currentStream.length) {
    return undefined;
  }

  return currentStream[tesuu + 1];
}
