// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { act, cleanup, render } from "@testing-library/react";

import { useGame } from "@/entities/game";
import type { JKFData } from "@/entities/kifu/model/jkf";
import type { KifuFormat } from "@/entities/kifu/model/kifu";
import { Ok } from "@/shared/lib/result";

const tree = {
  activeKifuPath: null as string | null,
  jkfData: null as JKFData | null,
  kifuFormat: "kif" as KifuFormat | null,
};

const written: { path: string; jkf: JKFData }[] = [];
const notify = vi.fn();

vi.mock("@/entities/file-tree", () => ({ useFileTree: () => tree }));
vi.mock("@/shared/lib/notification/useNotifications", () => ({
  useNotify: () => ({ notify, dismiss: vi.fn(), dismissByKey: vi.fn() }),
}));
vi.mock("@/entities/kifu/api/write", () => ({
  saveKifuToFile: (jkf: JKFData, filePath: string) => {
    written.push({ path: filePath, jkf });
    return Promise.resolve(Ok(undefined));
  },
}));

const { GamePersistenceGate } = await import("@/app/providers/gates/GamePersistenceGate");

const opened = (): JKFData => ({ header: {}, moves: [{}, {}, {}] });

const UNLOADABLE = {
  header: {},
  initial: { preset: "OTHER" },
  moves: [{}],
} as unknown as JKFData;

let game!: ReturnType<typeof useGame>;

function CaptureGame() {
  game = useGame();
  return null;
}

const app = () => (
  <GamePersistenceGate>
    <CaptureGame />
  </GamePersistenceGate>
);

async function writeComment(text: string) {
  return await game.setCommentsByCursor(game.state.cursor!, [text]);
}

async function openKifu(path: string, jkf: JKFData) {
  tree.activeKifuPath = path;
  tree.jkfData = jkf;

  let view!: ReturnType<typeof render>;
  await act(async () => {
    view = render(app());
  });
  expect(game.state.loadedAbsPath, `前提の読み込みが失敗した: ${path}`).toBe(path);
  return view;
}

async function renameTo(view: ReturnType<typeof render>, nextPath: string) {
  tree.activeKifuPath = nextPath;
  await act(async () => {
    view.rerender(app());
  });
}

beforeEach(() => {
  tree.activeKifuPath = null;
  tree.jkfData = null;
  tree.kifuFormat = "kif";
  written.length = 0;
  notify.mockClear();
});

afterEach(() => cleanup());

describe("開いている棋譜の改名・移動", () => {
  test("宛先だけが新しいパスへ移る", async () => {
    const view = await openKifu("/ws/a.kif", opened());

    await renameTo(view, "/ws/b.kif");

    expect(game.state.loadedAbsPath).toBe("/ws/b.kif");
  });

  test("見ている手数が戻らない", async () => {
    const view = await openKifu("/ws/a.kif", opened());
    await act(async () => {
      game.nextMove();
    });
    await act(async () => {
      game.nextMove();
    });
    expect(game.state.cursor?.tesuu).toBe(2);

    await renameTo(view, "/ws/b.kif");

    expect(game.state.cursor?.tesuu).toBe(2);
  });

  test("改名の前に書いた編集が盤に残る", async () => {
    const view = await openKifu("/ws/a.kif", opened());
    await act(async () => {
      expect((await writeComment("改名前のメモ")).success, "前提の書き込みが失敗した").toBe(true);
    });

    await renameTo(view, "/ws/b.kif");

    expect(game.getCommentsByCursor(game.state.cursor!)).toEqual(["改名前のメモ"]);
  });

  test("改名のあとに書いても、改名の前の編集を落とした内容を保存しない", async () => {
    const view = await openKifu("/ws/a.kif", opened());
    await act(async () => {
      expect((await writeComment("改名前のメモ")).success, "前提の書き込みが失敗した").toBe(true);
    });

    await renameTo(view, "/ws/b.kif");
    await act(async () => {
      game.nextMove();
    });
    await act(async () => {
      expect((await writeComment("改名後のメモ")).success).toBe(true);
    });

    const last = written[written.length - 1];
    expect(last?.path).toBe("/ws/b.kif");
    expect(last?.jkf.moves[0]?.comments).toEqual(["改名前のメモ"]);
    expect(last?.jkf.moves[1]?.comments).toEqual(["改名後のメモ"]);
  });

  test("改名した先へ書ける", async () => {
    const view = await openKifu("/ws/a.kif", opened());

    await renameTo(view, "/ws/移動先/a.kif");
    await act(async () => {
      expect((await writeComment("メモ")).success).toBe(true);
    });

    expect(written.map((w) => w.path)).toEqual(["/ws/移動先/a.kif"]);
  });

  test("別の棋譜を開いたときは載せ直す", async () => {
    const view = await openKifu("/ws/a.kif", opened());
    await act(async () => {
      game.nextMove();
    });

    tree.activeKifuPath = "/ws/b.kif";
    tree.jkfData = { header: {}, moves: [{}, { comments: ["b の手"] }] };
    await act(async () => {
      view.rerender(app());
    });

    expect(game.state.loadedAbsPath).toBe("/ws/b.kif");
    expect(game.state.cursor?.tesuu).toBe(0);
    expect(game.state.jkf?.moves[1]?.comments).toEqual(["b の手"]);
  });

  test("盤に載らなかった棋譜を改名しても、前の棋譜の宛先は動かない", async () => {
    const view = await openKifu("/ws/a.kif", opened());

    tree.activeKifuPath = "/ws/こわれた.kif";
    tree.jkfData = UNLOADABLE;
    await act(async () => {
      view.rerender(app());
    });
    expect(game.state.loadedAbsPath).toBe("/ws/a.kif");

    await renameTo(view, "/ws/こわれた2.kif");

    expect(game.state.loadedAbsPath).toBe("/ws/a.kif");

    await act(async () => {
      expect((await writeComment("メモ")).success).toBe(false);
    });
    expect(written).toEqual([]);
  });
});
