// @vitest-environment happy-dom
import { describe, expect, test } from "vitest";
import { act, render } from "@testing-library/react";
import { useEffect } from "react";

import { GameProvider } from "@/entities/game/model/provider";
import { useGame } from "@/entities/game/model/useGame";
import type { GameContextType } from "@/entities/game/model/types";
import type { JKFData } from "@/entities/kifu/model/jkf";

function mountGame() {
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
    <GameProvider>
      <Probe />
    </GameProvider>,
  );

  return seen;
}

describe("loadGame", () => {
  test("読み込めた棋譜は state に入り、カーソルは開始局面", async () => {
    const game = mountGame();
    const jkf: JKFData = { header: {}, moves: [{}, { comments: ["t1"] }] };

    await act(async () => {
      expect((await game.current!.loadGame(jkf, "/ok.kif")).success).toBe(true);
    });

    expect(game.current!.state.jkf).not.toBeNull();
    expect(game.current!.state.cursor?.tesuu).toBe(0);
    expect(game.current!.state.loadedAbsPath).toBe("/ok.kif");
    expect(game.current!.state.error).toBeNull();
  });

  test("盤に載せられない棋譜は state に入れず、理由を error に残す", async () => {
    const game = mountGame();
    const broken = { header: {}, initial: { preset: "OTHER" }, moves: [{}] } as unknown as JKFData;

    await act(async () => {
      const res = await game.current!.loadGame(broken, "/broken.kif");
      expect(res.success).toBe(false);
    });

    expect(game.current!.state.jkf).toBeNull();
    expect(game.current!.state.error).not.toBeNull();
  });

  test("載せられなかった宛先と、その回数を残す", async () => {
    const game = mountGame();
    const broken = { header: {}, initial: { preset: "OTHER" }, moves: [{}] } as unknown as JKFData;

    await act(async () => {
      await game.current!.loadGame(broken, "/broken.kif");
    });

    expect(game.current!.state.loadFailedAbsPath).toBe("/broken.kif");
    expect(game.current!.state.loadFailedSeq).toBe(1);

    await act(async () => {
      await game.current!.loadGame(broken, "/broken.kif");
    });

    expect(game.current!.state.loadFailedSeq).toBe(2);
  });

  test("次に載せられたら宛先は消え、回数は戻らない", async () => {
    const game = mountGame();
    const broken = { header: {}, initial: { preset: "OTHER" }, moves: [{}] } as unknown as JKFData;
    const ok: JKFData = { header: {}, moves: [{}] };

    await act(async () => {
      await game.current!.loadGame(broken, "/broken.kif");
    });
    await act(async () => {
      await game.current!.loadGame(ok, "/ok.kif");
    });

    expect(game.current!.state.loadFailedAbsPath).toBeNull();
    expect(game.current!.state.loadFailedSeq).toBe(1);
  });

  test("棋譜を閉じたら宛先は消えるが、回数は戻らない", async () => {
    const game = mountGame();
    const broken = { header: {}, initial: { preset: "OTHER" }, moves: [{}] } as unknown as JKFData;

    await act(async () => {
      await game.current!.loadGame(broken, "/broken.kif");
    });
    await act(async () => {
      game.current!.resetGame();
    });

    expect(game.current!.state.loadFailedAbsPath).toBeNull();
    expect(game.current!.state.loadFailedSeq).toBe(1);
  });
});

describe("hasKifu", () => {
  test("何も読み込んでいなければ偽", () => {
    const game = mountGame();

    expect(game.current!.view.hasKifu).toBe(false);
  });

  test("読み込めた棋譜があれば真", async () => {
    const game = mountGame();
    const jkf: JKFData = { header: {}, moves: [{}, { comments: ["t1"] }] };

    await act(async () => {
      await game.current!.loadGame(jkf, "/ok.kif");
    });

    expect(game.current!.view.hasKifu).toBe(true);
  });

  test("読み込みに失敗したら偽のまま", async () => {
    const game = mountGame();
    const broken = { header: {}, initial: { preset: "OTHER" }, moves: [{}] } as unknown as JKFData;

    await act(async () => {
      await game.current!.loadGame(broken, "/broken.kif");
    });

    expect(game.current!.view.hasKifu).toBe(false);
  });

  test("閉じたら偽に戻る", async () => {
    const game = mountGame();
    const jkf: JKFData = { header: {}, moves: [{}] };

    await act(async () => {
      await game.current!.loadGame(jkf, "/ok.kif");
    });
    await act(async () => {
      game.current!.resetGame();
    });

    expect(game.current!.view.hasKifu).toBe(false);
  });
});

describe("view.kifu", () => {
  const jkf = (): JKFData => ({
    header: {},
    moves: [
      {},
      { move: { color: 0, piece: "FU", from: { x: 7, y: 7 }, to: { x: 7, y: 6 } } },
      { move: { color: 1, piece: "FU", from: { x: 3, y: 3 }, to: { x: 3, y: 4 } } },
    ],
  });

  test("局面を動かしても同じ値のまま", async () => {
    const game = mountGame();
    await act(async () => {
      await game.current!.loadGame(jkf(), "/ok.kif");
    });
    const before = game.current!.view.kifu;

    await act(async () => {
      game.current!.goToIndex(2);
    });

    expect(game.current!.state.cursor?.tesuu).toBe(2);
    expect(game.current!.view.kifu).toBe(before);
  });

  test("別の棋譜を載せたら別の値になる", async () => {
    const game = mountGame();
    await act(async () => {
      await game.current!.loadGame(jkf(), "/a.kif");
    });
    const before = game.current!.view.kifu;

    await act(async () => {
      await game.current!.loadGame(jkf(), "/b.kif");
    });

    expect(game.current!.view.kifu).not.toBe(before);
    expect(game.current!.view.kifu?.mainLine()).toHaveLength(3);
  });
});
