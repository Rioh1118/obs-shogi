// @vitest-environment happy-dom
import { Color } from "@/shared/lib/shogi/values";
import { afterEach, describe, expect, test, vi } from "vitest";
import { act, cleanup, render } from "@testing-library/react";

import { GameProvider } from "@/entities/game/model/provider";
import { useGame } from "@/entities/game/model/useGame";
import type { GameContextType, GamePersistence } from "@/entities/game/model/types";
import type { JKFData } from "@/entities/kifu/model/jkf";
import { Ok } from "@/shared/lib/result";

/**
 * 対局の記録の中身を、保存せずに盤へ出す操作（`showRecordedJkf`）。
 *
 * 記録先のファイルを書くのは記録の書き手だけなので、盤は保存しない。
 * 盤は、利用者が遡って見ている間は留まり、最後の手に居れば新しい最後の手へ進む。
 */

const KIFU = "/w/game.kif";

const MOVES = [
  { from: { x: 7, y: 7 }, to: { x: 7, y: 6 }, piece: "FU", color: Color.Black },
  { from: { x: 3, y: 3 }, to: { x: 3, y: 4 }, piece: "FU", color: Color.White },
  { from: { x: 2, y: 7 }, to: { x: 2, y: 6 }, piece: "FU", color: Color.Black },
  { from: { x: 8, y: 3 }, to: { x: 8, y: 4 }, piece: "FU", color: Color.White },
] as const;

/** 平手から本譜を `count` 手進めた棋譜 */
function mainLine(count: number): JKFData {
  return {
    header: {},
    moves: [{}, ...MOVES.slice(0, count).map((move) => ({ move: { ...move } }))],
  } as JKFData;
}

/** 本譜2手の2手目に、変化が1本ある棋譜 */
function forked(): JKFData {
  const jkf = mainLine(2);
  jkf.moves[2] = {
    ...jkf.moves[2],
    forks: [
      [{ move: { from: { x: 8, y: 3 }, to: { x: 8, y: 4 }, piece: "FU", color: Color.White } }],
    ],
  };
  return jkf;
}

async function mountLoaded(jkf: JKFData, save = vi.fn(async () => Ok(undefined))) {
  const persistence: GamePersistence = { absPath: KIFU, save };
  const seen: { current: GameContextType | null } = { current: null };

  function Probe() {
    seen.current = useGame();
    return null;
  }

  render(
    <GameProvider persistence={persistence}>
      <Probe />
    </GameProvider>,
  );
  await act(async () => {
    const loaded = await seen.current!.loadGame(jkf, KIFU);
    expect(loaded.success).toBe(true);
  });
  return { game: seen, save };
}

function game(seen: { current: GameContextType | null }): GameContextType {
  if (seen.current === null) throw new Error("Probe が描かれていない");
  return seen.current;
}

function show(seen: { current: GameContextType | null }, jkf: JKFData, followTip = false) {
  act(() => {
    game(seen).showRecordedJkf(jkf, KIFU, followTip);
  });
}

afterEach(cleanup);

describe("対局の記録を盤に出す", () => {
  test("保存しない", async () => {
    const { game: seen, save } = await mountLoaded(mainLine(1));

    show(seen, mainLine(2), true);

    expect(game(seen).view.totalMoves).toBe(2);
    expect(save).not.toHaveBeenCalled();
  });

  test("盤の中身の入れ替わりとして数えない", async () => {
    const { game: seen } = await mountLoaded(mainLine(1));
    const before = game(seen).state.boardSeq;

    show(seen, mainLine(2), true);

    expect(game(seen).state.boardSeq).toBe(before);
  });

  test("載せた直後に先端を追わせると、本譜の最後の手へ着く", async () => {
    const { game: seen } = await mountLoaded(mainLine(2));
    expect(game(seen).state.cursor?.tesuu).toBe(0);

    show(seen, mainLine(3), true);

    expect(game(seen).state.cursor?.tesuu).toBe(3);
  });

  test("本譜の最後の手に居れば、新しい最後の手へ進む", async () => {
    const { game: seen } = await mountLoaded(mainLine(1));
    show(seen, mainLine(2), true);

    show(seen, mainLine(3));

    expect(game(seen).state.cursor?.tesuu).toBe(3);
  });

  test("遡って見ている盤は、同じ位置に留まる", async () => {
    const { game: seen } = await mountLoaded(mainLine(2));
    show(seen, mainLine(2), true);
    act(() => {
      game(seen).goToIndex(1);
    });

    show(seen, mainLine(3));

    expect(game(seen).state.cursor?.tesuu).toBe(1);
    expect(game(seen).view.totalMoves).toBe(3);
  });

  test("変化を見ている盤は、本譜の手が増えても変化に留まる", async () => {
    const { game: seen } = await mountLoaded(forked());
    act(() => {
      game(seen).applyCursor({ tesuu: 2, forkPointers: [{ te: 2, forkIndex: 0 }] });
    });
    const onFork = game(seen).state.cursor;
    expect(onFork?.forkPointers).toEqual([{ te: 2, forkIndex: 0 }]);

    const next = forked();
    next.moves.push({ move: { ...MOVES[2] } });
    show(seen, next);

    expect(game(seen).state.cursor).toEqual(onFork);
  });

  test("盤が別の棋譜を開いていれば何もしない", async () => {
    const { game: seen } = await mountLoaded(mainLine(1));
    const before = game(seen).state;

    act(() => {
      game(seen).showRecordedJkf(mainLine(2), "/w/other.kif", true);
    });

    expect(game(seen).state).toBe(before);
  });

  test("組めない棋譜は出さない", async () => {
    const { game: seen } = await mountLoaded(mainLine(1));
    const before = game(seen).state;
    const broken = mainLine(1);
    // 7七に駒が無い局面から7七の歩を動かす
    broken.moves.push({ move: { ...MOVES[0] } });

    show(seen, broken, true);

    expect(game(seen).state).toBe(before);
  });
});
