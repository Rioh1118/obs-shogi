/**
 * 裁定の値段の上限。正しさは見ていない（それは `gameOutcome.test.ts` の仕事）。
 *
 * 守るのは、裁定が Rust の `RULING_TIMEOUT`（30秒、`src-tauri/src/engine/game/session.rs`）を
 * 越えないこと。越えると `over { rulingTimeout, winner: null }` で終局して勝敗そのものが消える。
 *
 * 詰みと合法手は oxshogi が判定する。上限は機械の閾値で、実測より大きく取ってある
 * （実測は各テストのコメント）。
 */
import { describe, expect, test } from "vitest";

import { judgeGameOutcome } from "@/entities/game/lib/gameOutcome";
import type { GameRules } from "@/entities/game/lib/gameRules";

const NO_LIMIT: GameRules = { jishogiRule: "none", maxMoves: 0 };

/**
 * 頭金の詰み形に、双方の持ち歩を足したもの（後手番）。
 *
 * **合法手が1つも無い局面でだけ、駒打ちが最後まで数え上げられる。** 打ち歩詰めの検査が
 * 歩打ちごとに相手の応手を数え上げ、その中の歩打ちでまた同じ検査へ入る形だと、
 * 入れ子が掛け算になる
 */
const MATED_WITH_PAWNS = "4k4/4G4/4P4/9/9/9/9/9/4K4 w 2P2p 1";

/**
 * 玉2枚だけを往復させる。**4手で元の局面に戻るので千日手にも当たる**が、
 * ここが測るのは値段だけなので裁定の中身は問わない（むしろ `perpetualCheck` が
 * 毎回さかのぼる分、版を作り直す形の最悪値に近い）
 */
function longGame(plies: number): string[] {
  const cycle = ["5i4i", "5a4a", "4i5i", "4a5a"];
  return Array.from({ length: plies }, (_, i) => cycle[i % cycle.length]);
}

describe("裁定の値段", () => {
  // 実測 1ms 未満
  test("双方が歩を持つ詰み局面の裁定が 1 秒で返る", () => {
    const started = performance.now();
    const outcome = judgeGameOutcome({ startSfen: MATED_WITH_PAWNS, usiMoves: [] }, NO_LIMIT);

    expect(performance.now() - started).toBeLessThan(1_000);
    expect(outcome).toEqual({ success: true, data: { kind: "checkmate", winner: "black" } });
  });

  // 毎回版を棋譜の開始局面から組み直す分（手数の2乗）を見る。実測 約700ms
  test("400手を1手ずつ裁定しても合計 20 秒で返る", () => {
    const moves = longGame(400);
    const started = performance.now();
    for (let ply = 0; ply <= moves.length; ply++) {
      const result = judgeGameOutcome(
        { startSfen: "4k4/9/9/9/9/9/9/9/4K4 b - 1", usiMoves: moves.slice(0, ply) },
        NO_LIMIT,
      );
      expect(result.success).toBe(true);
    }
    expect(performance.now() - started).toBeLessThan(20_000);
  });
});
