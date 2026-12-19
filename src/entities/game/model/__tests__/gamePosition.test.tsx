// @vitest-environment happy-dom
import { afterEach, expect, test } from "vitest";
import { act, cleanup, render } from "@testing-library/react";

import { GameProvider } from "@/entities/game/model/provider";
import { useGame, useGamePosition } from "@/entities/game/model/useGame";
import type { GameContextType, GamePosition } from "@/entities/game/model/types";
import type { JKFData } from "@/entities/kifu/model/jkf";
import { Ok } from "@/shared/lib/result";

/**
 * 局面だけを読む部品（定跡・詰み探索・検討へ局面を渡す gate、検討の欄、作業画面のルート）は、
 * 局面が変わったときだけ描き直される。駒を選ぶ・書き込みが始まる、では描き直されない。
 */

const HIRATE: JKFData = { header: {}, moves: [{}] };

function mount() {
  const game: { current: GameContextType | null } = { current: null };
  const positions: GamePosition[] = [];

  function GameProbe() {
    game.current = useGame();
    return null;
  }
  function PositionProbe() {
    positions.push(useGamePosition());
    return null;
  }

  render(
    <GameProvider persistence={{ absPath: "/w/a.kif", save: async () => Ok(undefined) }}>
      <GameProbe />
      <PositionProbe />
    </GameProvider>,
  );
  return { game, positions };
}

afterEach(cleanup);

test("駒を選んでも外しても、局面の値は変わらない", async () => {
  const { game, positions } = mount();
  await act(async () => {
    await game.current!.loadGame(HIRATE, "/w/a.kif");
  });
  const loaded = positions[positions.length - 1]!;
  expect(loaded.hasKifu).toBe(true);

  await act(() => game.current!.selectSquare(7, 7));
  expect(game.current!.state.selectedPosition).not.toBeNull();
  act(() => game.current!.clearSelection());

  expect(positions[positions.length - 1], "駒の選択で局面の値が作り直されている").toBe(loaded);
});

test("指せば、局面の値が変わる", async () => {
  const { game, positions } = mount();
  await act(async () => {
    await game.current!.loadGame(HIRATE, "/w/a.kif");
  });
  const before = positions[positions.length - 1]!;

  await act(() => game.current!.selectSquare(7, 7));
  await act(() => game.current!.selectSquare(7, 6));

  const after = positions[positions.length - 1]!;
  expect(after).not.toBe(before);
  expect(after.currentSfen).not.toBe(before.currentSfen);
});
