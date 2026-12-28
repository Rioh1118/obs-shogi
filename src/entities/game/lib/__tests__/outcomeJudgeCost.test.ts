import { describe, expect, test, vi } from "vitest";
import { Record as ShogiRecord } from "oxshogi";

import { createOutcomeJudge, judgeGameOutcome } from "@/entities/game/lib/gameOutcome";
import type { GameRules } from "@/entities/game/lib/gameRules";

const NO_LIMIT: GameRules = { jishogiRule: "none", maxMoves: 0 };

const KING_SHUFFLE = "4k4/9/9/9/9/9/9/9/4K4 b - 1";
const CYCLE = ["5i4i", "5a4a", "4i5i", "4a5a"];

const PLIES = 60;

function appendsDuring(run: () => void): number {
  let appends = 0;
  const original = ShogiRecord.prototype.append;

  const spy = vi.spyOn(ShogiRecord.prototype, "append").mockImplementation(function (
    this: ShogiRecord,
    ...args: Parameters<typeof original>
  ) {
    appends++;
    return original.apply(this, args);
  });

  try {
    run();
  } finally {
    spy.mockRestore();
  }
  return appends;
}

function judgeEachPly(judge: (usiMoves: string[]) => void): void {
  const usiMoves: string[] = [];
  for (let ply = 0; ply < PLIES; ply++) {
    usiMoves.push(CYCLE[ply % CYCLE.length]);
    judge([...usiMoves]);
  }
}

describe("毎手の裁定の値段", () => {
  test("持ち回る判定器は、進んだぶんしか積まない", () => {
    const judge = createOutcomeJudge();

    const appends = appendsDuring(() => {
      judgeEachPly((usiMoves) => {
        judge.judge({ startSfen: KING_SHUFFLE, usiMoves }, NO_LIMIT);
      });
    });

    expect(appends).toBeLessThanOrEqual(PLIES * 2);
    expect(appends).toBeGreaterThanOrEqual(PLIES);
  });

  test("棋譜の開始局面から組み直す形は、手数の2乗で積む", () => {
    const appends = appendsDuring(() => {
      judgeEachPly((usiMoves) => {
        judgeGameOutcome({ startSfen: KING_SHUFFLE, usiMoves }, NO_LIMIT);
      });
    });

    expect(appends).toBe((PLIES * (PLIES + 1)) / 2);
  });
});
