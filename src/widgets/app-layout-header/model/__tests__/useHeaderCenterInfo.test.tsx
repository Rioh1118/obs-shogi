// @vitest-environment happy-dom
import { describe, expect, test } from "vitest";
import { act, render } from "@testing-library/react";
import { useEffect } from "react";

import {
  useHeaderCenterInfo,
  type HeaderCenterInfo,
} from "@/widgets/app-layout-header/model/useHeaderCenterInfo";
import { GameProvider, useGame } from "@/entities/game";
import type { GameContextType } from "@/entities/game";
import type { JKFData } from "@/entities/kifu/model/jkf";

function mount() {
  const seen: { info: HeaderCenterInfo | null; game: GameContextType | null } = {
    info: null,
    game: null,
  };

  function Probe() {
    const game = useGame();
    const info = useHeaderCenterInfo();
    useEffect(() => {
      seen.game = game;
      seen.info = info;
    });
    seen.game = game;
    seen.info = info;
    return null;
  }

  render(
    <GameProvider>
      <Probe />
    </GameProvider>,
  );

  return seen;
}

const OK: JKFData = { header: { 先手: "先手A", 後手: "後手A" }, moves: [{}] };

const UNLOADABLE = {
  header: { 先手: "先手B", 後手: "後手B" },
  initial: { preset: "OTHER" },
  moves: [{}],
} as unknown as JKFData;

describe("ヘッダ中央の出どころ", () => {
  test("載っている棋譜のパスと対局者名を出す", async () => {
    const seen = mount();

    await act(async () => {
      expect((await seen.game!.loadGame(OK, "/ws/a.kif")).success).toBe(true);
    });

    expect(seen.info!.fileLabel).toBe("a");
    expect(seen.info!.fileTitle).toBe("/ws/a.kif");
    expect(seen.info!.tooltip).toContain("先手 先手A / 後手 後手A");
  });

  test("盤に載せられない棋譜を開いても、見出しは前の棋譜のまま", async () => {
    const seen = mount();

    await act(async () => {
      expect((await seen.game!.loadGame(OK, "/ws/a.kif")).success).toBe(true);
    });
    await act(async () => {
      expect((await seen.game!.loadGame(UNLOADABLE, "/ws/b.kif")).success).toBe(false);
    });

    expect(seen.info!.fileLabel).toBe("a");
    expect(seen.info!.fileTitle).toBe("/ws/a.kif");
    expect(seen.info!.tooltip).toContain("先手 先手A / 後手 後手A");
  });

  test("何も載っていなければ「棋譜を選択していません」", () => {
    const seen = mount();

    expect(seen.info!.hasKifu).toBe(false);
    expect(seen.info!.fileLabel).toBe("棋譜を選択していません");
    expect(seen.info!.fileTitle).toBe("棋譜を選択していません");
  });
});
