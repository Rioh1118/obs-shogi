// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { cleanup, renderHook } from "@testing-library/react";

import type { CursorLite } from "@/entities/search";

const selectNodeByAbsPath = vi.fn();
const applyCursor = vi.fn();

type SelectedNode = { path: string; isDirectory: boolean } | null;
const stub = {
  fileTree: {} as unknown,
  selectedNode: null as SelectedNode,
  hasKifu: false,
  loadedAbsPath: null as string | null,
  loadFailedAbsPath: null as string | null,
  loadFailedSeq: 0,
  kifuError: null as { path?: string } | null,
};

vi.mock("@/entities/file-tree", () => ({
  useFileTree: () => ({
    fileTree: stub.fileTree,
    selectedNode: stub.selectedNode,
    selectNodeByAbsPath,
    kifuError: stub.kifuError,
  }),
}));

vi.mock("@/entities/game", () => ({
  useGame: () => ({
    state: {
      loadedAbsPath: stub.loadedAbsPath,
      loadFailedAbsPath: stub.loadFailedAbsPath,
      loadFailedSeq: stub.loadFailedSeq,
    },
    view: { hasKifu: stub.hasKifu },
    applyCursor,
  }),
}));

const { usePositionHitNavigation } =
  await import("@/features/position-search/model/usePositionHitNavigation");

const CURSOR: CursorLite = { tesuu: 3, forkPointers: [] };

beforeEach(() => {
  stub.fileTree = {};
  stub.selectedNode = null;
  stub.hasKifu = false;
  stub.loadedAbsPath = null;
  stub.loadFailedAbsPath = null;
  stub.loadFailedSeq = 0;
  stub.kifuError = null;
  selectNodeByAbsPath.mockReset();
  applyCursor.mockReset();
});

afterEach(() => cleanup());

describe("usePositionHitNavigation", () => {
  test("盤に載っていない棋譜は、ツリーが開いていると言っていても開き直させる", () => {
    selectNodeByAbsPath.mockReturnValue(true);
    stub.selectedNode = { path: "/root/こわれた.kif", isDirectory: false };
    stub.loadedAbsPath = "/root/前の.kif";

    const { result } = renderHook(() => usePositionHitNavigation());

    expect(result.current.startNavigationToHit("/root/こわれた.kif", CURSOR)).toBe("started");
    expect(selectNodeByAbsPath).toHaveBeenCalledWith("/root/こわれた.kif", { forceReopen: true });
  });

  test("盤に載っている棋譜は開き直させない", () => {
    selectNodeByAbsPath.mockReturnValue(true);
    stub.selectedNode = { path: "/root/別.kif", isDirectory: false };
    stub.loadedAbsPath = "/root/a.kif";

    const { result } = renderHook(() => usePositionHitNavigation());

    result.current.startNavigationToHit("/root/a.kif", CURSOR);
    expect(selectNodeByAbsPath).toHaveBeenCalledWith("/root/a.kif", { forceReopen: false });
  });

  test("ツリーにその棋譜が無ければ not-in-tree。局面も動かさない", () => {
    selectNodeByAbsPath.mockReturnValue(false);

    const { result } = renderHook(() => usePositionHitNavigation());

    expect(result.current.startNavigationToHit("/root/gone.kif", CURSOR)).toBe("not-in-tree");
    expect(applyCursor).not.toHaveBeenCalled();
  });

  test("ツリーを切り替えられたら started。局面はまだ当てない", () => {
    selectNodeByAbsPath.mockReturnValue(true);

    const { result } = renderHook(() => usePositionHitNavigation());

    expect(result.current.startNavigationToHit("/root/b.kif", CURSOR)).toBe("started");
    expect(selectNodeByAbsPath).toHaveBeenCalledWith("/root/b.kif", { forceReopen: true });
    expect(applyCursor).not.toHaveBeenCalled();
  });

  test("同じ棋譜が盤に載っていれば、その場で局面へ当てて started", () => {
    stub.selectedNode = { path: "/root/a.kif", isDirectory: false };
    stub.loadedAbsPath = "/root/a.kif";
    stub.hasKifu = true;

    const { result } = renderHook(() => usePositionHitNavigation());

    expect(result.current.startNavigationToHit("/root/a.kif", CURSOR)).toBe("started");
    expect(selectNodeByAbsPath).not.toHaveBeenCalled();
    expect(applyCursor).toHaveBeenCalledTimes(1);
  });

  test("選んであっても盤にまだ載っていなければ、その場では当てない", () => {
    stub.selectedNode = { path: "/root/b.kif", isDirectory: false };
    stub.loadedAbsPath = "/root/a.kif";
    stub.hasKifu = true;
    selectNodeByAbsPath.mockReturnValue(true);

    const { result } = renderHook(() => usePositionHitNavigation());

    expect(result.current.startNavigationToHit("/root/b.kif", CURSOR)).toBe("started");
    expect(applyCursor).not.toHaveBeenCalled();
  });

  test("要求した棋譜が読み終わったら当たる", () => {
    selectNodeByAbsPath.mockReturnValue(true);

    const { result, rerender } = renderHook(() => usePositionHitNavigation());
    result.current.startNavigationToHit("/root/b.kif", CURSOR);

    stub.selectedNode = { path: "/root/b.kif", isDirectory: false };
    stub.loadedAbsPath = "/root/b.kif";
    stub.hasKifu = true;
    rerender();

    expect(applyCursor).toHaveBeenCalledTimes(1);
  });

  test("別の棋譜を選んだら要求は流れ、あとでその棋譜が読めても当たらない", () => {
    selectNodeByAbsPath.mockReturnValue(true);

    const { result, rerender } = renderHook(() => usePositionHitNavigation());
    result.current.startNavigationToHit("/root/b.kif", CURSOR);

    stub.selectedNode = { path: "/root/c.kif", isDirectory: false };
    rerender();

    stub.selectedNode = { path: "/root/b.kif", isDirectory: false };
    stub.loadedAbsPath = "/root/b.kif";
    stub.hasKifu = true;
    rerender();

    expect(applyCursor).not.toHaveBeenCalled();
  });

  test("その棋譜を読めなかったら要求は流れる", () => {
    selectNodeByAbsPath.mockReturnValue(true);

    const { result, rerender } = renderHook(() => usePositionHitNavigation());
    result.current.startNavigationToHit("/root/b.kif", CURSOR);

    stub.selectedNode = { path: "/root/b.kif", isDirectory: false };
    stub.kifuError = { path: "/root/b.kif" };
    rerender();

    stub.kifuError = null;
    stub.loadedAbsPath = "/root/b.kif";
    stub.hasKifu = true;
    rerender();

    expect(applyCursor).not.toHaveBeenCalled();
  });

  test("盤に載せられなかったら要求は流れる", () => {
    selectNodeByAbsPath.mockReturnValue(true);

    const { result, rerender } = renderHook(() => usePositionHitNavigation());
    result.current.startNavigationToHit("/root/b.kif", CURSOR);

    stub.selectedNode = { path: "/root/b.kif", isDirectory: false };
    stub.loadFailedAbsPath = "/root/b.kif";
    stub.loadFailedSeq = 1;
    rerender();

    stub.loadFailedAbsPath = null;
    stub.loadedAbsPath = "/root/b.kif";
    stub.hasKifu = true;
    rerender();

    expect(applyCursor).not.toHaveBeenCalled();
  });

  test("まだ載っていないだけなら要求は生きている", () => {
    selectNodeByAbsPath.mockReturnValue(true);

    const { result, rerender } = renderHook(() => usePositionHitNavigation());
    result.current.startNavigationToHit("/root/b.kif", CURSOR);

    stub.selectedNode = { path: "/root/b.kif", isDirectory: false };
    stub.loadedAbsPath = "/root/a.kif";
    stub.hasKifu = true;
    rerender();

    stub.loadedAbsPath = "/root/b.kif";
    rerender();

    expect(applyCursor).toHaveBeenCalledTimes(1);
  });

  test("前の失敗のフラグが残っていても、新しい要求は捨てない", () => {
    selectNodeByAbsPath.mockReturnValue(true);
    stub.loadFailedAbsPath = "/root/b.kif";
    stub.loadFailedSeq = 1;

    const { result, rerender } = renderHook(() => usePositionHitNavigation());
    result.current.startNavigationToHit("/root/b.kif", CURSOR);

    stub.selectedNode = { path: "/root/b.kif", isDirectory: false };
    rerender();

    stub.loadFailedAbsPath = null;
    stub.loadedAbsPath = "/root/b.kif";
    stub.hasKifu = true;
    rerender();

    expect(applyCursor).toHaveBeenCalledTimes(1);
  });

  test("ツリーそのものが無ければ tree-unavailable。ツリーは引かない", () => {
    stub.fileTree = null;

    const { result } = renderHook(() => usePositionHitNavigation());

    expect(result.current.startNavigationToHit("/root/b.kif", CURSOR)).toBe("tree-unavailable");
    expect(selectNodeByAbsPath).not.toHaveBeenCalled();
  });
});
