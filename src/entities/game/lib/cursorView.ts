import { Color } from "@/shared/lib/shogi/values";
import type { ShogiBoard } from "@/shared/lib/shogi/board";
import type { KifuPlayer } from "@/entities/kifu/lib/kifuPlayer";

import { buildPlayer } from "@/entities/kifu/lib/buildPlayer";
import { computeLeafTesuu } from "@/entities/kifu/lib/leafTesuu";
import {
  plannedCursorFrom,
  ROOT_CURSOR,
  type BranchPlan,
  type KifuCursor,
} from "@/entities/kifu/model/cursor";
import type { JKFData } from "@/entities/kifu/model/jkf";
import { readableCurrentMove } from "@/entities/kifu/lib/readableMove";
import type { GameView, PiecePlacement } from "@/entities/game/model/types";
import { lastMoveHighlight, standardMoveOf } from "@/entities/game/lib/moveConverter";

/** `GameView` のうち、棋譜とカーソルだけから決まる欄と、それを組んだ再生器 */
type CursorView = Omit<
  GameView,
  "legalMoves" | "hasKifu" | "kifu" | "currentTesuu" | "canGoForward" | "canGoBackward" | "trial"
> & {
  player: KifuPlayer | null;
  /** 盤に出ている棋譜。局面を組み立てられない間は `null`（`GameView` の `kifu` の元） */
  jkf: JKFData | null;
};

const EMPTY_CURSOR_VIEW: CursorView = {
  player: null,
  pieces: null,
  jkf: null,
  lastMove: null,
  currentMove: undefined,
  currentMoveText: "",
  currentComments: [],
  currentTurn: Color.Black,
  totalMoves: 0,
  currentSfen: null,
};

/**
 * 分岐の計画どおりに降りたときの終端の手数。棋譜が無いか、末尾まで再生できなければ `null`。
 *
 * カーソルを受けないのは、計画の `te <= tesuu` の部分がカーソルの線と一致する
 * （`docs/state-transitions/game.md` の不変条件1）ので、開始局面から降りても同じ葉に着くため。
 * カーソルを受けると、1手ごとに棋譜の末尾まで辿り直すことになる。
 */
export function leafTesuuOfPlan(jkf: JKFData | null, branchPlan: BranchPlan): number | null {
  if (!jkf) return null;
  try {
    return computeLeafTesuu(jkf, plannedCursorFrom(ROOT_CURSOR, branchPlan));
  } catch {
    return null;
  }
}

/**
 * 棋譜とカーソルから盤の表示を組む。局面を組み立てられなければ空の表示を返す。
 *
 * `leafTesuu` は {@link leafTesuuOfPlan} の値。`null` なら、いま辿っている線の末尾を終端の手数にする。
 *
 * 駒の選択は引数に取らない。選択で作り直すと、局面が変わらないのに `KifuPlayer` が
 * 作り直され、`currentSfen` の同一性が変わって下流のエンジン同期や解析が再実行される。
 */
export function buildCursorView(
  jkf: JKFData | null,
  cursor: KifuCursor | null,
  leafTesuu: number | null,
): CursorView {
  if (!jkf) return EMPTY_CURSOR_VIEW;

  try {
    const player = buildPlayer(jkf, cursor);

    const totalMoves = leafTesuu ?? player.getMaxTesuu();

    // `moves` が空の棋譜には開始局面の要素が無く、`getComments` が投げる
    const comments = player.currentStream.length > 0 ? player.getComments() : [];

    // SFEN の手数は 1 始まりなので、初期局面の tesuu 0 は 1 へ丸める。0 のまま渡すと
    // USI 側で不正な position になる。
    // 投げるのは知らない駒種の後手の駒があるとき（`Piece.toSFENString`）で、盤は描ける。
    let currentSfen: string | null = null;
    try {
      currentSfen = player.shogi.toSFENString(player.tesuu || 1);
    } catch {
      currentSfen = null;
    }

    return {
      player,
      pieces: copyPieces(player.shogi),
      jkf,
      lastMove: lastMoveHighlight(player),
      currentMove: player.tesuu === 0 ? undefined : standardMoveOf(player.getMove()),
      currentMoveText: readableCurrentMove(player),
      currentComments: Array.isArray(comments) ? comments : [],
      currentTurn: player.shogi.turn,
      totalMoves,
      currentSfen,
    };
  } catch {
    return EMPTY_CURSOR_VIEW;
  }
}

export function copyPieces(shogi: ShogiBoard): PiecePlacement {
  return {
    board: shogi.board.map((column) =>
      column.map((piece) => (piece ? { kind: piece.kind, color: piece.color } : null)),
    ),
    hands: {
      [Color.Black]: shogi.hands[Color.Black].map((piece) => piece.kind),
      [Color.White]: shogi.hands[Color.White].map((piece) => piece.kind),
    },
  };
}
