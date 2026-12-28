import { describe, expect, test } from "vitest";

import { judgeGameOutcome } from "@/entities/game/lib/gameOutcome";
import type { GameRules } from "@/entities/game/lib/gameRules";

const NO_LIMIT: GameRules = { jishogiRule: "none", maxMoves: 0 };

const MATED_WITH_PAWNS = "4k4/4G4/4P4/9/9/9/9/9/4K4 w 2P2p 1";

function longGame(plies: number): string[] {
  const cycle = ["5i4i", "5a4a", "4i5i", "4a5a"];
  return Array.from({ length: plies }, (_, i) => cycle[i % cycle.length]);
}

describe("裁定の値段", () => {
  test("双方が歩を持つ詰み局面の裁定が 1 秒で返る", () => {
    const started = performance.now();
    const outcome = judgeGameOutcome({ startSfen: MATED_WITH_PAWNS, usiMoves: [] }, NO_LIMIT);

    expect(performance.now() - started).toBeLessThan(1_000);
    expect(outcome).toEqual({ success: true, data: { kind: "checkmate", winner: "black" } });
  });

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
