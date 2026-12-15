import { describe, expect, test } from "vitest";
import { ShogiBoard } from "@/shared/lib/shogi/board";

import { judgeGameOutcome } from "../gameOutcome";
import { getLegalMovesFrom, mustPromote } from "../moveValidation";
import { fromUsiMove } from "../usiMove";
import type { GameRules } from "../gameRules";

// TODO(#536): 判定が1つになるか、2つの答えが揃ったら、このファイルの期待値を揃った答えへ直す。

const NO_LIMIT: GameRules = { jishogiRule: "none", maxMoves: 0 };

const PAWN_ON_2B = "4k4/7P1/9/9/9/9/9/9/4K4 b - 1";
const PAWN_TO_2A = "2b2a";
const PAWN_TO_2A_PROMOTED = "2b2a+";

function positionOf(sfen: string): ShogiBoard {
  const shogi = ShogiBoard.fromSfen(sfen);
  return shogi;
}

describe("成らずで行き所の無い手で、盤の判定と裁定の判定が割れる（#536）", () => {
  test("盤の判定（`moveValidation.ts`）は、歩の2一への移動を成るかを問わず合法な行き先に含める", () => {
    const shogi = positionOf(PAWN_ON_2B);

    const destinations = getLegalMovesFrom(shogi, 2, 2).map((m) => m.to);

    expect(destinations).toEqual([{ x: 2, y: 1 }]);
  });

  test("人の手は盤が成りを強いるので、成らずのまま出ない", () => {
    const shogi = positionOf(PAWN_ON_2B);

    expect(mustPromote(shogi, { from: { x: 2, y: 2 }, to: { x: 2, y: 1 } })).toBe(true);
  });

  test("エンジンの成らずの手は、盤へ積む変換（`fromUsiMove`）を不成の手として通る", () => {
    const shogi = positionOf(PAWN_ON_2B);

    expect(fromUsiMove(PAWN_TO_2A, shogi, shogi.turn)).toMatchObject({
      from: { x: 2, y: 2 },
      to: { x: 2, y: 1 },
      promote: false,
    });
  });

  test("裁定の判定（oxshogi）は、同じ成らずの手を指せない手として断る", () => {
    const result = judgeGameOutcome({ startSfen: PAWN_ON_2B, usiMoves: [PAWN_TO_2A] }, NO_LIMIT);

    expect(result).toEqual({
      success: false,
      error: { code: "unplayable_move", usiMove: PAWN_TO_2A, ply: 1, sfen: PAWN_ON_2B },
    });
  });

  test("成る手なら、裁定の判定も通して対局を続ける", () => {
    const result = judgeGameOutcome(
      { startSfen: PAWN_ON_2B, usiMoves: [PAWN_TO_2A_PROMOTED] },
      NO_LIMIT,
    );

    expect(result).toEqual({ success: true, data: null });
  });
});
