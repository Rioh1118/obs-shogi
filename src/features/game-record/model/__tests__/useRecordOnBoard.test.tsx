// @vitest-environment happy-dom
import { cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";

/** 「別の棋譜の対局」の判定。駒台の脇の時計と対局のタブがこれだけを読む */

const state = vi.hoisted(() => ({
  record: null as { absPath: string | null; holding: boolean } | null,
  loaded: null as string | null,
  select: vi.fn(),
}));

vi.mock("@/features/game-record/model/useGameRecord", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("@/features/game-record/model/useGameRecord")>();
  const mocked = {
    ...actual,
    useGameRecord: (() => ({ record: state.record })) as unknown as typeof actual.useGameRecord,
  };
  return mocked satisfies typeof import("@/features/game-record/model/useGameRecord");
});

vi.mock("@/entities/game", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/entities/game")>();
  const mocked = { ...actual, useLoadedKifuPath: () => state.loaded };
  return mocked satisfies typeof import("@/entities/game");
});

vi.mock("@/entities/file-tree", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/entities/file-tree")>();
  const mocked = {
    ...actual,
    useFileTree: (() => ({
      selectNodeByAbsPath: state.select,
    })) as unknown as typeof actual.useFileTree,
  };
  return mocked satisfies typeof import("@/entities/file-tree");
});

const { useRecordOnBoard } = await import("@/features/game-record/model/useRecordOnBoard");

beforeEach(() => {
  state.record = null;
  state.loaded = null;
  state.select.mockReset();
});

afterEach(() => cleanup());

test("対局中に盤が別の棋譜を開いていれば真。押すと記録先を開く", () => {
  state.record = { absPath: "/ws/r.kif", holding: true };
  state.loaded = "/ws/other.kif";
  const { result } = renderHook(() => useRecordOnBoard());

  expect(result.current.elsewhere).toBe(true);
  result.current.openRecord();
  expect(state.select).toHaveBeenCalledWith("/ws/r.kif", { forceReopen: false });
});

test("盤が記録先を開いていれば偽", () => {
  state.record = { absPath: "/ws/r.kif", holding: true };
  state.loaded = "/ws/r.kif";
  expect(renderHook(() => useRecordOnBoard()).result.current.elsewhere).toBe(false);
});

/** 終局して記録先を盤へ返した後に「書き続けます」と言わない */
test("書き手が記録先を手放した後は偽", () => {
  state.record = { absPath: "/ws/r.kif", holding: false };
  state.loaded = "/ws/other.kif";
  expect(renderHook(() => useRecordOnBoard()).result.current.elsewhere).toBe(false);
});
