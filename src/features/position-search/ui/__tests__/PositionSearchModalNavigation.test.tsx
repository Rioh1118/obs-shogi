// @vitest-environment happy-dom
import { afterEach, expect, test, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";

import type { PositionHit } from "@/entities/search";

const HIT: PositionHit = {
  occ: { fileId: 2, gen: 1, nodeId: 30 },
  cursor: { tesuu: 30, forkPointers: [] },
};
const SFEN = "lnsgkgsnl/9/ppppppppp/9/9/9/PPPPPPPPP/9/LNSGKGSNL b - 1";

const urlParams: { modal: string | undefined; sfen: string } = {
  modal: "position-search",
  sfen: SFEN,
};
const closeModal = vi.fn(() => {
  urlParams.modal = undefined;
});
vi.mock("@/shared/lib/router/useURLParams", () => {
  const mocked = {
    useURLParams: () =>
      ({ params: urlParams, closeModal }) as unknown as ReturnType<
        typeof import("@/shared/lib/router/useURLParams").useURLParams
      >,
  };
  return mocked satisfies typeof import("@/shared/lib/router/useURLParams");
});

const board = { loadedAbsPath: "/root/1.kif", selectedPath: "/root/1.kif" };
const applyCursor = vi.fn();
vi.mock("@/entities/game", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/entities/game")>();
  return {
    ...actual,
    useGame: () =>
      ({
        state: {
          loadedAbsPath: board.loadedAbsPath,
          loadFailedAbsPath: null,
          loadFailedSeq: 0,
          cursor: null,
        },
        view: { hasKifu: true, pieces: null, currentSfen: null, trial: null },
        applyCursor,
      }) as unknown as ReturnType<typeof actual.useGame>,
    useLoadedKifuPath: () => board.loadedAbsPath,
  } satisfies typeof import("@/entities/game");
});

vi.mock("@/entities/app-config", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/entities/app-config")>();
  return {
    ...actual,
    useAppConfig: () =>
      ({ config: { root_dir: "/root" } }) as unknown as ReturnType<typeof actual.useAppConfig>,
  } satisfies typeof import("@/entities/app-config");
});

vi.mock("@/entities/file-tree", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/entities/file-tree")>();
  return {
    ...actual,
    useFileTree: () =>
      ({
        fileTree: {},
        selectedNode: { path: board.selectedPath, isDirectory: false },
        selectNodeByAbsPath: (path: string) => {
          board.selectedPath = path;
          return true;
        },
        kifuError: null,
        watchStatus: "watching",
      }) as unknown as ReturnType<typeof actual.useFileTree>,
  } satisfies typeof import("@/entities/file-tree");
});

const search = {
  state: { index: { state: "Ready" } },
  searchPosition: vi.fn().mockResolvedValue({ status: "started", requestId: 1 }),
  cancelSearch: vi.fn(),
  clearSearch: vi.fn(),
  getSessionByRequestId: (rid: number | null) =>
    rid === null ? null : { isDone: true, error: null, stale: false },
  getHitsByRequestId: (rid: number | null) => (rid === null ? [] : [HIT]),
  isSearchingRequest: () => false,
  resolveHitAbsPath: () => "/root/2.kif",
};
vi.mock("@/entities/search/model/usePositionSearch", () => {
  const mocked = {
    usePositionSearch: () =>
      search as unknown as ReturnType<
        typeof import("@/entities/search/model/usePositionSearch").usePositionSearch
      >,
  };
  return mocked satisfies typeof import("@/entities/search/model/usePositionSearch");
});

vi.mock("@/entities/position/ui/PositionPreviewPane", () => {
  const mocked = { default: () => <></> };
  return mocked satisfies typeof import("@/entities/position/ui/PositionPreviewPane");
});
vi.mock("@/features/position-search/ui/PositionSearchContinuation", () => {
  const mocked = { default: () => <></> };
  return mocked satisfies typeof import("@/features/position-search/ui/PositionSearchContinuation");
});

const { default: PositionSearchModal } =
  await import("@/features/position-search/ui/PositionSearchModal");

afterEach(cleanup);

test("別の棋譜のヒットを開くと、モーダルを閉じた後に棋譜を読み込んでも、ヒットの局面に移動する", async () => {
  const { rerender } = render(<PositionSearchModal />);
  await screen.findByRole("listbox");
  fireEvent.keyDown(screen.getByRole("option"), { key: "Enter" });
  expect(closeModal).toHaveBeenCalled();

  rerender(<PositionSearchModal />);
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(applyCursor).not.toHaveBeenCalled();

  board.loadedAbsPath = "/root/2.kif";
  rerender(<PositionSearchModal />);

  expect(applyCursor).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ tesuu: 30 }));
});
