// @vitest-environment happy-dom
import { afterEach, describe, expect, test, vi } from "vitest";
import { act, cleanup, render } from "@testing-library/react";
import { useEffect } from "react";

import { GameProvider } from "@/entities/game/model/provider";
import { useGame } from "@/entities/game/model/useGame";
import type { GameContextType, GamePersistence, MoveGate } from "@/entities/game/model/types";
import type { JKFData } from "@/entities/kifu/model/jkf";
import { Ok } from "@/shared/lib/result";

/**
 * 盤の着手が、積む前に `moveGate` を通ること。
 *
 * `moveGate` の中身はここで見ない（それは `features/game-move` の仕事）。
 * ここが守るのは「盤が `moveGate` を通る」の1点で、これが外れると対局中でも
 * 相手の手番で積めてしまい、Rust の写しと食い違った指し手列で裁定を返すことになる。
 */

/** 盤は保存先が無いと指せない。このテストの主題ではないので、書けたことにする */
const PERSISTENCE: GamePersistence = {
  absPath: "/w/a.kif",
  save: async () => Ok(undefined),
};

function mountGame(moveGate?: MoveGate) {
  const seen: { current: GameContextType | null } = { current: null };

  function Probe() {
    const game = useGame();
    useEffect(() => {
      seen.current = game;
    });
    seen.current = game;
    return null;
  }

  render(
    <GameProvider persistence={PERSISTENCE} moveGate={moveGate}>
      <Probe />
    </GameProvider>,
  );

  return seen;
}

/** 平手の空の棋譜 */
const EMPTY: JKFData = { header: {}, moves: [{}] };

afterEach(() => {
  cleanup();
});

/** 7七の歩を選んで7六へ動かす */
async function playPawn(game: { current: GameContextType | null }) {
  await act(async () => {
    await game.current!.selectSquare(7, 7);
  });
  await act(async () => {
    await game.current!.selectSquare(7, 6);
  });
}

describe("盤の着手と `moveGate`", () => {
  test("`moveGate` が通せば、いつもどおり積む", async () => {
    const accept = vi.fn(async () => true);
    const game = mountGame({ accept });

    await act(async () => {
      await game.current!.loadGame(EMPTY, "/w/a.kif");
    });
    await playPawn(game);

    expect(accept).toHaveBeenCalledTimes(1);
    expect(game.current!.state.cursor?.tesuu).toBe(1);
  });

  /** 積まないことが `moveGate` の仕事。通してしまうと対局が壊れる */
  test("`moveGate` が断れば、棋譜は動かない", async () => {
    const accept = vi.fn(async () => false);
    const game = mountGame({ accept });

    await act(async () => {
      await game.current!.loadGame(EMPTY, "/w/a.kif");
    });
    await playPawn(game);

    expect(accept).toHaveBeenCalledTimes(1);
    expect(game.current!.state.cursor?.tesuu).toBe(0);
    // 選択も解いておく（残すと、押せない升が選ばれたままになる）
    expect(game.current!.state.selectedPosition).toBeNull();
  });

  test("`moveGate` に、いま盤が辿っている線を渡す", async () => {
    const accept = vi.fn(async () => true);
    const game = mountGame({ accept });

    await act(async () => {
      await game.current!.loadGame(EMPTY, "/w/a.kif");
    });
    await playPawn(game);

    // 手数ではなく綴りの列を渡すこと。手数では同じ深さの別の線と
    // 見分けが付かず、`moveGate` が「対局の次の1手」と「分岐で指した手」を取り違える
    expect(accept).toHaveBeenCalledWith(expect.objectContaining({ to: { x: 7, y: 6 } }), {
      kifuPath: "/w/a.kif",
      usiMoves: [],
    });
  });

  /**
   * `moveGate` は毎描画で新しくなる（対局の状態が動くたび）。ref の写しが止まると、
   * 最初の描画の `moveGate` を永久に呼ぶ —— そのときの対局は `idle` なので常に素通しになり、
   * `moveGate` が存在する理由そのものが黙って無効になる。
   */
  test("`moveGate` が差し替わったら、新しいほうを呼ぶ", async () => {
    const first = vi.fn(async () => true);
    const second = vi.fn(async () => false);

    const seen: { current: GameContextType | null } = { current: null };
    function Probe() {
      const game = useGame();
      seen.current = game;
      return null;
    }
    const { rerender } = render(
      <GameProvider persistence={PERSISTENCE} moveGate={{ accept: first }}>
        <Probe />
      </GameProvider>,
    );

    await act(async () => {
      await seen.current!.loadGame(EMPTY, "/w/a.kif");
    });

    rerender(
      <GameProvider persistence={PERSISTENCE} moveGate={{ accept: second }}>
        <Probe />
      </GameProvider>,
    );
    await playPawn(seen);

    expect(first).not.toHaveBeenCalled();
    expect(second).toHaveBeenCalledTimes(1);
    expect(seen.current!.state.cursor?.tesuu).toBe(0);
  });

  /**
   * `moveGate` を待っている間に別の棋譜が載ることがある。
   * 気づかずに進むと、`selectSquare` が握っている1つ前の棋譜の中身を、
   * 新しく載った棋譜の宛先へ保存することになる。
   */
  test("待っている間に別の棋譜が載ったら、積まない", async () => {
    let release: (() => void) | null = null;
    const accept = vi.fn(
      () =>
        new Promise<boolean>((resolve) => {
          release = () => resolve(true);
        }),
    );
    const game = mountGame({ accept });

    await act(async () => {
      await game.current!.loadGame(EMPTY, "/w/a.kif");
    });

    // `moveGate` を待たせたまま、別の棋譜を載せる
    await act(async () => {
      await game.current!.selectSquare(7, 7);
    });
    // `act` を入れ子にしない。握ったままの呼び出しを中で待つと
    // 2つの範囲が混ざり、以後の描画が壊れる
    let pending: Promise<void> | undefined;
    await act(async () => {
      pending = game.current!.selectSquare(7, 6);
    });
    await act(async () => {
      await game.current!.loadGame({ header: { 棋戦: "B" }, moves: [{}] }, "/w/b.kif");
    });
    await act(async () => {
      release?.();
      await pending;
    });

    // 新しく載った棋譜に、前の棋譜で選んだ手が積まれていない
    expect(game.current!.state.cursor?.tesuu).toBe(0);
    expect(game.current!.state.loadedAbsPath).toBe("/w/b.kif");
  });

  /** `moveGate` を渡さない呼び出し側は素通し。盤だけを立てる場所に対局を持ち込まない */
  test("`moveGate` が無ければ、そのまま積む", async () => {
    const game = mountGame();

    await act(async () => {
      await game.current!.loadGame(EMPTY, "/w/a.kif");
    });
    await playPawn(game);

    expect(game.current!.state.cursor?.tesuu).toBe(1);
  });
});
