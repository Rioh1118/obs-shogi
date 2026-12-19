// @vitest-environment happy-dom
import { Color } from "@/shared/lib/shogi/values";
import { afterEach, expect, test } from "vitest";
import { act, cleanup, render } from "@testing-library/react";

import { GameProvider } from "@/entities/game/model/provider";
import { useGame } from "@/entities/game/model/useGame";
import type { GameContextType } from "@/entities/game/model/types";
import { buildPlayer } from "@/entities/kifu/lib/buildPlayer";
import { computeLeafTesuu } from "@/entities/kifu/lib/leafTesuu";
import { plannedCursorFrom, type CursorPath } from "@/entities/kifu/model/cursor";
import type { JKFData } from "@/entities/kifu/model/jkf";
import { Ok } from "@/shared/lib/result";

/**
 * 終端の手数（`view.totalMoves`）は、開始局面から分岐の計画どおりに降りて求める
 * （`leafTesuuOfPlan`）。カーソルから降りた値と同じになるのは、計画のうちカーソルより前の部分が
 * カーソルの線と一致するとき（`docs/state-transitions/game.md` の不変条件1）だけ。
 * 局面を動かす操作を無作為に並べ、毎回カーソルから降りた値と突き合わせる。
 */

const move = (from: [number, number], to: [number, number], color: Color) => ({
  move: { from: { x: from[0], y: from[1] }, to: { x: to[0], y: to[1] }, piece: "FU", color },
});

/** 2手目と4手目に変化があり、2手目の変化の中の4手目にも変化がある棋譜。終端は線ごとに違う */
const NESTED = {
  header: {},
  moves: [
    {},
    move([7, 7], [7, 6], Color.Black),
    {
      ...move([3, 3], [3, 4], Color.White),
      forks: [
        [
          move([8, 3], [8, 4], Color.White),
          move([2, 7], [2, 6], Color.Black),
          {
            ...move([8, 4], [8, 5], Color.White),
            forks: [
              [
                move([3, 3], [3, 4], Color.White),
                move([2, 6], [2, 5], Color.Black),
                move([4, 3], [4, 4], Color.White),
                move([2, 5], [2, 4], Color.Black),
              ],
            ],
          },
          move([2, 6], [2, 5], Color.Black),
        ],
      ],
    },
    move([2, 7], [2, 6], Color.Black),
    { ...move([8, 3], [8, 4], Color.White), forks: [[move([4, 3], [4, 4], Color.White)]] },
    move([2, 6], [2, 5], Color.Black),
    move([8, 4], [8, 5], Color.White),
  ],
} as JKFData;

const CURSORS: CursorPath[] = [
  { tesuu: 0, forkPointers: [] },
  { tesuu: 3, forkPointers: [] },
  { tesuu: 6, forkPointers: [] },
  { tesuu: 2, forkPointers: [{ te: 2, forkIndex: 0 }] },
  { tesuu: 4, forkPointers: [{ te: 2, forkIndex: 0 }] },
  {
    tesuu: 3,
    forkPointers: [
      { te: 2, forkIndex: 0 },
      { te: 4, forkIndex: 0 },
    ],
  },
  {
    tesuu: 5,
    forkPointers: [
      { te: 2, forkIndex: 0 },
      { te: 4, forkIndex: 0 },
    ],
  },
  { tesuu: 4, forkPointers: [{ te: 4, forkIndex: 0 }] },
  { tesuu: 5, forkPointers: [{ te: 4, forkIndex: 0 }] },
];

/** 種から決まる 0 以上 1 未満の数の列。落ちた並びを同じ種で再現できるようにする */
function numbersFrom(seed: number) {
  let s = seed;
  return () => {
    s = (s * 1103515245 + 12345) % 2147483648;
    return s / 2147483648;
  };
}

/** 変更前の求め方。いまのカーソルから計画どおりに降り、降りられなければいまの線の末尾 */
function leafFromCursor({ state }: GameContextType): number {
  try {
    return computeLeafTesuu(state.jkf!, plannedCursorFrom(state.cursor, state.branchPlan));
  } catch {
    return buildPlayer(state.jkf!, state.cursor).getMaxTesuu();
  }
}

afterEach(cleanup);

test("局面をどう動かしても、終端の手数はカーソルから降りた値と一致する", async () => {
  const seen: { current: GameContextType | null } = { current: null };
  function Probe() {
    seen.current = useGame();
    return null;
  }
  render(
    <GameProvider persistence={{ absPath: "/w/a.kif", save: async () => Ok(undefined) }}>
      <Probe />
    </GameProvider>,
  );
  await act(async () => {
    expect((await seen.current!.loadGame(NESTED, "/w/a.kif")).success).toBe(true);
  });

  const leaves = new Set<number>();
  for (let seed = 1; seed <= 40; seed++) {
    const next = numbersFrom(seed);
    for (let step = 0; step < 40; step++) {
      const game = seen.current!;
      const pick = Math.floor(next() * 6);
      act(() => {
        if (pick === 0) game.nextMove();
        else if (pick === 1) game.previousMove();
        else if (pick === 2) game.goToStart();
        else if (pick === 3) game.goToEnd();
        else if (pick === 4) game.goToIndex(Math.floor(next() * 7));
        else game.applyCursor(CURSORS[Math.floor(next() * CURSORS.length)]);
      });

      const now = seen.current!;
      expect({ seed, step, totalMoves: now.view.totalMoves }).toEqual({
        seed,
        step,
        totalMoves: leafFromCursor(now),
      });
      leaves.add(now.view.totalMoves);
    }
  }

  // 4手目の変化（4手）・2手目の変化（5手）・本線（6手）・2手目の変化の中の変化（7手）の
  // 終端に全部着いている。着いていない線があれば、その線の計画を見ない実装でも通る
  expect([...leaves].sort()).toEqual([4, 5, 6, 7]);
});
