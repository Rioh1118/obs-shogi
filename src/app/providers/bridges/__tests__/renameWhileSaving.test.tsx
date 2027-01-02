// @vitest-environment happy-dom
import { act, cleanup, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

import type { FileTreeNode, useFileTree as UseFileTree } from "@/entities/file-tree";
import type { GameContextType } from "@/entities/game";
import type { JKFData } from "@/entities/kifu/model/jkf";
import { Err, Ok, type AsyncResult } from "@/shared/lib/result";

const disk = new Map<string, string>();
const gate = { save: Promise.resolve(), rename: Promise.resolve(), read: Promise.resolve() };
const renameRefused = { current: false };

function hold(step: keyof typeof gate): () => void {
  let release!: () => void;
  gate[step] = new Promise((resolve) => {
    release = resolve;
  });
  return release;
}

const commentOf = (jkf: JKFData) => jkf.moves[0]?.comments?.join() ?? "";

vi.mock(
  "@/entities/kifu/api/tauri",
  () =>
    ({
      writeKifuToFile: async (jkf: JKFData, filePath: string) => {
        await gate.save;
        disk.set(filePath, commentOf(jkf));
        return { success: true };
      },
    }) satisfies typeof import("@/entities/kifu/api/tauri"),
);

async function moveOnDisk(from: string, to: string): AsyncResult<string, never> {
  if (renameRefused.current) {
    await gate.rename;
    return Err({ code: "io", message: "refused" } as never);
  }
  for (const [path, content] of new Map(disk)) {
    if (path !== from && !path.startsWith(`${from}/`)) continue;
    disk.delete(path);
    disk.set(to + path.slice(from.length), content);
  }
  await gate.rename;
  return Ok(to);
}

const parentOf = (path: string) => path.slice(0, path.lastIndexOf("/"));

const kifuNode = (path: string): FileTreeNode => ({
  id: path,
  name: path.slice(path.lastIndexOf("/") + 1),
  path,
  isDirectory: false,
  kifuInfo: { format: "kif" },
});
const folderNode = (path: string, children: FileTreeNode[]): FileTreeNode => ({
  id: path,
  name: path.slice(path.lastIndexOf("/") + 1),
  path,
  isDirectory: true,
  children,
});

vi.mock("@/entities/file-tree/api/service", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/entities/file-tree/api/service")>();
  const rename = (from: string, name: string) => moveOnDisk(from, `${parentOf(from)}/${name}`);
  const move = (from: string, dir: string) => {
    const name = from.slice(from.lastIndexOf("/"));
    return moveOnDisk(from, dir + name);
  };
  return {
    ...actual,
    fetchTree: async (root: string) => {
      const folders = [...new Set([...disk.keys()].map(parentOf))];
      return Ok(
        folderNode(
          root,
          folders.map((folder) =>
            folderNode(
              folder,
              [...disk.keys()].filter((path) => parentOf(path) === folder).map(kifuNode),
            ),
          ),
        ),
      );
    },
    readKifu: async () => {
      await gate.read;
      return Ok("本文");
    },
    renameFile: rename,
    renameDir: rename,
    moveFile: move,
    moveDir: move,
    watchStatus: async () => "pending" as const,
  } satisfies typeof import("@/entities/file-tree/api/service");
});
vi.mock("@/entities/kifu/api/parse", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/entities/kifu/api/parse")>();
  return {
    ...actual,
    parseKifu: () => ({ header: {}, moves: [{}, {}] }),
  } satisfies typeof import("@/entities/kifu/api/parse");
});
const appConfig = { setRootDir: async () => Ok(undefined) };
vi.mock("@/entities/app-config", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/entities/app-config")>();
  return {
    ...actual,
    useAppConfig: () => appConfig as never,
  } satisfies typeof import("@/entities/app-config");
});
vi.mock(
  "@/entities/file-tree/api/events",
  () =>
    ({
      listenWorkspaceChanges: async () => () => {},
    }) satisfies typeof import("@/entities/file-tree/api/events"),
);
const notifier = { notify: vi.fn(), dismiss: vi.fn(), dismissByKey: vi.fn() };
vi.mock("@/shared/lib/notification/useNotifications", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("@/shared/lib/notification/useNotifications")>();
  return {
    ...actual,
    useNotify: () => notifier as never,
  } satisfies typeof import("@/shared/lib/notification/useNotifications");
});

const { FileTreeProvider, useFileTree } = await import("@/entities/file-tree");
const { useGame } = await import("@/entities/game");
const { GamePersistenceGate } = await import("@/app/providers/gates/GamePersistenceGate");

let tree!: ReturnType<typeof UseFileTree>;
let game!: GameContextType;

function Capture() {
  tree = useFileTree();
  game = useGame();
  return null;
}

const A = "/ws/研究/a.kif";
const C = "/ws/研究/c.kif";

const saveComment = (text: string) => game.setCommentsByCursor(game.state.cursor!, [text]);

async function openA() {
  render(
    <FileTreeProvider rootDir="/ws">
      <GamePersistenceGate>
        <Capture />
      </GamePersistenceGate>
    </FileTreeProvider>,
  );
  await act(async () => {});
  await act(async () => {
    expect((await tree.openKifuNode(kifuNode(A))).success).toBe(true);
  });
  expect(game.state.loadedAbsPath).toBe(A);
}

beforeEach(() => {
  disk.clear();
  disk.set(A, "保存前");
  gate.save = Promise.resolve();
  gate.rename = Promise.resolve();
  gate.read = Promise.resolve();
  renameRefused.current = false;
});

afterEach(cleanup);

describe("保存の実行中に、開いている棋譜の名前か場所を変える", () => {
  test.each([
    [
      "棋譜の名前を変える",
      () => tree.renameNode(kifuNode(A), "b.kif"),
      { "/ws/研究/b.kif": "メモ" },
    ],
    [
      "棋譜を別のフォルダに移す",
      () => tree.moveNode(kifuNode(A), "/ws/対局"),
      { "/ws/対局/a.kif": "メモ" },
    ],
    [
      "棋譜があるフォルダの名前を変える",
      () => tree.renameNode(folderNode("/ws/研究", []), "過去"),
      { "/ws/過去/a.kif": "メモ" },
    ],
  ])(
    "P1×E18: %s: 前の名前のファイルを作らず、内容は変更後のファイルに入る",
    async (_, move, after) => {
      await openA();
      const finishSave = hold("save");

      await act(async () => {
        const saved = saveComment("メモ");
        const moved = move();
        await Promise.resolve();
        finishSave();
        expect([(await saved).success, (await moved).success]).toEqual([true, true]);
      });

      expect(Object.fromEntries(disk)).toEqual(after);
      expect(game.state.loadedAbsPath).toBe(Object.keys(after)[0]);
    },
  );

  test.each([
    [
      "フォルダの名前を変える",
      () => tree.renameNode(folderNode("/ws/研究", []), "過去"),
      "/ws/過去",
    ],
    [
      "フォルダを移す",
      () => tree.moveNode(folderNode("/ws/研究", []), "/ws/対局"),
      "/ws/対局/研究",
    ],
  ])("%sとき、保存を待つ間に開いた棋譜の読み取りも待つ", async (_, moveFolder, folderAfter) => {
    disk.set(C, "別の棋譜");
    await openA();
    const finishSave = hold("save");
    const finishRead = hold("read");
    const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

    await act(async () => {
      const saved = saveComment("メモ");
      const moved = moveFolder();
      await settle();
      tree.selectNode(kifuNode(C));
      const opened = tree.openKifuNode(kifuNode(C));
      finishSave();
      expect((await saved).success).toBe(true);
      await settle();
      expect([...disk.keys()]).toEqual([A, C]);

      finishRead();
      expect([(await opened).success, (await moved).success]).toEqual([true, true]);
    });

    expect([...disk.keys()]).toEqual([`${folderAfter}/a.kif`, `${folderAfter}/c.kif`]);
    expect(game.state.loadedAbsPath).toBe(`${folderAfter}/c.kif`);
  });

  test("名前を変えている間に始めた保存は、変更後のファイルに順に書く", async () => {
    await openA();
    const finishRename = hold("rename");

    await act(async () => {
      const renamed = tree.renameNode(kifuNode(A), "b.kif");
      await new Promise((resolve) => setTimeout(resolve, 0));
      const saves = [saveComment("1つ目"), saveComment("2つ目")];
      await new Promise((resolve) => setTimeout(resolve, 0));
      finishRename();
      expect((await renamed).success).toBe(true);
      for (const save of saves) expect((await save).success).toBe(true);
    });

    expect(Object.fromEntries(disk)).toEqual({ "/ws/研究/b.kif": "2つ目" });
  });

  test("名前の変更に失敗したら、待っていた保存は元のファイルに書く", async () => {
    await openA();
    const finishRename = hold("rename");
    renameRefused.current = true;

    await act(async () => {
      const renamed = tree.renameNode(kifuNode(A), "b.kif");
      await new Promise((resolve) => setTimeout(resolve, 0));
      const saved = saveComment("メモ");
      finishRename();
      expect((await renamed).success).toBe(false);
      expect((await saved).success).toBe(true);
    });

    expect(Object.fromEntries(disk)).toEqual({ [A]: "メモ" });
  });

  test("名前を変えた直後の保存を、盤の描画を待たないで変更後のファイルに書く", async () => {
    await openA();

    expect((await tree.renameNode(kifuNode(A), "b.kif")).success).toBe(true);
    expect((await saveComment("直後")).success).toBe(true);
    await act(async () => {});

    expect(Object.fromEntries(disk)).toEqual({ "/ws/研究/b.kif": "直後" });
  });
});
