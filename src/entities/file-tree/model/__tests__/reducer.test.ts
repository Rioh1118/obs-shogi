import { describe, expect, test } from "vitest";
import { initialState, reducer } from "@/entities/file-tree/model/reducer";
import type { FileTreeNode, FileTreeState } from "@/entities/file-tree/model/types";
import { makeFsError } from "@/entities/file-tree/api/error";

const ERROR = makeFsError("invalid_name_separator", "name contains a path separator", "/root/a");

const ROOT: FileTreeNode = {
  id: "root",
  name: "root",
  path: "/root",
  isDirectory: true,
  children: [],
};

const CHILD: FileTreeNode = {
  id: "node-1",
  name: "a.kif",
  path: "/root/a.kif",
  isDirectory: false,
};

function editing(): FileTreeState {
  return {
    ...initialState,
    fileTree: ROOT,
    renamingPath: CHILD.path,
    creatingDirParentPath: ROOT.path,
    menu: { node: CHILD, x: 0, y: 0 },
  };
}

describe("失敗を積んだとき", () => {
  test("編集中の行を閉じる", () => {
    const next = reducer(editing(), { type: "error", payload: ERROR });

    expect(next.renamingPath).toBeNull();
    expect(next.creatingDirParentPath).toBeNull();
  });

  test("失敗の中身はそのまま持つ", () => {
    const next = reducer(editing(), { type: "error", payload: ERROR });

    expect(next.error).toEqual({ from: "operation", error: ERROR });
  });

  test("コンテキストメニューを閉じる", () => {
    const next = reducer(editing(), { type: "error", payload: ERROR });

    expect(next.menu).toBeNull();
  });

  test("ツリーは捨てない", () => {
    const next = reducer(editing(), { type: "error", payload: ERROR });

    expect(next.fileTree).not.toBeNull();
  });

  test("読み込み中の表示は下ろす", () => {
    const loading = { ...editing(), isLoading: true };
    const next = reducer(loading, { type: "error", payload: ERROR });

    expect(next.isLoading).toBe(false);
  });

  test("同名の衝突でも同じように閉じる", () => {
    const next = reducer(editing(), {
      type: "conflict_opened",
      payload: {
        request: { kind: "rename_file", path: CHILD.path, newName: "b.kif" },
        error: ERROR,
      },
    });

    expect(next.renamingPath).toBeNull();
    expect(next.creatingDirParentPath).toBeNull();
    expect(next.menu).toBeNull();
  });
});

describe("衝突の解決中に失敗したとき", () => {
  function resolving(): FileTreeState {
    return reducer(editing(), {
      type: "conflict_opened",
      payload: {
        request: { kind: "rename_file", path: CHILD.path, newName: "b.kif" },
        error: makeFsError("already_exists", "同じ名前のものがあります"),
      },
    });
  }

  test("ダイアログの上に別の失敗を重ねない", () => {
    const next = reducer(resolving(), { type: "error", payload: ERROR });

    expect(next.error).toBeNull();
    expect(next.conflict).not.toBeNull();
  });

  test("読み込み中の表示は下ろす", () => {
    const next = reducer({ ...resolving(), isLoading: true }, { type: "error", payload: ERROR });

    expect(next.isLoading).toBe(false);
  });

  test("読み直しの失敗は捨てない", () => {
    const next = reducer(resolving(), { type: "reload_failed", payload: ERROR });

    expect(next.error).toEqual({ from: "reload", error: ERROR });
  });

  test("読み直しの失敗では編集中の行を閉じない", () => {
    const opened = { ...resolving(), renamingPath: CHILD.path };
    const next = reducer(opened, { type: "reload_failed", payload: ERROR });

    expect(next.renamingPath).toBe(CHILD.path);
  });
});

describe("読み直しを始めたとき", () => {
  test("失敗を消す", () => {
    const errored = reducer(editing(), { type: "error", payload: ERROR });
    const next = reducer(errored, { type: "loading" });

    expect(next.error).toBeNull();
    expect(next.isLoading).toBe(true);
  });

  test("読み込めたら失敗は消えている", () => {
    const errored = reducer(editing(), { type: "error", payload: ERROR });
    const next = reducer(errored, { type: "tree_loaded", payload: ROOT });

    expect(next.error).toBeNull();
    expect(next.isLoading).toBe(false);
  });
});

describe("操作の後に読み直した木を据えたとき", () => {
  const withRenaming = (): FileTreeState => ({
    ...initialState,
    fileTree: { ...ROOT, children: [CHILD] },
    renamingPath: CHILD.path,
  });

  test("改名中の行は、番号が振り直されても新しい木の同じパスの行に残る", () => {
    const moved: FileTreeNode = { ...CHILD, id: "7" };
    const other: FileTreeNode = {
      id: CHILD.id,
      name: "b.kif",
      path: "/root/b.kif",
      isDirectory: false,
    };
    const next = reducer(withRenaming(), {
      type: "tree_loaded",
      payload: { ...ROOT, children: [other, moved] },
    });

    expect(next.renamingPath).toBe(CHILD.path);
  });

  test("同じパスの行が無ければ、入力欄を閉じる（同じ番号の別の行に出さない）", () => {
    const other: FileTreeNode = {
      id: CHILD.id,
      name: "b.kif",
      path: "/root/b.kif",
      isDirectory: false,
    };
    const next = reducer(withRenaming(), {
      type: "tree_loaded",
      payload: { ...ROOT, children: [other] },
    });

    expect(next.renamingPath).toBeNull();
  });

  test("外の変化で読み直した木に同じパスの行が無ければ、入力欄を閉じる", () => {
    const next = reducer(withRenaming(), {
      type: "tree_refreshed",
      payload: { ...ROOT, children: [] },
    });

    expect(next.renamingPath).toBeNull();
  });
});
