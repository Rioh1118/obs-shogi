// @vitest-environment happy-dom
import { act, cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { GameProvider } from "@/entities/game/model/provider";
import { useGame } from "@/entities/game/model/useGame";
import type { GamePersistence } from "@/entities/game/model/types";
import type { JKFData } from "@/entities/kifu/model/jkf";
import { Err, Ok, type AsyncResult } from "@/shared/lib/result";
import { branchIndexFromForkIndex } from "@/entities/kifu/model/branch";

async function loadOrFail(game: ReturnType<typeof useGame>, jkf: JKFData, path: string) {
  const res = await game.loadGame(jkf, path);
  expect(res.success, `前提の読み込みが失敗した: ${path}`).toBe(true);
}

function makePersistence(
  absPath: string,
  written: { path: string; jkf: JKFData }[],
  result: Awaited<AsyncResult<void, string>> = Ok(undefined),
): GamePersistence {
  return {
    absPath,
    save: (jkf) => {
      written.push({ path: absPath, jkf });
      return Promise.resolve(result);
    },
  };
}

function CaptureGame({ onReady }: { onReady: (game: ReturnType<typeof useGame>) => void }) {
  const game = useGame();
  onReady(game);
  return null;
}

const JKF_A: JKFData = { header: { WHO: "A" }, moves: [{}] };

const JKF_FORKED: JKFData = {
  header: {},
  moves: [
    { comments: ["root"] },
    { comments: ["t1"] },
    { comments: ["main2"], forks: [[{ comments: ["f0"] }], [{ comments: ["f1"] }]] },
  ],
};

afterEach(cleanup);

describe("保存先の検査", () => {
  it("宛先と読み込んでいる棋譜が同じなら書く", async () => {
    const written: { path: string; jkf: JKFData }[] = [];
    let game!: ReturnType<typeof useGame>;
    render(
      <GameProvider persistence={makePersistence("/ws/a.kif", written)}>
        <CaptureGame onReady={(g) => (game = g)} />
      </GameProvider>,
    );

    await act(async () => {
      await loadOrFail(game, JKF_A, "/ws/a.kif");
    });
    await act(async () => {
      await game.setCommentsByCursor(game.state.cursor!, ["メモ"]); // async-result-ignored: 保存したかどうかだけを検査する
    });

    expect(written.map((w) => w.path)).toEqual(["/ws/a.kif"]);
  });

  it("宛先が別のファイルを指している間は書かない", async () => {
    const written: { path: string; jkf: JKFData }[] = [];
    let game!: ReturnType<typeof useGame>;
    const view = render(
      <GameProvider persistence={makePersistence("/ws/a.kif", written)}>
        <CaptureGame onReady={(g) => (game = g)} />
      </GameProvider>,
    );

    await act(async () => {
      await loadOrFail(game, JKF_A, "/ws/a.kif");
    });

    await act(async () => {
      view.rerender(
        <GameProvider persistence={makePersistence("/ws/b.kif", written)}>
          <CaptureGame onReady={(g) => (game = g)} />
        </GameProvider>,
      );
    });

    let res: Awaited<AsyncResult<void, string>> = Err("未実行");
    await act(async () => {
      res = await game.setCommentsByCursor(game.state.cursor!, ["メモ"]);
    });

    expect(written).toEqual([]);
    expect(res).toMatchObject({ success: false });
  });

  it("前の棋譜のときに掴んだ関数でも、次の棋譜の中身を前の棋譜のファイルへ書かない", async () => {
    const written: { path: string; jkf: JKFData }[] = [];
    let game!: ReturnType<typeof useGame>;
    const view = render(
      <GameProvider persistence={makePersistence("/ws/a.kif", written)}>
        <CaptureGame onReady={(g) => (game = g)} />
      </GameProvider>,
    );
    await act(async () => {
      await loadOrFail(game, JKF_A, "/ws/a.kif");
    });
    const heldOnA = game.setCommentsByCursor;

    const JKF_B: JKFData = { header: { WHO: "B" }, moves: [{}] };
    await act(async () => {
      view.rerender(
        <GameProvider persistence={makePersistence("/ws/b.kif", written)}>
          <CaptureGame onReady={(g) => (game = g)} />
        </GameProvider>,
      );
    });
    await act(async () => {
      await loadOrFail(game, JKF_B, "/ws/b.kif");
    });

    await act(async () => {
      await heldOnA(game.state.cursor!, ["メモ"]); // async-result-ignored: 保存先と保存した内容だけを検査する
    });

    expect(written.map((w) => [w.path, w.jkf.header.WHO])).not.toContainEqual(["/ws/a.kif", "B"]);
  });

  it("書き込みに失敗したら、置き換える前の棋譜へ戻す", async () => {
    const written: { path: string; jkf: JKFData }[] = [];
    let game!: ReturnType<typeof useGame>;
    render(
      <GameProvider persistence={makePersistence("/ws/a.kif", written, Err("Permission denied"))}>
        <CaptureGame onReady={(g) => (game = g)} />
      </GameProvider>,
    );

    await act(async () => {
      await loadOrFail(game, JKF_A, "/ws/a.kif");
    });
    const beforeJkf = game.state.jkf;

    await act(async () => {
      await game.setCommentsByCursor(game.state.cursor!, ["メモ"]); // async-result-ignored: 棋譜が元の内容に戻ることだけを検査する
    });

    expect(written).toHaveLength(1);
    expect(game.state.jkf).toBe(beforeJkf);
    expect(game.getCommentsByCursor(game.state.cursor!)).toEqual([]);
  });

  it("コメントの保存は棋譜一覧を止めない", async () => {
    const written: { path: string; jkf: JKFData }[] = [];
    let release!: () => void;
    const held = new Promise<Awaited<AsyncResult<void, string>>>((r) => {
      release = () => r(Ok(undefined));
    });

    let game!: ReturnType<typeof useGame>;
    render(
      <GameProvider
        persistence={{
          absPath: "/ws/a.kif",
          save: (jkf) => {
            written.push({ path: "/ws/a.kif", jkf });
            return held;
          },
        }}
      >
        <CaptureGame onReady={(g) => (game = g)} />
      </GameProvider>,
    );

    await act(async () => {
      await loadOrFail(game, JKF_A, "/ws/a.kif");
    });

    await act(async () => {
      void game.setCommentsByCursor(game.state.cursor!, ["メモ"]); // async-result-ignored: テストが保存の完了を遅らせるので、待たない
      await Promise.resolve();
    });

    expect(written).toHaveLength(1);
    expect(game.state.isLoading).toBe(false);

    await act(async () => {
      release();
    });
  });

  it("分岐の削除に失敗したら、消える前の棋譜へ戻す", async () => {
    const written: { path: string; jkf: JKFData }[] = [];
    let game!: ReturnType<typeof useGame>;
    render(
      <GameProvider persistence={makePersistence("/ws/a.kif", written, Err("Permission denied"))}>
        <CaptureGame onReady={(g) => (game = g)} />
      </GameProvider>,
    );

    await act(async () => {
      await loadOrFail(game, JKF_FORKED, "/ws/a.kif");
    });
    const beforeJkf = game.state.jkf;

    await act(async () => {
      const q = { te: 2, forkPointers: [], target: branchIndexFromForkIndex(0) };
      await game.deleteBranch(q); // async-result-ignored: 棋譜が元の内容に戻ることだけを検査する
    });

    expect(written).toHaveLength(1);
    expect(game.state.jkf).toBe(beforeJkf);
    expect(game.state.jkf?.moves[2]?.forks).toHaveLength(2);
  });

  it("コメントの保存が失敗しても、待っている間に進めた手数は戻さない", async () => {
    const written: { path: string; jkf: JKFData }[] = [];
    let release!: () => void;
    const held = new Promise<Awaited<AsyncResult<void, string>>>((r) => {
      release = () => r(Err("Permission denied"));
    });

    let game!: ReturnType<typeof useGame>;
    render(
      <GameProvider
        persistence={{
          absPath: "/ws/a.kif",
          save: (jkf) => {
            written.push({ path: "/ws/a.kif", jkf });
            return held;
          },
        }}
      >
        <CaptureGame onReady={(g) => (game = g)} />
      </GameProvider>,
    );

    await act(async () => {
      await loadOrFail(game, JKF_FORKED, "/ws/a.kif");
    });

    await act(async () => {
      void game.setCommentsByCursor(game.state.cursor!, ["メモ"]); // async-result-ignored: テストが保存の完了を遅らせるので、待たない
      await Promise.resolve();
    });

    await act(async () => {
      game.nextMove();
    });
    await act(async () => {
      game.nextMove();
    });
    const advanced = game.state.cursor?.tesuu;
    expect(advanced).toBe(2);

    await act(async () => {
      release();
    });

    expect(game.state.cursor?.tesuu).toBe(advanced);
  });
});
