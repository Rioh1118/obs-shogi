// @vitest-environment happy-dom
import { StrictMode } from "react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { adoptKeybindingsFile, forgetKeybindingsFile } from "@/entities/keybinding";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";

import type { PositionHit } from "@/entities/search";

// 割り当てを読み終えるまでは受けない（受けない条件2）。ファイルが無いときと同じ、既定の割り当てで受ける
beforeEach(() => {
  adoptKeybindingsFile({ stage: "missing" });
});
afterEach(() => {
  forgetKeybindingsFile();
});

/**
 * 索引に在る棋譜がツリーに無いのは正常運転で起こる。**閉じてしまうと、盤は
 * 前の棋譜のままなのに「開いた」と読める**——復帰の案内も再試行も無いまま、
 * 利用者は違う棋譜を読み続けることになる。
 */

const closeModal = vi.fn();
const startNavigationToHit = vi.fn();
const resolveHitAbsPath = vi.fn();

const SFEN_A = "lnsgkgsnl/9/ppppppppp/9/9/9/PPPPPPPPP/9/LNSGKGSNL b - 1";
const SFEN_B = "lnsgkgsnl/9/ppppppppp/9/9/9/PPPPPPPPP/9/LNSGKGSNL w - 2";

/** 検索する局面をテストの側から差し替える。撃ち直しの経路はこれでしか作れない */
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

/** 盤の現在局面。`sfen=` が無いときの検索の対象 */
const gameView: { pieces: object | null; currentSfen: string | null; trial: object | null } = {
  pieces: null,
  currentSfen: null,
  trial: null,
};
/** 盤に載っている棋譜の位置。検討盤の間は見本に付けない */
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

/** ワークスペースの監視の具合。読むのは `watchStatus` だけ */
const fileTree: { watchStatus: "watching" | "pending" | "lost" } = { watchStatus: "watching" };

vi.mock("@/entities/file-tree", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/entities/file-tree")>();
  return {
    ...actual,
    useFileTree: () => fileTree as unknown as ReturnType<typeof actual.useFileTree>,
  } satisfies typeof import("@/entities/file-tree");
});

const REQUEST_ID = 1;
/** 検索の途中で索引が動いたか。セッションの `stale` */
const sessionFlags = { stale: false };
const searchIndex: { current: Record<string, unknown> } = { current: { state: "Ready" } };
const searchPosition = vi.fn();
const cancelSearch = vi.fn();
const clearSearch = vi.fn();

// 差し替えるのは実体の側。barrel は再 export なので cursorFromLite は本物が通る
//
// **`requestId` を無視しない。** 本物は要求が立つまで `null` と空配列を返す
// （`entities/search/model/provider.tsx`）。無視すると最初のレンダから一覧が立ち、
// `searchPosition` が投げても `setRequestId` が落ちても緑のままになる
vi.mock("@/entities/search/model/usePositionSearch", () => ({
  usePositionSearch: () => ({
    state: { index: searchIndex.current },
    searchPosition,
    cancelSearch,
    getSessionByRequestId: (rid: number | null) =>
      rid == null ? null : { isDone: true, error: null, stale: sessionFlags.stale },
    getHitsByRequestId: (rid: number | null) => (rid == null ? [] : hitsState.current),
    isSearchingRequest: () => false,
    resolveHitAbsPath,
    clearSearch,
  }),
}));

vi.mock("@/features/position-search/model/usePositionHitNavigation", () => ({
  usePositionHitNavigation: () => ({ startNavigationToHit }),
}));

/**
 * `hitKey` が何回組まれたかを数える。**人の目では追えない**——1件は µs の単位で、
 * 件数に比例して増えても画面には「重い」としか出ない。
 */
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

// 見に来ているのは「閉じたか」だけ。盤・プレビュー・この先の手は他のテストが見る
vi.mock("@/shared/ui/Modal", () => ({
  default: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));
/** `PositionPreviewPane` に渡された局面。描かれた回ごとに記録する */
const seenPreviews: unknown[] = [];
vi.mock("@/entities/position/ui/PositionPreviewPane", () => ({
  default: ({ previewData }: { previewData: unknown }) => {
    seenPreviews.push(previewData);
    return null;
  },
}));
/** 「いまどの行が選ばれているか」を、描かれた回ごとに記録する */
const seenActiveHits: (PositionHit | null)[] = [];
/** 先読みに渡された棋譜。描かれた回ごとに記録する */
const seenPrefetch: (string | null)[] = [];
vi.mock("@/features/position-search/ui/PositionSearchContinuation", () => ({
  default: ({
    activeHit,
    prefetchAbsPath,
  }: {
    activeHit: PositionHit | null;
    prefetchAbsPath: string | null;
  }) => {
    seenActiveHits.push(activeHit);
    seenPrefetch.push(prefetchAbsPath);
    return null;
  },
}));

const { default: PositionSearchModal } =
  await import("@/features/position-search/ui/PositionSearchModal");
const { useKeybindingReceiver } = await import("@/entities/keybinding");

function KeybindingReceiver() {
  useKeybindingReceiver();
  return null;
}

function hitAt(fileId: number, tesuu: number): PositionHit {
  return { occ: { fileId, gen: 1, nodeId: tesuu }, cursor: { tesuu, forkPointers: [] } };
}

const HITS = [hitAt(1, 20), hitAt(2, 30)];

/** チャンクは後から届く。届くたびに一覧は並び替わる（`useOrderedPositionHits`） */
const hitsState = { current: HITS };

const NOTICE = "この棋譜を開けません";
const NOTICE_NO_PATH = "この棋譜の場所が分かりません";

function pressEnter() {
  fireEvent.keyDown(screen.getByLabelText("局面検索"), { key: "Enter" });
}

/** 検索が解決してヒットが届くまで待つ。届く前は行が無いので Enter は何もしない */
async function renderWithHits() {
  const view = render(<PositionSearchModal />);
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
  searchIndex.current = { state: "Ready" };
  gameView.currentSfen = null;
  gameView.pieces = null;
  gameView.trial = null;
  gameState.cursor = null;
  seenPreviews.length = 0;
  urlParams.modal = "position-search";
  urlParams.sfen = SFEN_A;
});

afterEach(() => cleanup());

describe("PositionSearchModal のヒットを開く", () => {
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

  /**
   * 行き先のパスを引けないのは索引の側の欠けで、ツリーは見ていない。
   * 「ワークスペースを探した」と言うと、動かしていない棋譜を探しに行かせる。
   */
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

  // 要求が立つ前に一覧が出ていると、以下のテストは「ヒットが届く経路」を通らずに
  // 緑になる。前提としてここで押さえる
  test("要求が立つまでヒットは1件も無く、Enter は何もしない", () => {
    render(<PositionSearchModal />);

    pressEnter();

    expect(screen.queryByRole("listbox")).toBeNull();
    expect(startNavigationToHit).not.toHaveBeenCalled();
    expect(closeModal).not.toHaveBeenCalled();
  });

  /**
   * 断りは選んだ行に付く。並び替えで選択が滑ると、**利用者が何もしていないのに
   * 断りが消える**。断りは鍵（`hitKey`）で覚え、選択そのものは参照で追う
   * （`docs/state-transitions/position-search-view.md`）。
   */
  test("チャンクが届いて並び替わっても、断りは押した行に付いたまま", async () => {
    startNavigationToHit.mockReturnValue("not-in-tree");
    const { rerender } = render(<PositionSearchModal />);
    await screen.findByRole("listbox");

    pressEnter();
    expect(screen.getByRole("alert").textContent).toContain(NOTICE);

    hitsState.current = [hitAt(9, 5), ...HITS];
    rerender(<PositionSearchModal />);

    expect(screen.getByRole("alert").textContent).toContain(NOTICE);
  });

  /**
   * 選択追従がヒット件数に比例した仕事をしないこと。
   *
   * 鍵の文字列で照合すると、選んだ行より前の全件ぶん `hitKey` を組み直す。
   * 2026-09-06 の実測で、n=100,000 のとき 24 秒かかった。
   * チャンクが届くたびに起きるので、件数が増えるほど「何もしていないのに止まる」。
   *
   * 上限を定数で置くのが要点。ここが件数と一緒に増えてよいなら、
   * どんな実装でも通ってしまう。
   */
  test("選んだ行が末尾へ動いても、追従は件数ぶんの鍵を組まない", async () => {
    const { rerender } = await renderWithHits();

    // 2件目を選ぶ。この後この行を末尾へ押しやる
    fireEvent.keyDown(screen.getByLabelText("局面検索"), { key: "ArrowDown" });
    hitKeyCalls.mockReset();

    // チャンクが1つ届いて、選んだ行の前に500件割り込む
    hitsState.current = [...Array.from({ length: 500 }, (_, i) => hitAt(100 + i, i)), ...HITS];
    rerender(<PositionSearchModal />);

    // 参照で追えば追従そのものは鍵を組まない。残るのは描画の断り判定ぶんだけ
    expect(hitKeyCalls.mock.calls.length).toBeLessThanOrEqual(8);
  });

  /**
   * 取り下げるだけでは足りない。届いたヒットの実体はセッションに残り、
   * 開き直すたびに1検索ぶん積み上がる（2026-09-07 の実測で、10万件なら 17.6MB）。
   * 捨てる関数（`clearSearch`）を呼ぶのはこの画面だけなので、ここが呼ばないと誰も呼ばない。
   */
  test("モーダルを unmount するとき、進行中の検索を取り下げたうえで結果も捨てる", async () => {
    const { unmount } = await renderWithHits();

    unmount();

    expect(cancelSearch).toHaveBeenCalledWith(REQUEST_ID);
    expect(clearSearch).toHaveBeenCalledWith(REQUEST_ID);
  });

  /**
   * rid が分かるのは invoke が解決してから。それより先に unmount されると
   * `discardSearch` は rid を知らないので、取り下げも破棄も飛ばない。素通りさせると
   * Rust の検索は最後まで走り、閉じた画面が到着のたびに一覧を組み直し続ける
   * （2026-09-07 の実測で、n=100,000 のとき 19.4MB を抱える）
   */
  test("rid が分かる前に unmount されても、解決した側が取り下げて捨てる", async () => {
    let settleLaunch!: (out: { status: "started"; requestId: number }) => void;
    searchPosition.mockImplementation(
      () => new Promise((resolve) => (settleLaunch = resolve as typeof settleLaunch)),
    );

    const { unmount } = render(<PositionSearchModal />);
    unmount();

    await act(async () => {
      settleLaunch({ status: "started", requestId: REQUEST_ID });
    });

    expect(cancelSearch).toHaveBeenCalledWith(REQUEST_ID);
    expect(clearSearch).toHaveBeenCalledWith(REQUEST_ID);
  });

  /**
   * 一覧はチャンクが届くたびに並び替わる（開いている棋譜のヒットが先頭へ寄る）。
   * 選んだ行の添字と実体の両方を state に持つと、突き合わせが済むまでの1レンダで
   * 利用者が選んでいない隣の行が選択として描かれる。その1フレームで行き先も
   * 先読みも「続き5手」も別の棋譜を指し、Enter を押せばそちらへ移動する。
   *
   * 50ms ごとの吐き出しに乗るので、検索が続くあいだ最大 20回/秒 繰り返す。
   */
  test("並び替えで選択行の添字が動いても、途中で別の行が選ばれない", async () => {
    // fileId 99 だけが「いま開いている棋譜」。届くと先頭へ寄る
    resolveHitAbsPath.mockImplementation((hit: PositionHit) =>
      hit.occ.fileId === 99 ? "/root/a.kif" : `/root/${hit.occ.fileId}.kif`,
    );

    const { rerender } = await renderWithHits();

    // 2件目（HITS[1]）を選ぶ
    fireEvent.keyDown(screen.getByLabelText("局面検索"), { key: "ArrowDown" });
    seenActiveHits.length = 0;

    // チャンクが届き、開いている棋譜のヒットが先頭へ寄って添字が1つずれる
    const sameFileHit = hitAt(99, 7);
    hitsState.current = [...HITS, sameFileHit];
    rerender(<PositionSearchModal />);

    // 描かれた全レンダで、選ばれているのは利用者が選んだ行だけ
    expect(seenActiveHits.every((h) => h === HITS[1])).toBe(true);
    expect(seenActiveHits.length).toBeGreaterThan(0);
  });

  /**
   * 捨てた起動の後始末が、現に走っている起動の画面へ書き戻らないこと。
   *
   * `.then` だけに世代の判定を置くと `.finally` が素通りし、後から撃った検索の rid が
   * まだ返っていない一瞬に `isLaunching` が落ちる。画面は「待機中 / 一致する棋譜が
   * ありません」——**0件が完了として出る**（`search.md` が核心の欠陥と呼ぶ形）。
   */
  test("捨てた起動が解決しても、走っている起動は「検索中」のまま", async () => {
    const settlers: ((out: { status: "started"; requestId: number }) => void)[] = [];
    searchPosition.mockImplementation(
      () => new Promise((resolve) => settlers.push(resolve as (typeof settlers)[number])),
    );

    // 起動A（invoke 保留）→ 局面が変わって撃ち直し（起動B、invoke 保留）
    const { rerender } = render(<PositionSearchModal />);
    urlParams.sfen = SFEN_B;
    rerender(<PositionSearchModal />);
    expect(settlers).toHaveLength(2);

    // A がやっと解決する。B の rid はまだ返っていない
    await act(async () => {
      settlers[0]({ status: "started", requestId: 41 });
    });

    expect(screen.getByLabelText("局面検索").textContent).not.toContain("待機中");
    expect(screen.queryByText("一致する棋譜がありません")).toBeNull();
  });

  /** 同じ経路の失敗側。捨てた起動の失敗が、走っている起動の画面に貼り付かないこと */
  test("捨てた起動が失敗しても、走っている起動にエラーは出ない", async () => {
    const rejecters: ((e: Error) => void)[] = [];
    searchPosition.mockImplementation(
      () => new Promise((_resolve, reject) => rejecters.push(reject as (typeof rejecters)[number])),
    );

    const { rerender } = render(<PositionSearchModal />);
    urlParams.sfen = SFEN_B;
    rerender(<PositionSearchModal />);

    await act(async () => {
      rejecters[0](new Error("search app handle not ready"));
    });

    // **到達しない文言を見ない。** 「検索に失敗しました」は一覧の空表示のもので、
    // 起動Bが飛行中のこの場面では出ない。世代の判定を外したときに実際に出るのは
    // 状況バーが素で描く理由の文字列
    expect(screen.getByLabelText("局面検索").textContent).not.toContain(
      "search app handle not ready",
    );
  });

  /**
   * 索引が開き直されて受け付けられなかった検索。**成功と同じ扱いにしない。**
   *
   * rid を採用すると、セッションの無い rid を握って
   * 「待機中 / 一致する棋譜がありません」になる——0件が完了として出る形
   * （`docs/state-transitions/search.md`）。しかも `lastQueryKeyRef` が埋まっている
   * ので、同じ画面では撃ち直せない。
   */
  test("受け付けられなかった検索は、rid を採用せず撃ち直せる状態に戻る", async () => {
    searchPosition.mockReset();
    searchPosition.mockResolvedValueOnce({ status: "superseded" });
    searchPosition.mockResolvedValue({ status: "started", requestId: REQUEST_ID });

    const { rerender } = render(<PositionSearchModal />);
    await act(async () => {});

    // 0件で「待機中」に落ちていない
    expect(screen.queryByText("一致する棋譜がありません")).toBeNull();

    // 覚えている問い合わせが落ちているので、次のレンダで撃ち直せる
    rerender(<PositionSearchModal />);
    await screen.findByRole("listbox");
    expect(searchPosition).toHaveBeenCalledTimes(2);
  });

  /**
   * unmount して張り直す経路（StrictMode の二重マウント）。世代を進める3つ目の箇所は
   * 「進めるだけで撃ち直さない」ので、覚えている問い合わせを残すと張り直された
   * effect が早期 return し、**飛行中の起動を降ろす者が居なくなる**。
   * 検索は取り下げ済みなのに、画面は結果の来ない「検索中…」で固まる。
   */
  test("unmount して張り直されても、「検索中…」で固まらない", async () => {
    const settlers: ((out: { status: "started"; requestId: number }) => void)[] = [];
    searchPosition.mockImplementation(
      () => new Promise((resolve) => settlers.push(resolve as (typeof settlers)[number])),
    );

    render(
      <StrictMode>
        <PositionSearchModal />
      </StrictMode>,
    );

    // 1本目（unmount された回）が後から解決する
    await act(async () => {
      settlers[0]({ status: "started", requestId: 41 });
    });

    // 張り直された側が撃ち直しているので、結果の来ない「検索中…」にはならない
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

/**
 * 部品を割る前後で、画面の状態と後始末の時点が変わらないことを固定する。
 * 起動の世代と選択の初期化は同じ effect の中で起きるので、片方だけを別の時点へ動かすと
 * 断りが前の検索の行へ残ったり、閉じた後に結果を抱えたりする。
 */
describe("PositionSearchModal の検索の状態と後始末", () => {
  function statusBar() {
    return screen.getByLabelText("検索状態", { selector: "section.pos-search-status" });
  }

  test("起動が解決するまでは「検索中…」、届いて終われば「完了」", async () => {
    let settleLaunch!: (out: { status: "started"; requestId: number }) => void;
    searchPosition.mockImplementation(
      () => new Promise((resolve) => (settleLaunch = resolve as typeof settleLaunch)),
    );

    render(<PositionSearchModal />);
    expect(screen.getByLabelText("選択中の棋譜").textContent).toBe("選択中未選択現在a.kif");
    expect(statusBar().textContent).toContain("検索中…");
    expect(screen.getByTitle("検索中")).toBeTruthy();
    expect(screen.getByLabelText("検索結果").textContent).toBe("検索中…");

    await act(async () => {
      settleLaunch({ status: "started", requestId: REQUEST_ID });
    });

    expect(statusBar().textContent).toContain("完了");
    expect(screen.queryByTitle("検索中")).toBeNull();
    expect(statusBar().textContent).toContain(`一致: ${HITS.length}`);
  });

  test("起動が失敗したら「エラー」と理由を出す", async () => {
    searchPosition.mockRejectedValue(new Error("索引が無い"));
    vi.spyOn(console, "error").mockImplementation(() => {});

    render(<PositionSearchModal />);
    await act(async () => {});

    expect(statusBar().textContent).toContain("エラー");
    expect(screen.getByText("検索に失敗しました: 索引が無い")).toBeTruthy();
  });

  test("検索する局面が無ければ検索を立てず、「待機中」のまま", async () => {
    urlParams.sfen = undefined;

    render(<PositionSearchModal />);
    await act(async () => {});

    expect(searchPosition).not.toHaveBeenCalled();
    expect(statusBar().textContent).toContain("待機中");
    expect(screen.getByText("検索する局面がありません")).toBeTruthy();
  });

  test("局面を渡されたら局面と区切りの大きさを添えて検索する", async () => {
    await renderWithHits();

    expect(searchPosition).toHaveBeenCalledWith({
      sfen: SFEN_A,
      consistency: "BestEffort",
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
    rerender(<PositionSearchModal />);
    await screen.findByRole("listbox");

    expect(cancelSearch).toHaveBeenCalledWith(REQUEST_ID);
    expect(clearSearch).toHaveBeenCalledWith(REQUEST_ID);
    expect(searchPosition).toHaveBeenLastCalledWith(expect.objectContaining({ sfen: SFEN_B }));
    // 同じヒットの実体が届いても、前の検索で付けた断りは残らない
    expect(screen.queryByRole("alert")).toBeNull();
  });

  test("閉じたら取り下げて捨て、開き直すと断りの無い状態から検索し直す", async () => {
    startNavigationToHit.mockReturnValue("not-in-tree");
    const { rerender } = await renderWithHits();
    fireEvent.keyDown(screen.getByLabelText("局面検索"), { key: "j", code: "KeyJ" });
    pressEnter();
    expect(screen.getByRole("alert").textContent).toContain(NOTICE);

    urlParams.modal = "";
    rerender(<PositionSearchModal />);

    expect(screen.queryByRole("listbox")).toBeNull();
    expect(cancelSearch).toHaveBeenCalledWith(REQUEST_ID);
    expect(clearSearch).toHaveBeenCalledWith(REQUEST_ID);

    urlParams.modal = "position-search";
    rerender(<PositionSearchModal />);
    await screen.findByRole("listbox");

    expect(searchPosition).toHaveBeenCalledTimes(2);
    expect(screen.queryByRole("alert")).toBeNull();
    // 選択も先頭へ戻っている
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

  test("局面を渡されたときの見出しは「検索対象の局面」、渡されなければ「現在の局面」", async () => {
    const { rerender } = await renderWithHits();
    expect(screen.getByText("検索対象の局面")).toBeTruthy();

    urlParams.sfen = undefined;
    rerender(<PositionSearchModal />);
    expect(screen.getByText("現在の局面")).toBeTruthy();
  });

  test("行き先の欄は選んだ行の棋譜と、いま開いている棋譜をルートからの相対で出す", async () => {
    await renderWithHits();

    const card = screen.getByLabelText("選択中の棋譜");
    expect(card.textContent).toBe("選択中1.kif現在a.kif");
  });

  test("閉じた後に unmount されても、同じ検索を2度は取り下げない", async () => {
    const { rerender, unmount } = await renderWithHits();

    urlParams.modal = "";
    rerender(<PositionSearchModal />);
    unmount();

    expect(cancelSearch).toHaveBeenCalledTimes(1);
    expect(clearSearch).toHaveBeenCalledTimes(1);
  });

  test("検索した後に局面が無くなったら、検索を立て直さない", async () => {
    const { rerender } = await renderWithHits();
    expect(searchPosition).toHaveBeenCalledTimes(1);

    urlParams.sfen = undefined;
    rerender(<PositionSearchModal />);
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

  test("検討盤の間は、盤の局面を見本にし、棋譜の手数と位置を付けない（trial-board.md の AC-T3）", async () => {
    urlParams.sfen = undefined;
    gameView.currentSfen = SFEN_B;
    gameView.pieces = { board: [], hands: {} };
    gameState.cursor = { tesuu: 24, tesuuPointer: "24,[]" };
    gameView.trial = { rows: [], selected: 0 };
    await renderWithHits();

    expect(seenPreviews[seenPreviews.length - 1]).toMatchObject({
      tesuu: 0,
      nodeId: "sfen-preview",
    });
    expect(searchPosition).toHaveBeenCalledWith(expect.objectContaining({ sfen: SFEN_B }));
  });

  test("検索の途中で索引が動いたら、状況バーで言う", async () => {
    sessionFlags.stale = true;
    await renderWithHits();

    expect(statusBar().textContent).toContain("検索中に索引が動きました");
  });

  test("監視が外の変化を拾えていなければ、状況バーで言う", async () => {
    fileTree.watchStatus = "lost";
    await renderWithHits();

    expect(statusBar().textContent).toContain("アプリ外の変更を自動で反映できていません");
  });

  test("索引の語があっても、監視の語を隠さず並べる", async () => {
    searchIndex.current = { state: "Ready", scanFailed: true };
    fileTree.watchStatus = "lost";
    await renderWithHits();

    expect(statusBar().textContent).toContain("索引を更新できていません");
    expect(statusBar().textContent).toContain("アプリ外の変更を自動で反映できていません");
  });

  test("監視を作っている最中は、拾えていないと言わない", async () => {
    fileTree.watchStatus = "pending";
    await renderWithHits();

    expect(statusBar().textContent).not.toContain("アプリ外の変更を自動で反映できていません");
  });

  test("選んだ行の実体が届き直して見失ったら、先頭の行を開く", async () => {
    startNavigationToHit.mockReturnValue("started");
    const { rerender } = await renderWithHits();
    fireEvent.keyDown(screen.getByLabelText("局面検索"), { key: "ArrowDown" });

    // 同じ中身の別の実体が届く。選んだ行は参照で追っているので見失う
    hitsState.current = HITS.map((h) => ({ ...h }));
    rerender(<PositionSearchModal />);
    pressEnter();

    expect(startNavigationToHit).toHaveBeenLastCalledWith("/root/1.kif", HITS[0].cursor);
  });

  test("先読みするのは直前に動いた向きの次の行", async () => {
    hitsState.current = [hitAt(1, 20), hitAt(2, 30), hitAt(3, 40)];
    await renderWithHits();
    const section = screen.getByLabelText("局面検索");

    // 既定は下向き
    expect(seenPrefetch[seenPrefetch.length - 1]).toBe("/root/2.kif");

    fireEvent.keyDown(section, { key: "ArrowDown" });
    fireEvent.keyDown(section, { key: "ArrowDown" });
    fireEvent.keyDown(section, { key: "ArrowUp" });

    // 3行目から2行目へ上がったので、次に読むのは1行目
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
});
