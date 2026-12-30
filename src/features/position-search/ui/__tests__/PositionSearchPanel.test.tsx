// @vitest-environment happy-dom
import { StrictMode, useEffect } from "react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { adoptKeybindingsFile, forgetKeybindingsFile } from "@/entities/keybinding";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";

import type { PositionHit } from "@/entities/search";

beforeEach(() => {
  adoptKeybindingsFile({ stage: "missing" });
});
afterEach(() => {
  forgetKeybindingsFile();
});

const closeModal = vi.fn();
const startNavigationToHit = vi.fn();
const resolveHitAbsPath = vi.fn();

const SFEN_A = "lnsgkgsnl/9/ppppppppp/9/9/9/PPPPPPPPP/9/LNSGKGSNL b - 1";
const SFEN_B = "lnsgkgsnl/9/ppppppppp/9/9/9/PPPPPPPPP/9/LNSGKGSNL w - 2";

const urlParams: { modal: string; sfen: string | undefined } = {
  modal: "position-search",
  sfen: SFEN_A,
};

vi.mock("@/shared/lib/router/useURLParams", () => ({
  useURLParams: () => ({
    params: urlParams,
    closeModal,
    openModal: vi.fn(),
    updateParams: vi.fn(),
  }),
}));

const gameView: { pieces: object | null; currentSfen: string | null; trial: object | null } = {
  pieces: null,
  currentSfen: null,
  trial: null,
};
const gameState: { loadedAbsPath: string; cursor: object | null } = {
  loadedAbsPath: "/root/a.kif",
  cursor: null,
};

vi.mock("@/entities/game", () => ({
  useGame: () => ({
    state: gameState,
    view: gameView,
  }),
  useLoadedKifuPath: () => "/root/a.kif",
}));

vi.mock("@/entities/app-config", () => ({
  useAppConfig: () => ({ config: { root_dir: "/root" } }),
}));

const fileTree: { watchStatus: "watching" | "pending" | "lost" } = { watchStatus: "watching" };

vi.mock("@/entities/file-tree", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/entities/file-tree")>();
  return {
    ...actual,
    useFileTree: () => fileTree as unknown as ReturnType<typeof actual.useFileTree>,
  } satisfies typeof import("@/entities/file-tree");
});

const REQUEST_ID = 1;
const sessionFlags: { stale: boolean; error: string | null; searching: boolean } = {
  stale: false,
  error: null,
  searching: false,
};
const searchIndex: { current: Record<string, unknown> } = { current: { state: "Ready" } };
const searchPosition = vi.fn();
const cancelSearch = vi.fn();
const clearSearch = vi.fn();

vi.mock("@/entities/search/model/usePositionSearch", () => ({
  usePositionSearch: () => ({
    state: { index: searchIndex.current },
    searchPosition,
    cancelSearch,
    getSessionByRequestId: (rid: number | null) =>
      rid == null
        ? null
        : { isDone: !sessionFlags.searching, error: sessionFlags.error, stale: sessionFlags.stale },
    getHitsByRequestId: (rid: number | null) => (rid == null ? [] : hitsState.current),
    isSearchingRequest: (rid: number | null) => rid != null && sessionFlags.searching,
    resolveHitAbsPath,
    clearSearch,
  }),
}));

vi.mock("@/features/position-search/model/usePositionHitNavigation", () => ({
  usePositionHitNavigation: () => ({ startNavigationToHit }),
}));

const hitKeyCalls = vi.fn();
vi.mock("@/features/position-search/lib/hitKey", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/features/position-search/lib/hitKey")>();
  return {
    ...actual,
    hitKey: (hit: PositionHit) => {
      hitKeyCalls();
      return actual.hitKey(hit);
    },
  };
});

const seenActiveHits: (PositionHit | null)[] = [];
const seenPrefetch: (string | null)[] = [];
vi.mock("@/features/position-search/model/useContinuation", () => {
  const mocked = {
    useContinuation: (hit: PositionHit | null, _abs: string | null, prefetch: string | null) => {
      useEffect(() => {
        seenActiveHits.push(hit);
        seenPrefetch.push(prefetch);
      });
      return { status: "read" as const, moves: [] };
    },
  };
  return mocked satisfies typeof import("@/features/position-search/model/useContinuation");
});

const { default: PositionSearchPanel } =
  await import("@/features/position-search/ui/PositionSearchPanel");
const { useKeybindingReceiver } = await import("@/entities/keybinding");

function KeybindingReceiver() {
  useKeybindingReceiver();
  return null;
}

function hitAt(fileId: number, tesuu: number): PositionHit {
  return { occ: { fileId, gen: 1, nodeId: tesuu }, cursor: { tesuu, forkPointers: [] } };
}

const HITS = [hitAt(1, 20), hitAt(2, 30)];

const hitsState = { current: HITS };

const NOTICE = "この棋譜を開けません";
const NOTICE_NO_PATH = "この棋譜の場所が分かりません";

function pressEnter() {
  fireEvent.keyDown(screen.getByLabelText("局面検索"), { key: "Enter" });
}

async function renderWithHits() {
  const view = render(<PositionSearchPanel />);
  await screen.findByRole("listbox");
  return view;
}

beforeEach(() => {
  fileTree.watchStatus = "watching";
  render(<KeybindingReceiver />);
  closeModal.mockReset();
  startNavigationToHit.mockReset();
  searchPosition.mockReset();
  searchPosition.mockResolvedValue({ status: "started", requestId: REQUEST_ID });
  cancelSearch.mockReset();
  clearSearch.mockReset();
  resolveHitAbsPath.mockReset();
  resolveHitAbsPath.mockImplementation((hit: PositionHit) => `/root/${hit.occ.fileId}.kif`);
  hitsState.current = HITS;
  hitKeyCalls.mockReset();
  seenActiveHits.length = 0;
  seenPrefetch.length = 0;
  sessionFlags.stale = false;
  sessionFlags.error = null;
  sessionFlags.searching = false;
  searchIndex.current = { state: "Ready" };
  gameView.currentSfen = null;
  gameView.pieces = null;
  gameView.trial = null;
  gameState.cursor = null;
  urlParams.modal = "position-search";
  urlParams.sfen = SFEN_A;
});

afterEach(() => cleanup());

describe("PositionSearchPanel のヒットを開く", () => {
  test("移動できたら閉じる", async () => {
    startNavigationToHit.mockReturnValue("started");
    await renderWithHits();

    pressEnter();

    expect(startNavigationToHit).toHaveBeenCalledWith("/root/1.kif", HITS[0].cursor);
    expect(closeModal).toHaveBeenCalledWith({ skipReturn: true });
    expect(screen.queryByText(NOTICE)).toBeNull();
  });

  test("ツリーに無くて移動できなければ、閉じずにその場で断る", async () => {
    startNavigationToHit.mockReturnValue("not-in-tree");
    await renderWithHits();

    pressEnter();

    expect(closeModal).not.toHaveBeenCalled();
    expect(screen.getByRole("alert").textContent).toContain(NOTICE);
  });

  test("索引にパスが無いヒットは、閉じずに別の断りを出す（移動は試みない）", async () => {
    resolveHitAbsPath.mockReturnValue(null);
    await renderWithHits();

    pressEnter();

    expect(startNavigationToHit).not.toHaveBeenCalled();
    expect(closeModal).not.toHaveBeenCalled();
    const notice = screen.getByRole("alert");
    expect(notice.textContent).toContain(NOTICE_NO_PATH);
    expect(screen.queryByText(NOTICE)).toBeNull();
  });

  test("要求が立つまでヒットは1件も無く、Enter は何もしない", () => {
    render(<PositionSearchPanel />);

    pressEnter();

    expect(screen.queryByRole("listbox")).toBeNull();
    expect(startNavigationToHit).not.toHaveBeenCalled();
    expect(closeModal).not.toHaveBeenCalled();
  });

  test("チャンクが届いて並び替わっても、断りは押した行に付いたまま", async () => {
    startNavigationToHit.mockReturnValue("not-in-tree");
    const { rerender } = render(<PositionSearchPanel />);
    await screen.findByRole("listbox");

    pressEnter();
    expect(screen.getByRole("alert").textContent).toContain(NOTICE);

    hitsState.current = [hitAt(9, 5), ...HITS];
    rerender(<PositionSearchPanel />);

    expect(screen.getByRole("alert").textContent).toContain(NOTICE);
  });

  test("選んだ行が末尾へ動いても、追従は件数ぶんの鍵を組まない", async () => {
    const { rerender } = await renderWithHits();

    fireEvent.keyDown(screen.getByLabelText("局面検索"), { key: "ArrowDown" });
    hitKeyCalls.mockReset();

    hitsState.current = [...Array.from({ length: 500 }, (_, i) => hitAt(100 + i, i)), ...HITS];
    rerender(<PositionSearchPanel />);

    expect(hitKeyCalls.mock.calls.length).toBeLessThanOrEqual(8);
  });

  test("パネルを unmount するとき、進行中の検索を取り下げたうえで結果も捨てる", async () => {
    const { unmount } = await renderWithHits();

    unmount();

    expect(cancelSearch).toHaveBeenCalledWith(REQUEST_ID);
    expect(clearSearch).toHaveBeenCalledWith(REQUEST_ID);
  });

  test("rid が分かる前に unmount されても、解決した側が取り下げて捨てる", async () => {
    let settleLaunch!: (out: { status: "started"; requestId: number }) => void;
    searchPosition.mockImplementation(
      () => new Promise((resolve) => (settleLaunch = resolve as typeof settleLaunch)),
    );

    const { unmount } = render(<PositionSearchPanel />);
    unmount();

    await act(async () => {
      settleLaunch({ status: "started", requestId: REQUEST_ID });
    });

    expect(cancelSearch).toHaveBeenCalledWith(REQUEST_ID);
    expect(clearSearch).toHaveBeenCalledWith(REQUEST_ID);
  });

  test("並び替えで選択行の添字が動いても、途中で別の行が選ばれない", async () => {
    resolveHitAbsPath.mockImplementation((hit: PositionHit) =>
      hit.occ.fileId === 99 ? "/root/a.kif" : `/root/${hit.occ.fileId}.kif`,
    );

    const { rerender } = await renderWithHits();

    fireEvent.keyDown(screen.getByLabelText("局面検索"), { key: "ArrowDown" });
    seenActiveHits.length = 0;

    const sameFileHit = hitAt(99, 7);
    hitsState.current = [...HITS, sameFileHit];
    rerender(<PositionSearchPanel />);

    expect(seenActiveHits.every((h) => h === HITS[1])).toBe(true);
    expect(seenActiveHits.length).toBeGreaterThan(0);
  });

  test("捨てた起動が解決しても、走っている起動は「検索しています」のまま", async () => {
    const settlers: ((out: { status: "started"; requestId: number }) => void)[] = [];
    searchPosition.mockImplementation(
      () => new Promise((resolve) => settlers.push(resolve as (typeof settlers)[number])),
    );

    const { rerender } = render(<PositionSearchPanel />);
    urlParams.sfen = SFEN_B;
    rerender(<PositionSearchPanel />);
    expect(settlers).toHaveLength(2);

    await act(async () => {
      settlers[0]({ status: "started", requestId: 41 });
    });

    expect(screen.getByText("検索しています")).toBeTruthy();
  });

  test("捨てた起動が失敗しても、走っている起動にエラーは出ない", async () => {
    const rejecters: ((e: Error) => void)[] = [];
    searchPosition.mockImplementation(
      () => new Promise((_resolve, reject) => rejecters.push(reject as (typeof rejecters)[number])),
    );

    const { rerender } = render(<PositionSearchPanel />);
    urlParams.sfen = SFEN_B;
    rerender(<PositionSearchPanel />);

    await act(async () => {
      rejecters[0](new Error("search app handle not ready"));
    });

    expect(screen.getByLabelText("局面検索").textContent).not.toContain(
      "search app handle not ready",
    );
  });

  test("受け付けられなかった検索は、rid を採用せず撃ち直せる状態に戻る", async () => {
    searchPosition.mockReset();
    searchPosition.mockResolvedValueOnce({ status: "superseded" });
    searchPosition.mockResolvedValue({ status: "started", requestId: REQUEST_ID });

    const { rerender } = render(<PositionSearchPanel />);
    await act(async () => {});

    expect(screen.queryByText("この局面がある棋譜はありません")).toBeNull();

    rerender(<PositionSearchPanel />);
    await screen.findByRole("listbox");
    expect(searchPosition).toHaveBeenCalledTimes(2);
  });

  test("unmount して張り直されても、「検索しています」で固まらない", async () => {
    const settlers: ((out: { status: "started"; requestId: number }) => void)[] = [];
    searchPosition.mockImplementation(
      () => new Promise((resolve) => settlers.push(resolve as (typeof settlers)[number])),
    );

    render(
      <StrictMode>
        <PositionSearchPanel />
      </StrictMode>,
    );

    await act(async () => {
      settlers[0]({ status: "started", requestId: 41 });
    });

    expect(searchPosition.mock.calls.length).toBeGreaterThan(1);
  });

  test("別のヒットを選び直したら断りは引っ込む", async () => {
    startNavigationToHit.mockReturnValue("not-in-tree");
    await renderWithHits();

    pressEnter();
    expect(screen.getByRole("alert").textContent).toContain(NOTICE);

    fireEvent.keyDown(screen.getByLabelText("局面検索"), { key: "ArrowDown" });

    expect(screen.queryByText(NOTICE)).toBeNull();
  });
});

describe("PositionSearchPanel の検索の状態と後始末", () => {
  const panel = () => screen.getByLabelText("局面検索");

  test("起動が解決するまでは「検索しています」、届いた後は件数を表示する", async () => {
    let settleLaunch!: (out: { status: "started"; requestId: number }) => void;
    searchPosition.mockImplementation(
      () => new Promise((resolve) => (settleLaunch = resolve as typeof settleLaunch)),
    );

    render(<PositionSearchPanel />);
    expect(screen.getByText("検索しています")).toBeTruthy();
    expect(screen.getByRole<HTMLButtonElement>("button", { name: "開く" }).disabled).toBe(true);

    await act(async () => {
      settleLaunch({ status: "started", requestId: REQUEST_ID });
    });

    expect(screen.queryByText("検索しています")).toBeNull();
    expect(screen.getByText(`${HITS.length}件`)).toBeTruthy();
    expect(screen.getByRole<HTMLButtonElement>("button", { name: "開く" }).disabled).toBe(false);
  });

  test("起動が失敗したら、理由と、もう一度検索する操作を表示する", async () => {
    searchPosition.mockRejectedValueOnce(new Error("索引が無い"));
    vi.spyOn(console, "error").mockImplementation(() => {});

    render(<PositionSearchPanel />);
    await act(async () => {});

    expect(screen.getByText("検索できませんでした")).toBeTruthy();
    expect(screen.getByText("索引が無い")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "もう一度検索" }));
    await screen.findByRole("listbox");

    expect(searchPosition).toHaveBeenCalledTimes(2);
    expect(searchPosition).toHaveBeenLastCalledWith(expect.objectContaining({ sfen: SFEN_A }));
    expect(screen.queryByText("検索できませんでした")).toBeNull();
  });

  test("検索する局面がない場合は、検索しないで、ないことを表示する", async () => {
    urlParams.sfen = undefined;

    render(<PositionSearchPanel />);
    await act(async () => {});

    expect(searchPosition).not.toHaveBeenCalled();
    expect(screen.getByText("検索する局面がありません")).toBeTruthy();
  });

  test("局面を渡されたら局面と区切りの大きさを添えて検索する", async () => {
    await renderWithHits();

    expect(searchPosition).toHaveBeenCalledWith({
      sfen: SFEN_A,
      chunkSize: 300,
    });
  });

  test("局面が変わったら前の検索を取り下げて捨て、断りも消す", async () => {
    startNavigationToHit.mockReturnValue("not-in-tree");
    const { rerender } = await renderWithHits();
    pressEnter();
    expect(screen.getByRole("alert").textContent).toContain(NOTICE);

    searchPosition.mockResolvedValue({ status: "started", requestId: REQUEST_ID + 1 });
    urlParams.sfen = SFEN_B;
    rerender(<PositionSearchPanel />);
    await screen.findByRole("listbox");

    expect(cancelSearch).toHaveBeenCalledWith(REQUEST_ID);
    expect(clearSearch).toHaveBeenCalledWith(REQUEST_ID);
    expect(searchPosition).toHaveBeenLastCalledWith(expect.objectContaining({ sfen: SFEN_B }));
    expect(screen.queryByRole("alert")).toBeNull();
  });

  test("閉じたら取り下げて捨て、開き直すと断りの無い状態から検索し直す", async () => {
    startNavigationToHit.mockReturnValue("not-in-tree");
    const { rerender } = await renderWithHits();
    fireEvent.keyDown(screen.getByLabelText("局面検索"), { key: "j", code: "KeyJ" });
    pressEnter();
    expect(screen.getByRole("alert").textContent).toContain(NOTICE);

    urlParams.modal = "";
    rerender(<PositionSearchPanel />);

    expect(screen.queryByRole("listbox")).toBeNull();
    expect(cancelSearch).toHaveBeenCalledWith(REQUEST_ID);
    expect(clearSearch).toHaveBeenCalledWith(REQUEST_ID);

    urlParams.modal = "position-search";
    rerender(<PositionSearchPanel />);
    await screen.findByRole("listbox");

    expect(searchPosition).toHaveBeenCalledTimes(2);
    expect(screen.queryByRole("alert")).toBeNull();
    startNavigationToHit.mockReturnValue("started");
    pressEnter();
    expect(startNavigationToHit).toHaveBeenLastCalledWith("/root/1.kif", HITS[0].cursor);
  });

  test("j と k、↓ と ↑ で選択が動き、端では止まる", async () => {
    startNavigationToHit.mockReturnValue("started");
    await renderWithHits();
    const section = screen.getByLabelText("局面検索");

    fireEvent.keyDown(section, { key: "j", code: "KeyJ" });
    pressEnter();
    expect(startNavigationToHit).toHaveBeenLastCalledWith("/root/2.kif", HITS[1].cursor);
    fireEvent.keyDown(section, { key: "ArrowDown" });
    pressEnter();
    expect(startNavigationToHit).toHaveBeenLastCalledWith("/root/2.kif", HITS[1].cursor);

    fireEvent.keyDown(section, { key: "k", code: "KeyK" });
    pressEnter();
    expect(startNavigationToHit).toHaveBeenLastCalledWith("/root/1.kif", HITS[0].cursor);
    fireEvent.keyDown(section, { key: "ArrowDown" });
    fireEvent.keyDown(section, { key: "ArrowUp" });
    pressEnter();
    expect(startNavigationToHit).toHaveBeenLastCalledWith("/root/1.kif", HITS[0].cursor);
  });

  test("題の横に、検索した局面の名前を表示する", async () => {
    await renderWithHits();
    expect(screen.getByText("課題局面")).toBeTruthy();
    cleanup();

    urlParams.sfen = undefined;
    gameView.currentSfen = SFEN_B;
    gameState.cursor = { tesuu: 24, tesuuPointer: "24,[]" };
    await renderWithHits();
    expect(screen.getByText("24手目の局面")).toBeTruthy();
    cleanup();

    gameState.cursor = null;
    await renderWithHits();
    expect(screen.getByText("開始局面")).toBeTruthy();
  });

  test("盤の局面が変わっても検索し直さないで、「今の局面で検索」で検索し直す", async () => {
    urlParams.sfen = undefined;
    gameView.currentSfen = SFEN_A;
    const { rerender } = await renderWithHits();
    expect(screen.queryByText("盤の局面が変わりました")).toBeNull();

    gameView.currentSfen = SFEN_B;
    rerender(<PositionSearchPanel />);
    await act(async () => {});

    expect(searchPosition).toHaveBeenCalledTimes(1);
    expect(screen.getByText("盤の局面が変わりました")).toBeTruthy();
    expect(screen.getByRole("listbox")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "今の局面で検索" }));
    await screen.findByRole("listbox");

    expect(searchPosition).toHaveBeenLastCalledWith(expect.objectContaining({ sfen: SFEN_B }));
    expect(screen.queryByText("盤の局面が変わりました")).toBeNull();
  });

  test("盤の局面を元に戻したら、局面が変わったことを表示しない", async () => {
    urlParams.sfen = undefined;
    gameView.currentSfen = SFEN_A;
    const { rerender } = await renderWithHits();
    gameView.currentSfen = SFEN_B;
    rerender(<PositionSearchPanel />);
    gameView.currentSfen = SFEN_A;
    rerender(<PositionSearchPanel />);

    expect(screen.queryByText("盤の局面が変わりました")).toBeNull();
    expect(searchPosition).toHaveBeenCalledTimes(1);
  });

  test("局面を指定して開いた場合は、盤の局面が変わったことを表示しない", async () => {
    gameView.currentSfen = SFEN_A;
    const { rerender } = await renderWithHits();
    gameView.currentSfen = SFEN_B;
    rerender(<PositionSearchPanel />);

    expect(screen.queryByText("盤の局面が変わりました")).toBeNull();
  });

  test("「開く」と、「閉じる」と、Escape", async () => {
    startNavigationToHit.mockReturnValue("started");
    await renderWithHits();

    fireEvent.click(screen.getByRole("button", { name: "開く" }));
    expect(startNavigationToHit).toHaveBeenCalledExactlyOnceWith("/root/1.kif", HITS[0].cursor);
    expect(closeModal).toHaveBeenLastCalledWith({ skipReturn: true });

    closeModal.mockClear();
    fireEvent.click(screen.getByRole("button", { name: "閉じる" }));
    expect(closeModal).toHaveBeenCalledExactlyOnceWith();

    closeModal.mockClear();
    fireEvent.keyDown(document.body, { key: "Escape" });
    expect(closeModal).toHaveBeenCalledExactlyOnceWith();
  });

  test("「閉じる」にフォーカスがある場合の Enter では、棋譜を開かない", async () => {
    await renderWithHits();

    const close = screen.getByRole("button", { name: "閉じる" });
    expect(fireEvent.keyDown(close, { key: "Enter" })).toBe(true);

    expect(startNavigationToHit).not.toHaveBeenCalled();
  });

  test("閉じた後に unmount されても、同じ検索を2度は取り下げない", async () => {
    const { rerender, unmount } = await renderWithHits();

    urlParams.modal = "";
    rerender(<PositionSearchPanel />);
    unmount();

    expect(cancelSearch).toHaveBeenCalledTimes(1);
    expect(clearSearch).toHaveBeenCalledTimes(1);
  });

  test("検索した後に局面が無くなったら、検索を立て直さない", async () => {
    const { rerender } = await renderWithHits();
    expect(searchPosition).toHaveBeenCalledTimes(1);

    urlParams.sfen = undefined;
    rerender(<PositionSearchPanel />);
    await act(async () => {});

    expect(searchPosition).toHaveBeenCalledTimes(1);
  });

  test("局面を渡されたら、盤の現在局面より渡された局面を検索する", async () => {
    gameView.currentSfen = SFEN_B;
    await renderWithHits();

    expect(searchPosition).toHaveBeenCalledWith(expect.objectContaining({ sfen: SFEN_A }));
  });

  test("局面を渡されなければ、盤の現在局面を検索する", async () => {
    urlParams.sfen = undefined;
    gameView.currentSfen = SFEN_B;
    await renderWithHits();

    expect(searchPosition).toHaveBeenCalledWith(expect.objectContaining({ sfen: SFEN_B }));
  });

  test("検討盤を表示している間は、検討盤の局面を検索する（trial-board.md の AC-T3）", async () => {
    urlParams.sfen = undefined;
    gameView.currentSfen = SFEN_B;
    gameState.cursor = { tesuu: 24, tesuuPointer: "24,[]" };
    gameView.trial = { rows: [], selected: 0 };
    await renderWithHits();

    expect(screen.getByText("検討盤の局面")).toBeTruthy();
    expect(searchPosition).toHaveBeenCalledWith(expect.objectContaining({ sfen: SFEN_B }));
  });

  test("検索の途中で索引が更新されたら、件数が変わる場合があることを表示する", async () => {
    sessionFlags.stale = true;
    await renderWithHits();

    expect(panel().textContent).toContain("検索している間に、索引が更新されました。");
  });

  test("監視が外の変化を拾えていなければ、そのことを表示する", async () => {
    fileTree.watchStatus = "lost";
    await renderWithHits();

    expect(panel().textContent).toContain("アプリの外での変更を、自動で反映できていません。");
  });

  test("索引の語があっても、監視の語を隠さず並べる", async () => {
    searchIndex.current = { state: "Ready", scanFailed: true };
    fileTree.watchStatus = "lost";
    await renderWithHits();

    expect(panel().textContent).toContain(
      "索引を更新できていないので、最近追加した棋譜は検索できません。",
    );
    expect(panel().textContent).toContain("アプリの外での変更を、自動で反映できていません。");
  });

  test("監視を作っている最中は、拾えていないと言わない", async () => {
    fileTree.watchStatus = "pending";
    await renderWithHits();

    expect(panel().textContent).not.toContain("アプリの外での変更を、自動で反映できていません。");
  });

  test("選んだ行の実体が届き直して見失ったら、先頭の行を開く", async () => {
    startNavigationToHit.mockReturnValue("started");
    const { rerender } = await renderWithHits();
    fireEvent.keyDown(screen.getByLabelText("局面検索"), { key: "ArrowDown" });

    hitsState.current = HITS.map((h) => ({ ...h }));
    rerender(<PositionSearchPanel />);
    pressEnter();

    expect(startNavigationToHit).toHaveBeenLastCalledWith("/root/1.kif", HITS[0].cursor);
  });

  test("先読みするのは直前に動いた向きの次の行", async () => {
    hitsState.current = [hitAt(1, 20), hitAt(2, 30), hitAt(3, 40)];
    await renderWithHits();
    const section = screen.getByLabelText("局面検索");

    expect(seenPrefetch[seenPrefetch.length - 1]).toBe("/root/2.kif");

    fireEvent.keyDown(section, { key: "ArrowDown" });
    fireEvent.keyDown(section, { key: "ArrowDown" });
    fireEvent.keyDown(section, { key: "ArrowUp" });

    expect(seenPrefetch[seenPrefetch.length - 1]).toBe("/root/1.kif");
  });

  test("ツリーをまだ読めていなければ、警告の tier で断る", async () => {
    startNavigationToHit.mockReturnValue("tree-unavailable");
    const { container } = await renderWithHits();

    pressEnter();

    expect(closeModal).not.toHaveBeenCalled();
    expect(screen.getByText("ワークスペースの一覧をまだ読み込めていません")).toBeTruthy();
    expect(container.querySelector(".notice--warning")).not.toBeNull();
  });

  test("端で止まったときは、先読みの向きを変えない", async () => {
    hitsState.current = [hitAt(1, 20), hitAt(2, 30), hitAt(3, 40)];
    await renderWithHits();
    const section = screen.getByLabelText("局面検索");

    fireEvent.keyDown(section, { key: "ArrowDown" });
    fireEvent.keyDown(section, { key: "ArrowDown" });
    fireEvent.keyDown(section, { key: "ArrowDown" });

    expect(seenPrefetch[seenPrefetch.length - 1]).toBeNull();
  });

  test("ヒットが届いている間も、終わるまでは「検索しています」を表示する", async () => {
    sessionFlags.searching = true;
    await renderWithHits();

    expect(screen.getByText("検索しています")).toBeTruthy();
    expect(screen.getByText(`${HITS.length}件`)).toBeTruthy();
  });

  test("検索が途中で失敗したら、届いたヒットを残して、理由を表示する", async () => {
    sessionFlags.error = "索引を読めない";
    await renderWithHits();

    expect(
      screen.getByText(
        "検索が途中で失敗しました。全部の棋譜を検索できていません（索引を読めない）。",
      ),
    ).toBeTruthy();
    expect(screen.getByRole("button", { name: "もう一度検索" })).toBeTruthy();
  });

  test("検索している間に索引が更新されて0件の場合は、件数が変わる場合があることを、1回だけ表示する", async () => {
    hitsState.current = [];
    sessionFlags.stale = true;
    render(<PositionSearchPanel />);

    expect(await screen.findByText("この局面がある棋譜はありません")).toBeTruthy();
    expect(screen.getAllByText(/件数が変わる場合があります/)).toHaveLength(1);
  });

  test("盤の局面がなくなっても、結果と選択を保つ", async () => {
    startNavigationToHit.mockReturnValue("started");
    urlParams.sfen = undefined;
    gameView.currentSfen = SFEN_A;
    const { rerender } = await renderWithHits();
    fireEvent.keyDown(screen.getByLabelText("局面検索"), { key: "ArrowDown" });

    gameView.currentSfen = null;
    rerender(<PositionSearchPanel />);
    await act(async () => {});

    expect(searchPosition).toHaveBeenCalledTimes(1);
    expect(screen.queryByText("盤の局面が変わりました")).toBeNull();
    pressEnter();
    expect(startNavigationToHit).toHaveBeenLastCalledWith("/root/2.kif", HITS[1].cursor);
  });

  test("指定した局面の検索から盤の局面の検索に切り替えると、その時点の盤の局面を検索する", async () => {
    gameView.currentSfen = SFEN_A;
    const { rerender } = await renderWithHits();

    gameView.currentSfen = SFEN_B;
    rerender(<PositionSearchPanel />);
    urlParams.sfen = undefined;
    rerender(<PositionSearchPanel />);
    await screen.findByRole("listbox");

    expect(searchPosition).toHaveBeenLastCalledWith(expect.objectContaining({ sfen: SFEN_B }));
    expect(screen.queryByText("盤の局面が変わりました")).toBeNull();
  });

  test("「今の局面で検索」は、前の検索を取り消して、選択と、開けなかった理由を消す", async () => {
    startNavigationToHit.mockReturnValue("not-in-tree");
    urlParams.sfen = undefined;
    gameView.currentSfen = SFEN_A;
    const { rerender } = await renderWithHits();
    fireEvent.keyDown(screen.getByLabelText("局面検索"), { key: "ArrowDown" });
    pressEnter();
    expect(screen.getByRole("alert").textContent).toContain(NOTICE);

    gameView.currentSfen = SFEN_B;
    rerender(<PositionSearchPanel />);
    fireEvent.click(screen.getByRole("button", { name: "今の局面で検索" }));
    await screen.findByRole("listbox");

    expect(cancelSearch).toHaveBeenCalledExactlyOnceWith(REQUEST_ID);
    expect(clearSearch).toHaveBeenCalledExactlyOnceWith(REQUEST_ID);
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.getAllByRole("option")[0].getAttribute("aria-selected")).toBe("true");
    expect(document.activeElement).toBe(screen.getAllByRole("option")[0]);
  });

  test("局面が変わって検索し直している途中で閉じても、前の検索を2度は取り下げない", async () => {
    const { rerender, unmount } = await renderWithHits();
    searchPosition.mockReturnValue(new Promise(() => {}));
    urlParams.sfen = SFEN_B;
    rerender(<PositionSearchPanel />);
    unmount();

    expect(cancelSearch).toHaveBeenCalledTimes(1);
  });

  test("修飾キーを足した Enter と ↓ は扱わない", async () => {
    await renderWithHits();
    const section = screen.getByLabelText("局面検索");

    expect(fireEvent.keyDown(section, { key: "ArrowDown", shiftKey: true })).toBe(true);
    fireEvent.keyDown(section, { key: "Enter", ctrlKey: true });

    expect(startNavigationToHit).not.toHaveBeenCalled();
    expect(seenActiveHits[seenActiveHits.length - 1]).toBe(HITS[0]);
  });

  test("閉じている間に局面が変わっても、無くなっても、検索しない", async () => {
    urlParams.modal = "";
    urlParams.sfen = undefined;
    gameView.currentSfen = SFEN_A;
    const { rerender } = render(<PositionSearchPanel />);
    for (const sfen of [SFEN_B, null]) {
      gameView.currentSfen = sfen;
      rerender(<PositionSearchPanel />);
      await act(async () => {});
    }

    expect(searchPosition).not.toHaveBeenCalled();
  });

  test("局面が無いうちに開いても、局面が届いたら検索を始める", async () => {
    urlParams.sfen = undefined;
    const { rerender } = render(<PositionSearchPanel />);
    await act(async () => {});
    expect(searchPosition).not.toHaveBeenCalled();

    gameView.currentSfen = SFEN_B;
    rerender(<PositionSearchPanel />);
    await screen.findByRole("listbox");

    expect(searchPosition).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ sfen: SFEN_B }),
    );
  });

  test("0件のまま終わったら、0件の文を表示する", async () => {
    sessionFlags.searching = true;
    hitsState.current = [];
    const { rerender } = render(<PositionSearchPanel />);
    await act(async () => {});
    expect(screen.getByText("検索しています")).toBeTruthy();

    sessionFlags.searching = false;
    rerender(<PositionSearchPanel />);

    expect(screen.queryByText("検索しています")).toBeNull();
    expect(screen.getByText("この局面がある棋譜はありません")).toBeTruthy();
  });

  test("検索中に届いたヒットの選択を、検索が終わっても保つ", async () => {
    sessionFlags.searching = true;
    hitsState.current = [];
    const { rerender } = render(<PositionSearchPanel />);
    await act(async () => {});
    hitsState.current = HITS;
    rerender(<PositionSearchPanel />);
    expect(screen.getByText("検索しています")).toBeTruthy();
    fireEvent.keyDown(screen.getByLabelText("局面検索"), { key: "ArrowDown" });

    sessionFlags.searching = false;
    rerender(<PositionSearchPanel />);

    expect(screen.queryByText("検索しています")).toBeNull();
    expect(seenActiveHits[seenActiveHits.length - 1]).toBe(HITS[1]);
  });

  test("検索中に局面が変わったら、前の検索を取り下げて、届いているヒットを捨てる", async () => {
    sessionFlags.searching = true;
    const { rerender } = await renderWithHits();

    searchPosition.mockReturnValue(new Promise(() => {}));
    urlParams.sfen = SFEN_B;
    rerender(<PositionSearchPanel />);

    expect(cancelSearch).toHaveBeenCalledWith(REQUEST_ID);
    expect(clearSearch).toHaveBeenCalledWith(REQUEST_ID);
    expect(screen.queryByRole("listbox")).toBeNull();
  });

  test("局面が変わったときに、前の結果の先頭の行を選択しない", async () => {
    const { rerender } = await renderWithHits();
    fireEvent.keyDown(screen.getByLabelText("局面検索"), { key: "ArrowDown" });
    seenActiveHits.length = 0;

    searchPosition.mockReturnValue(new Promise(() => {}));
    urlParams.sfen = SFEN_B;
    rerender(<PositionSearchPanel />);

    expect(new Set(seenActiveHits)).toEqual(new Set([null]));
  });
});
