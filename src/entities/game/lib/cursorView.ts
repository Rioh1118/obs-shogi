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

type CursorView = Omit<
  GameView,
  "legalMoves" | "hasKifu" | "kifu" | "currentTesuu" | "canGoForward" | "canGoBackward" | "trial"
> & {
  player: KifuPlayer | null;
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
 * 分岐の計画に従って開始局面から進んだ、手順の最後の手数を返す。棋譜がない場合と、最後まで進む間に
 * 再生できない指し手がある場合は `null` を返す。
 *
 * カーソルを引数にしない。`te <= tesuu` の範囲で計画とカーソルの選択は一致するので、開始局面から
 * 進んでも同じ手順の末尾に到達する。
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
 * 棋譜とカーソルから、棋譜盤の表示の値を作成する。局面を作成できない場合は、例外を発生させないで、
 * `player` と `pieces` が `null` の値を返す。
 *
 * `leafTesuu` は {@link leafTesuuOfPlan} の戻り値である。`null` の場合の `totalMoves` は、
 * 現在たどっている手順の最後の手数である。
 *
 * 局面を作成できても、SFEN に変換できない駒がある場合は、`currentSfen` だけが `null` になる。
 * `currentSfen` の手数は1以上である。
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

    const comments = player.currentStream.length > 0 ? player.getComments() : [];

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
