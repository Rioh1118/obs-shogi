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

/**
 * 盤の編集の種類ごとに、保存へ渡す棋譜を固定する。
 *
 * どの編集も KIF の棋譜（fixture の `opened.kif.jkf`）を盤に載せた所から始め、1回だけ保存する。
 * 渡した `jkf` から KIF の本文（`saved`）を書くことは、Rust の `saved_files_match_the_shared_round_trip` が見る。
 * 2つが揃うと、編集してから保存したファイルの本文が決まる。棋譜の持ち方を替えても、同じ本文になるかで比べられる。
 */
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

/** 2手目の変化（本譜の `３四歩` と変化の `８四歩`） */
const SECOND_MOVE = { te: 2, forkPointers: [] };

/** 名前は fixture の `edits` の鍵 */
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

/** 記録の書き手の編集。`recordSaveRoundTrip.check.test.ts` が見る */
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
  // 1手ずつ描き直してから次を撃つ。選んだ升は描いた後の `useGame()` にしか映らない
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
