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

describe("続けて実行した保存", () => {
  const JKF_LINE: JKFData = { header: {}, moves: [{}, { comments: ["t1"] }, { comments: ["t2"] }] };
  type Settle = (result: Awaited<AsyncResult<void, string>>) => Promise<void>;

  async function open(jkf: JKFData) {
    const saves: { jkf: JKFData; settle: Settle }[] = [];
    const held = { game: undefined as unknown as ReturnType<typeof useGame> };
    render(
      <GameProvider
        persistence={{
          absPath: "/ws/a.kif",
          save: (saving) =>
            new Promise((resolve) => {
              saves.push({ jkf: saving, settle: (result) => act(async () => resolve(result)) });
            }),
        }}
      >
        <CaptureGame onReady={(g) => (held.game = g)} />
      </GameProvider>,
    );
    await act(async () => loadOrFail(held.game, jkf, "/ws/a.kif"));

    const comment = (text: string) =>
      act(async () => {
        void held.game.setCommentsByCursor(held.game.state.cursor!, [text]); // async-result-ignored: テストが保存の完了を遅らせるので、待たない
      });
    const shown = () => held.game.getCommentsByCursor(held.game.state.cursor!);
    return { held, saves, comment, shown };
  }

  async function play(
    held: { game: ReturnType<typeof useGame> },
    from: [number, number],
    to: [number, number],
  ) {
    await act(async () => void held.game.selectSquare(...from));
    await act(async () => void held.game.selectSquare(...to));
  }

  it("P1×E14: 2つの保存が続けて失敗したら、どちらの編集も残さない", async () => {
    const { held, saves, comment, shown } = await open(JKF_A);
    const loaded = held.game.state.jkf;
    await comment("1つ目");
    await comment("2つ目");

    await saves[0].settle(Err("Permission denied"));
    expect(shown(), "後の保存を待っている間は、編集を残す").toEqual(["2つ目"]);
    await saves[1].settle(Err("Permission denied"));

    expect(held.game.state.jkf).toBe(loaded);
    expect(shown()).toEqual([]);
  });

  it("1つ目が成功して2つ目が失敗したら、1つ目の編集に戻す", async () => {
    const { saves, comment, shown } = await open(JKF_A);
    await comment("1つ目");
    await comment("2つ目");

    await saves[0].settle(Ok(undefined));
    await saves[1].settle(Err("Permission denied"));

    expect(shown()).toEqual(["1つ目"]);
  });

  it("1つ目が失敗しても2つ目が成功したら、2つの編集を残して、次の失敗でもそこに戻す", async () => {
    const { held, saves, comment, shown } = await open(JKF_LINE);
    await comment("開始局面");
    await act(async () => held.game.nextMove());
    await comment("1手目");

    await saves[0].settle(Err("Permission denied"));
    await saves[1].settle(Ok(undefined));
    await comment("失敗する編集");
    await saves[2].settle(Err("Permission denied"));

    expect(held.game.state.jkf).toBe(saves[1].jkf);
    expect(held.game.state.cursor?.tesuu).toBe(1);
    expect(shown()).toEqual(["1手目"]);
  });

  it("2つの指し手の保存が続けて失敗したら、指す前の局面に戻す", async () => {
    const { held, saves } = await open(JKF_A);
    const loaded = held.game.state.jkf;
    await play(held, [7, 7], [7, 6]);
    await play(held, [3, 3], [3, 4]);
    expect(held.game.state.cursor?.tesuu).toBe(2);

    await saves[0].settle(Err("Permission denied"));
    await saves[1].settle(Err("Permission denied"));

    expect(held.game.state.jkf).toBe(loaded);
    expect(held.game.state.cursor?.tesuu).toBe(0);
    expect(held.game.view.totalMoves).toBe(0);
  });

  it("指し手の保存と、その局面のコメントの保存が続けて失敗したら、指す前の局面に戻す", async () => {
    const { held, saves, comment } = await open(JKF_A);
    const loaded = held.game.state.jkf;
    await play(held, [7, 7], [7, 6]);
    await comment("1手目");

    await saves[0].settle(Err("Permission denied"));
    await saves[1].settle(Err("Permission denied"));

    expect(held.game.state.jkf).toBe(loaded);
    expect(held.game.state.cursor?.tesuu).toBe(0);
  });

  it("コメントの保存と、その後に指した手の保存が続けて失敗したら、指す前の局面に戻す", async () => {
    const { held, saves, comment } = await open(JKF_A);
    await comment("開始局面");
    await play(held, [7, 7], [7, 6]);

    await saves[0].settle(Err("Permission denied"));
    await saves[1].settle(Err("Permission denied"));

    expect(held.game.state.cursor?.tesuu).toBe(0);
  });

  it("1つ目が失敗しても、1つ目の編集を含む2つ目を保存できたら、1つ目も成功を返す", async () => {
    const { held, saves, comment } = await open(JKF_A);
    const loaded = held.game;
    let first: Awaited<AsyncResult<void, string>> | null = null;
    await act(async () => {
      void loaded.setCommentsByCursor(loaded.state.cursor!, ["1つ目"]).then((r) => (first = r)); // async-result-ignored: 結果は `first` で検査する
    });
    await comment("2つ目");

    await saves[0].settle(Err("Permission denied"));
    expect(first, "2つ目の保存が完了するまで、結果を返さない").toBeNull();
    await saves[1].settle(Ok(undefined));
    expect(first).toEqual(Ok(undefined));
  });

  it("保存を待っている間に別の棋譜を開いたら、その棋譜の保存を待たないで、失敗を返す", async () => {
    const { held, saves, comment } = await open(JKF_A);
    const loaded = held.game;
    let first: Awaited<AsyncResult<void, string>> | null = null;
    await act(async () => {
      void loaded.setCommentsByCursor(loaded.state.cursor!, ["1つ目"]).then((r) => (first = r)); // async-result-ignored: 結果は `first` で検査する
    });
    await act(async () => loadOrFail(held.game, JKF_LINE, "/ws/a.kif"));
    await comment("別の棋譜");

    await saves[0].settle(Err("Permission denied"));
    expect(first).toEqual(Err("Permission denied"));
  });

  it("棋譜にある手を指したら、保存しないで、その手順に進む", async () => {
    const { held, saves } = await open(JKF_A);
    await play(held, [7, 7], [7, 6]);
    await saves[0].settle(Ok(undefined));
    await act(async () => held.game.goToStart());
    await play(held, [2, 7], [2, 6]);
    await saves[1].settle(Ok(undefined));
    const saved = held.game.state.jkf;

    for (const [from, to, fork] of [
      [[7, 7], [7, 6], null],
      [[2, 7], [2, 6], 0],
    ] as const) {
      await act(async () => held.game.goToStart());
      await play(held, [...from], [...to]);
      expect(held.game.state.cursor?.tesuu).toBe(1);
      expect(held.game.state.cursor?.forkPointers[0]?.forkIndex ?? null).toBe(fork);
    }
    expect(saves).toHaveLength(2);
    expect(held.game.state.jkf).toBe(saved);
  });

  it("1つ目の保存を待っている間に2つ目が先に失敗したら、1つ目の編集を残す", async () => {
    const { held, saves, comment, shown } = await open(JKF_A);
    const loaded = held.game.state.jkf;
    await comment("1つ目");
    await comment("2つ目");

    await saves[1].settle(Err("Permission denied"));
    expect(shown()).toEqual(["1つ目"]);

    await saves[0].settle(Err("Permission denied"));
    expect(held.game.state.jkf).toBe(loaded);
  });
});
