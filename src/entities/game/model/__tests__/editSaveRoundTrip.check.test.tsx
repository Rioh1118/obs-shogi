// @vitest-environment happy-dom
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, describe, expect, test } from "vitest";
import { act, cleanup, render } from "@testing-library/react";

import { GameProvider } from "@/entities/game/model/provider";
import { useGame } from "@/entities/game/model/useGame";
import type { GameContextType } from "@/entities/game/model/types";
import { branchIndexFromForkIndex, MAIN_LINE } from "@/entities/kifu/model/branch";
import type { JKFData } from "@/entities/kifu/model/jkf";
import { Ok } from "@/shared/lib/result";

const FIXTURE = resolve(
  __dirname,
  "../../../../../src-tauri/tests/fixtures/kifu_save_round_trip.json",
);

const { opened, edits } = JSON.parse(readFileSync(FIXTURE, "utf8")) as {
  opened: { kif: { jkf: JKFData } };
  edits: Record<string, { jkf: JKFData }>;
};

type Step = (game: GameContextType) => unknown;

const at =
  (tesuu: number): Step =>
  (game) =>
    game.applyCursor({ tesuu, forkPointers: [] });

const SECOND_MOVE = { te: 2, forkPointers: [] };

const STEPS: Record<string, Step[]> = {
  本譜の最後に指す: [at(4), (game) => game.selectSquare(2, 6), (game) => game.selectSquare(2, 5)],
  新しい変化を指す: [at(1), (game) => game.selectSquare(4, 3), (game) => game.selectSquare(4, 4)],
  分岐を入れ替える: [
    (game) => game.swapBranches({ ...SECOND_MOVE, a: MAIN_LINE, b: branchIndexFromForkIndex(0) }),
  ],
  分岐を消す: [
    (game) => game.deleteBranch({ ...SECOND_MOVE, target: branchIndexFromForkIndex(0) }),
  ],
  コメントを書く: [
    (game) => game.setCommentsByCursor({ tesuu: 3, forkPointers: [] }, ["本線の3手目", "2行目"]),
  ],
  ヘッダを書き換える: [(game) => game.rewriteHeader({ place: "東京" })],
};

const RECORD_EDITS = ["対局の記録に1手足す"];

async function savedAfter(steps: Step[]): Promise<JKFData[]> {
  const saved: JKFData[] = [];
  const seen: { current: GameContextType | null } = { current: null };

  function Probe() {
    seen.current = useGame();
    return null;
  }

  render(
    <GameProvider
      persistence={{
        absPath: "/w/a.kif",
        save: async (jkf) => {
          saved.push(jkf);
          return Ok(undefined);
        },
      }}
    >
      <Probe />
    </GameProvider>,
  );

  await act(async () => {
    expect((await seen.current!.loadGame(opened.kif.jkf, "/w/a.kif")).success).toBe(true);
  });
  for (const step of steps) {
    await act(async () => {
      await step(seen.current!);
    });
  }
  return saved;
}

afterEach(cleanup);

describe.each(Object.entries(STEPS))("%s", (name, steps) => {
  test("保存へ渡す棋譜が fixture と同じ", async () => {
    const saved = await savedAfter(steps);

    expect(saved).toHaveLength(1);
    expect(saved[0]).toEqual(edits[name].jkf);
  });
});

test("fixture の編集を全部、どこかのテストが通している", () => {
  expect(Object.keys(edits).sort()).toEqual([...Object.keys(STEPS), ...RECORD_EDITS].sort());
});
