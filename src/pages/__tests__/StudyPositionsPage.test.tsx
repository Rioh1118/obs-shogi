// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { adoptKeybindingsFile, forgetKeybindingsFile } from "@/entities/keybinding";
import type { PositionHit } from "@/entities/search";
import type { StudyPosition } from "@/entities/study-positions/model/types";

const SFEN_A = "lnsgkgsnl/1r5b1/ppppppppp/9/9/9/PPPPPPPPP/1B5R1/LNSGKGSNL b - 1";
const SFEN_B = "lnsgkgsnl/1r5b1/ppppppppp/9/9/2P6/PP1PPPPPP/1B5R1/LNSGKGSNL w - 2";

const closeModal = vi.fn();
vi.mock(
  "@/shared/lib/router/useURLParams",
  () =>
    ({
      useURLParams: () =>
        ({
          params: { modal: "study-positions" },
          closeModal,
          openModal: vi.fn(),
        }) as unknown as ReturnType<typeof import("@/shared/lib/router/useURLParams").useURLParams>,
    }) satisfies typeof import("@/shared/lib/router/useURLParams"),
);

const position = (id: string, sfen: string, updatedAt: string): StudyPosition => ({
  id,
  sfen,
  label: id,
  description: "",
  state: "inbox",
  tags: [],
  createdAt: updatedAt,
  updatedAt,
});

vi.mock("@/entities/study-positions/model/useStudyPositions", () => {
  const positions = [
    position("甲", SFEN_A, "2026-01-02T00:00:00Z"),
    position("乙", SFEN_B, "2026-01-01T00:00:00Z"),
  ];
  const mocked = {
    useStudyPositions: () =>
      ({ state: { positions, isLoaded: true, error: null } }) as unknown as ReturnType<
        typeof import("@/entities/study-positions/model/useStudyPositions").useStudyPositions
      >,
  };
  return mocked satisfies typeof import("@/entities/study-positions/model/useStudyPositions");
});

vi.mock("@/entities/app-config", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/entities/app-config")>();
  return {
    ...actual,
    useAppConfig: () =>
      ({ config: { root_dir: "/root" } }) as unknown as ReturnType<typeof actual.useAppConfig>,
  } satisfies typeof import("@/entities/app-config");
});

const session: { error: string | null } = { error: null };
let hits: PositionHit[] = [];
const searchPosition = vi.fn();
const cancelSearch = vi.fn();
const clearSearch = vi.fn();
vi.mock("@/entities/search/model/usePositionSearch", () => {
  const mocked = {
    usePositionSearch: () =>
      ({
        state: { index: { state: "Ready" } },
        searchPosition,
        cancelSearch,
        clearSearch,
        getSessionByRequestId: (id: number | null) =>
          id === null ? null : { isDone: true, error: session.error, stale: false },
        getHitsByRequestId: (id: number | null) => (id === null ? [] : hits),
        isSearchingRequest: () => false,
        resolveHitAbsPath: (hit: PositionHit) => `/root/研究/${hit.occ.fileId}.kif`,
      }) as unknown as ReturnType<
        typeof import("@/entities/search/model/usePositionSearch").usePositionSearch
      >,
  };
  return mocked satisfies typeof import("@/entities/search/model/usePositionSearch");
});

const startNavigationToHit = vi.fn();
vi.mock("@/features/position-search/model/usePositionHitNavigation", () => {
  const mocked = { usePositionHitNavigation: () => ({ startNavigationToHit }) };
  return mocked satisfies typeof import("@/features/position-search/model/usePositionHitNavigation");
});

const { default: StudyPositionsPage } = await import("@/pages/StudyPositionsPage");

const hitAt = (fileId: number, tesuu: number, forks = 0): PositionHit => ({
  occ: { fileId, gen: 1, nodeId: tesuu },
  cursor: {
    tesuu,
    forkPointers: Array.from({ length: forks }, (_, i) => ({ te: i, forkIndex: 0 })),
  },
});

const wait = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
const kifuList = () => screen.getByRole("region", { name: "この局面がある棋譜" });
const rows = () => [...kifuList().querySelectorAll(".kifu-hits__row")];
const down = () =>
  fireEvent.keyDown(screen.getByRole("region", { name: "課題局面" }), { key: "ArrowDown" });

beforeEach(() => {
  vi.useFakeTimers();
  adoptKeybindingsFile({ stage: "missing" });
  closeModal.mockReset();
  startNavigationToHit.mockReset();
  startNavigationToHit.mockReturnValue("started");
  searchPosition.mockReset();
  searchPosition.mockResolvedValue({ status: "started", requestId: 1 });
  session.error = null;
  hits = [hitAt(1, 24), hitAt(2, 26, 2)];
});
afterEach(() => {
  cleanup();
  forgetKeybindingsFile();
  vi.useRealTimers();
});

test("選んだ局面がある棋譜の、名前と手数と変化の数を出す", async () => {
  render(<StudyPositionsPage />);
  await wait(200);

  expect(searchPosition).toHaveBeenCalledWith(expect.objectContaining({ sfen: SFEN_A }));
  expect(rows().map((row) => row.textContent)).toEqual(["1.kif24手目", "2.kif26手目、変化2"]);
  expect(kifuList().querySelector(".kifu-hits__count")?.textContent).toBe("2件");
});

test("続けて選択を移している間は検索せず、止まった局面だけを検索する", async () => {
  render(<StudyPositionsPage />);
  await wait(100);
  down();
  await wait(100);
  expect(searchPosition).not.toHaveBeenCalled();

  await wait(100);
  expect(searchPosition.mock.calls.map(([query]) => query.sfen)).toEqual([SFEN_B]);
});

test("選択を移した直後に、前の局面の棋譜を残さない", async () => {
  render(<StudyPositionsPage />);
  await wait(200);
  expect(rows()).toHaveLength(2);

  down();
  expect(rows()).toHaveLength(0);
});

test("5件までを出し、「すべて表示」で残りも出す", async () => {
  hits = Array.from({ length: 7 }, (_, i) => hitAt(i + 1, 24));
  render(<StudyPositionsPage />);
  await wait(200);
  expect(rows()).toHaveLength(5);
  expect(kifuList().querySelector(".kifu-hits__count")?.textContent).toBe("7件");

  fireEvent.click(screen.getByRole("button", { name: "すべて表示" }));
  expect(screen.queryByRole("button", { name: "すべて表示" })).toBeNull();
  expect(kifuList().querySelector(".kifu-hits__all")).toBeTruthy();
});

test("棋譜を押すと、その局面に移動して、作業画面に戻る", async () => {
  render(<StudyPositionsPage />);
  await wait(200);
  fireEvent.click(rows()[1]);

  expect(startNavigationToHit).toHaveBeenCalledExactlyOnceWith("/root/研究/2.kif", hits[1].cursor);
  expect(closeModal).toHaveBeenCalledTimes(1);
});

test("開けない棋譜を押したら、理由を出し、画面を閉じない", async () => {
  startNavigationToHit.mockReturnValue("not-in-tree");
  render(<StudyPositionsPage />);
  await wait(200);
  fireEvent.click(rows()[0]);

  expect(screen.getByText("この棋譜を開けません")).toBeTruthy();
  expect(closeModal).not.toHaveBeenCalled();
});

test("検索に失敗したら、もう一度検索できる", async () => {
  session.error = "索引を読めません";
  hits = [];
  render(<StudyPositionsPage />);
  await wait(200);

  expect(kifuList().textContent).toContain("索引を読めません");
  fireEvent.click(screen.getByRole("button", { name: "もう一度検索" }));
  await wait(0);
  expect(searchPosition).toHaveBeenCalledTimes(2);
});
