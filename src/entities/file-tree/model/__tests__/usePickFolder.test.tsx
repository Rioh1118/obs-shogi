// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { cleanup, renderHook } from "@testing-library/react";
import { Err, Ok } from "@/shared/lib/result";
import type { FsError } from "@/entities/file-tree/api/error";
import type { FileTreeNode } from "@/entities/file-tree/model/types";

/**
 * フォルダの欄の「選択…」の流れ（仕様 `save-folder.md` の「「選択…」のボタン」）。
 * OS の画面は `pickDirectory` の偽物、ツリーの読み直しは `refreshTree` の偽物で置き換える。
 */

const dir = (name: string, path: string, children: FileTreeNode[] = []): FileTreeNode =>
  ({ name, path, isDirectory: true, children }) as FileTreeNode;

const TREE = dir("w", "/Users/me/w", [dir("研究", "/Users/me/w/研究")]);
/** OS の画面で「新しいフォルダ」を作ってから選んだ後のツリー */
const TREE_WITH_NEW = dir("w", "/Users/me/w", [
  dir("研究", "/Users/me/w/研究"),
  dir("新しいフォルダ", "/Users/me/w/新しいフォルダ"),
]);

let fileTree: FileTreeNode | null = TREE;
const refreshTree = vi.fn();
const pickDirectory = vi.fn<(title: string, defaultPath?: string) => Promise<string | null>>();

vi.mock("@/entities/file-tree/model/useFileTree", () => {
  const mocked = {
    useFileTree: () =>
      ({ fileTree, refreshTree }) as unknown as ReturnType<
        typeof import("@/entities/file-tree/model/useFileTree").useFileTree
      >,
  };
  return mocked satisfies typeof import("@/entities/file-tree/model/useFileTree");
});
vi.mock("@/shared/api/picker/pickDirectory", () => {
  const mocked = {
    pickDirectory: (title: string, defaultPath?: string) => pickDirectory(title, defaultPath),
  };
  return mocked satisfies typeof import("@/shared/api/picker/pickDirectory");
});

const { usePickFolder } = await import("@/entities/file-tree/model/usePickFolder");

beforeEach(() => {
  fileTree = TREE;
  refreshTree.mockReset();
  refreshTree.mockResolvedValue(Ok(TREE_WITH_NEW));
  pickDirectory.mockReset();
});
afterEach(cleanup);

const pick = (current: string, label = "保存先") =>
  renderHook(() => usePickFolder(label)).result.current(current);

describe("usePickFolder", () => {
  test("今の値の場所で、欄のラベルを題にして開く（AC-F19）", async () => {
    pickDirectory.mockResolvedValue(null);
    await pick("研究");
    expect(pickDirectory).toHaveBeenCalledWith("保存先を選択してください", "/Users/me/w/研究");
  });

  test("今の値がツリーに無ければ、ワークスペース自身で開く（AC-F19）", async () => {
    pickDirectory.mockResolvedValue(null);
    await pick("対局", "フォルダ");
    expect(pickDirectory).toHaveBeenCalledWith("フォルダを選択してください", "/Users/me/w");
  });

  test("取り消したら、ツリーを読み直さない（AC-F21）", async () => {
    pickDirectory.mockResolvedValue(null);
    expect(await pick("研究")).toEqual({ kind: "cancelled" });
    expect(refreshTree).not.toHaveBeenCalled();
  });

  test("OS の画面で作ったばかりのフォルダも、読み直してから照らすので当たる（AC-F20）", async () => {
    pickDirectory.mockResolvedValue("/Users/me/w/新しいフォルダ");
    expect(await pick("研究")).toEqual({ kind: "chosen", value: "新しいフォルダ" });
  });

  test("外を選んだら、選んだパスとワークスペースの名前で断る（AC-F15）", async () => {
    pickDirectory.mockResolvedValue("/Users/me/Desktop");
    expect(await pick("研究")).toEqual({
      kind: "refused",
      message: "/Users/me/Desktopはワークスペース（w）の外です。wの中のフォルダを選択してください",
    });
  });

  test("ツリーに出ないフォルダは、出ないため選べないと断る（AC-F21）", async () => {
    pickDirectory.mockResolvedValue("/Users/me/w/.Trashes");
    expect(await pick("研究")).toEqual({
      kind: "refused",
      message: "このフォルダはツリーに出ないため選べません。ほかのフォルダを選択してください",
    });
  });

  test("読み直せなかったら、欄のラベルと理由で断る（AC-F24）", async () => {
    const error: FsError = { code: "not_found", message: "gone" };
    refreshTree.mockResolvedValue(Err(error));
    pickDirectory.mockResolvedValue("/Users/me/w/研究");
    expect(await pick("研究", "フォルダ")).toEqual({
      kind: "refused",
      message:
        "フォルダを選択できませんでした。もう一度選択してください（見つかりません。ほかで移動または削除された可能性があります）",
    });
  });

  test("待つ間にワークスペースが替わっていたら、読み直さずに何も変えない（AC-F23）", async () => {
    let choose: (path: string) => void = () => {};
    pickDirectory.mockImplementation(
      () =>
        new Promise((resolve) => {
          choose = resolve;
        }),
    );
    const { result, rerender } = renderHook(() => usePickFolder("保存先"));
    const outcome = result.current("研究");
    fileTree = dir("other", "/Users/me/other", [dir("研究", "/Users/me/other/研究")]);
    rerender();
    choose("/Users/me/other/研究");

    expect(await outcome).toEqual({ kind: "cancelled" });
    // 押した時のルートで読み直すと、新しいワークスペースのツリーを古いもので上書きする
    expect(refreshTree).not.toHaveBeenCalled();
  });
});
