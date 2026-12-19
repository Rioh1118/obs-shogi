import { describe, expect, test } from "vitest";
import { ShogiBoard } from "@/shared/lib/shogi/board";
import { legalMovesFrom } from "@/shared/lib/shogi/legalMoves";

import { judgeGameOutcome } from "@/entities/game/lib/gameOutcome";
import { fromUsiMove } from "@/entities/game/lib/usiMove";
import type { GameRules } from "@/entities/game/lib/gameRules";

const NO_LIMIT: GameRules = { jishogiRule: "none", maxMoves: 0 };

const PAWN_ON_2B = "4k4/7P1/9/9/9/9/9/9/4K4 b - 1";
const PAWN_TO_2A = "2b2a";
const PAWN_TO_2A_PROMOTED = "2b2a+";

/**
 * 盤の表示、記録に積む手、裁定の3つが、同じ手を同じに断る。割れると、盤で選べた手や記録に積んだ手が
 * 裁定で `unplayable_move` になり、合法なはずの手で対局が終わる。
 */
describe("成らずで行き所の無い手を、盤・記録・裁定が揃って断る（#536）", () => {
  test("盤は、歩の2一への移動を成るしかない手として出す", () => {
    expect(legalMovesFrom(PAWN_ON_2B, { x: 2, y: 2 })).toEqual([
      { from: { x: 2, y: 2 }, to: { x: 2, y: 1 }, promotion: "forced" },
    ]);
  });

  test("エンジンの成らずの手は、記録へ積む変換（`fromUsiMove`）を通らない", () => {
    const shogi = ShogiBoard.fromSfen(PAWN_ON_2B);

    expect(fromUsiMove(PAWN_TO_2A, shogi, shogi.turn)).toBeNull();
  });

  test("裁定も、同じ成らずの手を指せない手として断る", () => {
    const result = judgeGameOutcome({ startSfen: PAWN_ON_2B, usiMoves: [PAWN_TO_2A] }, NO_LIMIT);

    expect(result).toEqual({
      success: false,
      error: { code: "unplayable_move", usiMove: PAWN_TO_2A, ply: 1, sfen: PAWN_ON_2B },
    });
  });

  test("成る手なら、記録へ積めて、裁定も対局を続ける", () => {
    const shogi = ShogiBoard.fromSfen(PAWN_ON_2B);

    expect(fromUsiMove(PAWN_TO_2A_PROMOTED, shogi, shogi.turn)).toMatchObject({
      from: { x: 2, y: 2 },
      to: { x: 2, y: 1 },
      promote: true,
    });
    expect(
      judgeGameOutcome({ startSfen: PAWN_ON_2B, usiMoves: [PAWN_TO_2A_PROMOTED] }, NO_LIMIT),
    ).toEqual({ success: true, data: null });
  });
});
