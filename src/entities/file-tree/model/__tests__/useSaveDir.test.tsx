// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { act, cleanup, renderHook } from "@testing-library/react";
import type { AppConfig } from "@/entities/app-config";
import type { FileTreeNode } from "@/entities/file-tree/model/types";

/**
 * 棋譜を作る3つの画面（組むタブ、インポートのタブ、課題局面から作る対話）が共有する保存先の欄。
 *
 * ツリーは操作のたびに丸ごと読み直され、起動の直後はまだ無い。値を決めるのはツリーを読み終えた時の1回だけで、
 * 決めた後に消えても戻さずに断る（仕様 `save-folder.md` の「開いたときの値」と「断り」）。
 */

let fileTree: FileTreeNode | null = null;
let isLoading = false;

vi.mock("@/entities/file-tree/model/useFileTree", () => {
  const mocked = {
    useFileTree: () =>
      ({ fileTree, isLoading }) as unknown as ReturnType<
        typeof import("@/entities/file-tree/model/useFileTree").useFileTree
      >,
  };
  return mocked satisfies typeof import("@/entities/file-tree/model/useFileTree");
});

let config: AppConfig | null = null;
const setSaveDirConfig = vi.fn(async () => ({ success: true as const, data: undefined }));

vi.mock("@/entities/app-config", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/entities/app-config")>();
  const mocked = {
    ...actual,
    useAppConfig: (() => ({ config, setSaveDirConfig })) as unknown as typeof actual.useAppConfig,
  };
  return mocked satisfies typeof import("@/entities/app-config");
});

const { useSaveDir } = await import("@/entities/file-tree/model/useSaveDir");

const dir = (name: string, path: string, children: FileTreeNode[] = []): FileTreeNode =>
  ({ name, path, isDirectory: true, children }) as FileTreeNode;

const TREE = dir("root", "/root", [dir("角換わり", "/root/角換わり")]);
const GONE = "このフォルダはありません。ほかのフォルダを選択してください";

beforeEach(() => {
  fileTree = TREE;
  isLoading = false;
  config = null;
  setSaveDirConfig.mockClear();
});
afterEach(cleanup);

describe("useSaveDir", () => {
  test("フォルダが来なければ、ワークスペース自身を選ぶ。値は相対パス、書き先は絶対パス", () => {
    const { result } = renderHook(() => useSaveDir("create_file"));

    expect(result.current.dir).toBe("");
    expect(result.current.targetDir).toBe("/root");
    expect(result.current.folders.map((folder) => folder.value)).toEqual(["", "角換わり"]);
  });

  test("ツリーから開いたら、そのフォルダを選ぶ（AC-F2）", () => {
    const { result } = renderHook(() => useSaveDir("create_file", "/root/角換わり"));

    expect(result.current.dir).toBe("角換わり");
    expect(result.current.targetDir).toBe("/root/角換わり");
  });

  test("ワークスペースを開いていなければ、何も選ばず、断りを出して書けない", () => {
    fileTree = null;
    const { result } = renderHook(() => useSaveDir("create_file"));

    expect(result.current.folders).toEqual([]);
    expect(result.current.dir).toBeNull();
    expect(result.current.targetDir).toBeNull();
    expect(result.current.problem).toBe("保存先がありません。先にワークスペースを開いてください");
  });

  test("来たフォルダがツリーに無ければ、知らせずにワークスペース自身を選ぶ（AC-F17）", () => {
    const { result } = renderHook(() => useSaveDir("create_file", "/root/消えた"));

    expect(result.current.dir).toBe("");
    expect(result.current.problem).toBeNull();
  });

  test("ワークスペースが替わったら、同じ手順で決め直す", () => {
    const { result, rerender } = renderHook(() => useSaveDir("create_file", "/root/角換わり"));

    fileTree = dir("other", "/other", [dir("角換わり", "/other/角換わり")]);
    rerender();

    expect(result.current.dir).toBe("");
    expect(result.current.targetDir).toBe("/other");
  });

  /** 仕様 `save-folder.md` の「断り」と AC-F13。黙ってワークスペースへ戻すと、選んだ場所と違う所へ書く */
  test("選んでいたフォルダが消えたら、値を残して断り、書けなくする", () => {
    const { result, rerender } = renderHook(() => useSaveDir("create_file"));
    act(() => result.current.setDir("角換わり"));

    fileTree = dir("root", "/root");
    rerender();

    expect(result.current.dir).toBe("角換わり");
    expect(result.current.problem).toBe(GONE);
    expect(result.current.targetDir).toBeNull();

    fileTree = TREE;
    rerender();

    expect(result.current.problem).toBeNull();
    expect(result.current.targetDir).toBe("/root/角換わり");
  });

  describe("ツリーを読み終わる前に開いたとき", () => {
    beforeEach(() => {
      fileTree = null;
      isLoading = true;
    });

    test("読み込み中は断らず、値も決めない", () => {
      const { result } = renderHook(() => useSaveDir("create_file", "/root/角換わり"));

      expect(result.current.loading).toBe(true);
      expect(result.current.problem).toBeNull();
      expect(result.current.dir).toBeNull();
    });

    test("読み終わったら、来たフォルダを選ぶ", () => {
      const { result, rerender } = renderHook(() => useSaveDir("create_file", "/root/角換わり"));

      fileTree = TREE;
      isLoading = false;
      rerender();

      expect(result.current.dir).toBe("角換わり");
    });

    test("来たフォルダが読み終わったツリーに無ければ、ワークスペース自身を選ぶ", () => {
      const { result, rerender } = renderHook(() => useSaveDir("create_file", "/root/消えた"));

      fileTree = TREE;
      isLoading = false;
      rerender();

      expect(result.current.dir).toBe("");
    });
  });

  describe("前回この欄で作った場所（AC-F3・AC-F4・AC-F6）", () => {
    test("ツリーから開いていなければ、前回作った場所を選ぶ", () => {
      config = { root_dir: "/root", ai_root: null, save_dir_create_file: "角換わり" };
      const { result } = renderHook(() => useSaveDir("create_file"));

      expect(result.current.dir).toBe("角換わり");
    });

    test("欄ごとに別の記憶を読む", () => {
      config = { root_dir: "/root", ai_root: null, save_dir_create_file: "角換わり" };
      const { result } = renderHook(() => useSaveDir("study_position"));

      expect(result.current.dir).toBe("");
    });

    test("ツリーから開いたら、記憶より押した行のフォルダが先（AC-F2）", () => {
      fileTree = dir("root", "/root", [
        dir("角換わり", "/root/角換わり"),
        dir("研究", "/root/研究"),
      ]);
      config = { root_dir: "/root", ai_root: null, save_dir_create_file: "角換わり" };
      const { result } = renderHook(() => useSaveDir("create_file", "/root/研究"));

      expect(result.current.dir).toBe("研究");
    });

    test("前回作った場所がツリーに無ければ、ワークスペース自身", () => {
      config = { root_dir: "/root", ai_root: null, save_dir_create_file: "消えた" };
      const { result } = renderHook(() => useSaveDir("create_file"));

      expect(result.current.dir).toBe("");
      expect(result.current.problem).toBeNull();
    });
  });

  describe("作成に成功した時（AC-F7）", () => {
    test("この欄の記憶と最近使った場所を、いまの値で書く", async () => {
      config = { root_dir: "/root", ai_root: null, save_dir_recent: ["研究", "角換わり"] };
      const { result } = renderHook(() => useSaveDir("study_position"));
      act(() => result.current.setDir("角換わり"));

      await act(() => result.current.remember());

      expect(setSaveDirConfig).toHaveBeenCalledWith({
        save_dir_study_position: "角換わり",
        save_dir_recent: ["角換わり", "研究"],
      });
    });

    test("最近使った場所は、読めない綴りを落として返す", () => {
      config = { root_dir: "/root", ai_root: null, save_dir_recent: ["../外", "角換わり"] };
      const { result } = renderHook(() => useSaveDir("create_file"));

      expect(result.current.recent).toEqual(["角換わり"]);
    });
  });
});
