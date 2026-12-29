// @vitest-environment happy-dom
import { afterEach, describe, expect, test, vi } from "vitest";
import { act, cleanup, render } from "@testing-library/react";
import { useEffect } from "react";

import { GameProvider } from "@/entities/game/model/provider";
import { useGame } from "@/entities/game/model/useGame";
import type { GameContextType, GamePersistence, MoveGate } from "@/entities/game/model/types";
import type { JKFData } from "@/entities/kifu/model/jkf";
import { Ok } from "@/shared/lib/result";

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

const EMPTY: JKFData = { header: {}, moves: [{}] };

afterEach(() => {
  cleanup();
});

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

  test("別の棋譜を読み込んでから描画するまでの間に `moveGate` が通しても、積まない", async () => {
    let pass = (_accepted: boolean) => {};
    const accept = () =>
      new Promise<boolean>((resolve) => {
        pass = resolve;
      });
    const game = mountGame({ accept });
    await act(async () => {
      await game.current!.loadGame(EMPTY, "/w/a.kif");
    });
    await act(async () => {
      await game.current!.selectSquare(7, 7);
    });

    await act(async () => {
      const playing = game.current!.selectSquare(7, 6);
      const loading = game.current!.loadGame({ ...EMPTY, moves: [{}] }, "/w/a.kif");
      pass(true);
      await Promise.all([playing, loading]);
    });

    expect(game.current!.state.jkf!.moves).toHaveLength(1);
  });

  test("`moveGate` が断れば、棋譜は動かない", async () => {
    const accept = vi.fn(async () => false);
    const game = mountGame({ accept });

    await act(async () => {
      await game.current!.loadGame(EMPTY, "/w/a.kif");
    });
    await playPawn(game);

    expect(accept).toHaveBeenCalledTimes(1);
    expect(game.current!.state.cursor?.tesuu).toBe(0);
    expect(game.current!.state.selectedPosition).toBeNull();
  });

  test("`moveGate` に、いま盤が辿っている線を渡す", async () => {
    const accept = vi.fn(async () => true);
    const game = mountGame({ accept });

    await act(async () => {
      await game.current!.loadGame(EMPTY, "/w/a.kif");
    });
    await playPawn(game);

    expect(accept).toHaveBeenCalledWith(expect.objectContaining({ to: { x: 7, y: 6 } }), {
      kifuPath: "/w/a.kif",
      usiMoves: [],
    });
  });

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

    await act(async () => {
      await game.current!.selectSquare(7, 7);
    });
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

    expect(game.current!.state.cursor?.tesuu).toBe(0);
    expect(game.current!.state.loadedAbsPath).toBe("/w/b.kif");
  });

  test("`moveGate` が無ければ、そのまま積む", async () => {
    const game = mountGame();

    await act(async () => {
      await game.current!.loadGame(EMPTY, "/w/a.kif");
    });
    await playPawn(game);

    expect(game.current!.state.cursor?.tesuu).toBe(1);
  });
});
