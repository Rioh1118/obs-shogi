// @vitest-environment happy-dom
import { describe, expect, it, vi, afterEach, beforeEach } from "vitest";
import { act, cleanup, render } from "@testing-library/react";
import { StrictMode, useEffect } from "react";

import { AnalysisProvider } from "../provider";
import { useAnalysis, useAnalysisStatus } from "../useAnalysis";
import { shortenWaits, waits } from "../waits";
import type { AnalysisContextType, PositionSyncAdapter } from "../types";
import type { AnalysisResult, EngineRuntimeConfig } from "@/entities/engine";
import { runtimeKeyOf } from "@/entities/engine";
import {
  ENGINE_CANCELLED_MESSAGE,
  NO_ENGINE_SELECTED_MESSAGE,
  LISTENERS_FAILED_MESSAGE,
  POSITION_SYNC_TIMEOUT_MESSAGE,
  RESTART_FAILED_MESSAGE,
  START_REFUSED_MESSAGE,
} from "../refusals";

const startCore = vi.fn<() => Promise<string>>();
const reportUnreachable = vi.fn<() => void>();
const stopCore =
  vi.fn<(sessionId?: string, by?: string) => Promise<"stopped" | "unanswered" | void>>();

// リスナを実際に登録させたい回だけ true にする。既定を true にすると、
// 全部の回で登録と解除が挟まって、見たい経路が長くなる。
let tauri = false;
vi.mock("@tauri-apps/api/core", () => ({ isTauri: () => tauri }));
vi.mock("@/entities/analysis/api/tauri", () => ({
  startInfiniteAnalysis: () => startCore(),
  stopAnalysis: (sessionId?: string, by?: string) => stopCore(sessionId, by),
  isAnalysisStartUnreachable: (e: unknown) => (e as { unreachable?: boolean }).unreachable === true,
}));
// エンジンの状態。**理由を決めるのは engine 側**（`EngineNotReadyReason`）なので、
// 断りを分岐ごとに見るテストはその理由を動かす。
let engine = {
  isReady: true,
  notReadyReason: null as "no-engine" | "starting" | "failed" | "cancelled" | null,
};
/** 動いているエンジンの起動の設定。開始のときに読んだエンジンとして記される */
let activeRuntime: EngineRuntimeConfig | null = null;
vi.mock("@/entities/engine", async (importOriginal) => ({
  runtimeKeyOf: (await importOriginal<typeof import("@/entities/engine")>()).runtimeKeyOf,
  useEngine: () => ({
    isReady: engine.isReady,
    notReadyReason: engine.notReadyReason,
    reportUnreachable,
    state: { activeRuntime },
  }),
}));

/** 最後に登録されたリスナ。Rust からの通知を差し込む関数。 */
type Listeners = {
  onUpdate: (sessionId: string, result: AnalysisResult) => void;
  onComplete: (sessionId: string, result: AnalysisResult) => void;
};
let listeners: Listeners | null = null;
/** 購読の登録を落としたい回だけ立てる */
let listenerSetupFails = false;
vi.mock("@/entities/analysis/api/events", () => ({
  setupAnalysisEventListeners: async (handlers: Listeners) => {
    if (listenerSetupFails) throw new Error("listen failed");
    listeners = handlers;
    return () => {};
  },
}));

const oneCandidate: AnalysisResult = { candidates: [{ rank: 1, pv_line: ["7g7f"] }] };

/** 実時間を進める。打ち切りの判定が Date.now() を見るので偽タイマーは使えない。 */
const advance = (ms: number) => act(async () => void (await new Promise((r) => setTimeout(r, ms))));

/**
 * 上限を跨ぐテストに付ける持ち時間
 *
 * 縮めた寸法でも1本あたり数百ミリ秒を実時間で進めるので、並走する機械でも取りこぼさない幅を残す。
 * ミリ秒しか進めないテストには付けない。本当に止まったテストが長く待たされる。
 */
const SLOW = 20_000;

/**
 * 縮めた寸法（`shortenWaits`）。数字も比も写さない。写すと片方だけ動かせる。
 *
 * 上限や間引きを跨ぐ待ちだけをここから導く。跨がない短い待ちは生の数字でよい。
 * 全部を比に直すと、何が寸法に依存しているのか読めなくなる。
 */
const limitMs = () => waits().positionSyncTimeoutMs;
const flushMs = () => waits().resultFlushMs;

function mountAnalysis(initial: PositionSyncAdapter, { strict = false } = {}) {
  const seen: AnalysisContextType[] = [];

  function Probe() {
    const analysis = useAnalysis();
    useEffect(() => {
      seen.push(analysis);
    });
    return null;
  }

  const tree = (sync: PositionSyncAdapter) => {
    const provider = (
      <AnalysisProvider positionSync={sync}>
        <Probe />
      </AnalysisProvider>
    );
    return strict ? <StrictMode>{provider}</StrictMode> : provider;
  };

  const utils = render(tree(initial));
  return {
    async setSync(sync: PositionSyncAdapter) {
      await act(async () => {
        utils.rerender(tree(sync));
      });
    },
    unmount() {
      act(() => {
        utils.unmount();
      });
    },
    get current() {
      return seen[seen.length - 1];
    },
  };
}

const syncPosition = vi.fn<() => Promise<void>>();
const adapter = (currentSfen: string | null, syncedSfen: string | null): PositionSyncAdapter => ({
  currentSfen,
  syncedSfen,
  syncPosition,
});

/**
 * 上限を実時計のまま待たないよう、寸法を縮めて走らせる。理由と比は `waits.ts` の `shortenWaits`。
 */
let restoreWaits: () => void = () => {};
beforeEach(() => {
  restoreWaits = shortenWaits();
  activeRuntime = null;
});
afterEach(() => {
  restoreWaits();
});

beforeEach(() => {
  tauri = false;
  listeners = null;
  startCore.mockReset();
  stopCore.mockReset();
  reportUnreachable.mockReset();
  syncPosition.mockReset();
  startCore.mockResolvedValue("session-1");
  stopCore.mockResolvedValue("stopped");
  syncPosition.mockResolvedValue(undefined);
  engine = { isReady: true, notReadyReason: null };
  listenerSetupFails = false;
});

// 自動 cleanup は入っていない（`vite.config.ts` の test に setup ファイルが無い）。アンマウントせずに
// 次のテストへ渡すと、同期待ちの打ち切りが後のテストの中で停止を送り、別のテストが赤くなる。
afterEach(cleanup);

describe("AnalysisProvider の同期待ちの打ち切り", () => {
  it(
    "打ち切ったらエンジンのセッションも止める",
    async () => {
      const view = mountAnalysis(adapter("P1", "P1"));

      await act(async () => {
        await view.current.startInfiniteAnalysis();
      });
      expect(view.current.state.isAnalyzing).toBe(true);

      // 盤だけ進め、エンジンへの同期は追従させない
      await view.setSync(adapter("P2", "P1"));
      stopCore.mockClear();

      await advance(limitMs() * 1.4);

      expect(view.current.state.error).toBe(POSITION_SYNC_TIMEOUT_MESSAGE);
      expect(view.current.state.isAnalyzing).toBe(false);

      // エラーを出すだけでは足りない。Rust 側のセッションを止めないと
      // 以降の start_infinite_analysis が「Analysis already running」で永久に弾かれる。
      expect(stopCore).toHaveBeenCalled();
    },
    SLOW,
  );

  it(
    "席を握っていないときは、打ち切りで停止を撃たない",
    async () => {
      startCore.mockResolvedValueOnce("session-1");
      startCore.mockImplementation(() => new Promise<string>(() => {}));

      const view = mountAnalysis(adapter("P1", "P1"));
      await act(async () => {
        await view.current.startInfiniteAnalysis();
      });

      // 1手進む。再開は前の席を返し終え、**新しい席の応答待ち**で止まる。
      // ここで席の欄は空。
      await view.setSync(adapter("P2", "P2"));
      await advance(150);

      stopCore.mockClear();

      // もう1手進み、エンジンが追いつかないまま打ち切られる。
      await view.setSync(adapter("P3", "P2"));
      await advance(limitMs() * 1.4);
      expect(view.current.state.error).toBe(POSITION_SYNC_TIMEOUT_MESSAGE);

      // `releaseHeldQuietly` は席を握っていなければ何も撃たない。
      expect(stopCore).not.toHaveBeenCalled();
    },
    SLOW,
  );

  it(
    "前回の待ちの経過時間を次の待ちに持ち越さない",
    async () => {
      const view = mountAnalysis(adapter("P1", "P1"));

      await act(async () => {
        await view.current.startInfiniteAnalysis();
      });

      // 追従しないまま待たせ、打ち切りの手前で止める
      await view.setSync(adapter("P2", "P1"));
      await advance(limitMs() * 0.3);
      await act(async () => {
        await view.current.stopAnalysis();
      });

      // この空白がこのテストの検出源。前回の待ちの開始時刻を持ち越すと、次の待ちはすぐ打ち切られる。
      // 縮めると検査でなくなる。下の2つだけでは上限に届かない。
      await advance(limitMs() * 1.4);
      await view.setSync(adapter("P2", "P2"));
      await act(async () => {
        await view.current.startInfiniteAnalysis();
      });
      expect(view.current.state.isAnalyzing).toBe(true);

      // 1手進める。ここで待ちが始まるので、経過時間はゼロから数え直されなければならない。
      await view.setSync(adapter("P3", "P2"));
      await advance(limitMs() * 0.12);

      expect(view.current.state.error).toBeNull();
      expect(view.current.state.isAnalyzing).toBe(true);
    },
    SLOW,
  );
});

describe("AnalysisProvider の停止", () => {
  it("開始の応答待ちで止めたら、後から返ってきた席を返して始めない", async () => {
    let releaseStart: (sessionId: string) => void = () => {};
    startCore.mockImplementation(
      () =>
        new Promise<string>((resolve) => {
          releaseStart = resolve;
        }),
    );

    const view = mountAnalysis(adapter("P1", "P1"));

    // ▶ の応答待ちのまま置く（返ってこないので await しない）
    void view.current.startInfiniteAnalysis();
    await advance(50);

    // ここで ■ を押す。席はまだ手元に無いので、停止は Rust に何も撃てない。
    await act(async () => {
      await view.current.stopAnalysis();
    });

    stopCore.mockClear();
    await act(async () => {
      releaseStart("session-late");
    });
    await advance(50);

    // 世代を見ないと、押した停止が握り潰されて解析が始まる。
    expect(view.current.state.isAnalyzing).toBe(false);
    expect(stopCore).toHaveBeenCalledWith("session-late", "late-start");
  });

  it("同期待ちの間に止めたら、go を出さない", async () => {
    // 盤の局面をエンジンへ送れないまま ▶ を押した状態。`waitUntil` が回る。
    const view = mountAnalysis(adapter("P1", null));

    void view.current.startInfiniteAnalysis().catch(() => {});
    await advance(50);
    expect(startCore).not.toHaveBeenCalled();

    await act(async () => {
      await view.current.stopAnalysis();
    });

    // 待ちが解けても、要らなくなった要求なので go は出さない。
    await view.setSync(adapter("P1", "P1"));
    await advance(100);

    expect(startCore).not.toHaveBeenCalled();
    expect(view.current.state.isAnalyzing).toBe(false);

    // 止めた後に「送れませんでした」を出さない。利用者はもう待っていない。
    expect(view.current.state.error).toBeNull();
  });

  it(
    "打ち切りのエラーを、後から返ってきた再開が消さない",
    async () => {
      const pendingStops: Array<() => void> = [];
      stopCore.mockImplementation(
        () =>
          new Promise<void>((resolve) => {
            pendingStops.push(resolve);
          }),
      );

      const view = mountAnalysis(adapter("P1", "P1"));
      await act(async () => {
        await view.current.startInfiniteAnalysis();
      });

      // 1手進む。再開は「前の席を返す」ところで止まる。
      await view.setSync(adapter("P2", "P2"));
      await advance(150);
      expect(pendingStops).toHaveLength(1);

      // もう1手進むが、エンジンは追いつかない。同期待ちが上限で打ち切られる。
      await view.setSync(adapter("P3", "P2"));
      await advance(limitMs() * 1.4);
      expect(view.current.state.error).toBe(POSITION_SYNC_TIMEOUT_MESSAGE);

      // 止まっていた再開が動き出す。`clear_results` は `error` も消すので、
      // `supersededSince` より前に置くと、利用者に出したばかりの断りが黙って消える。
      await act(async () => {
        pendingStops[0]();
      });
      await advance(100);

      expect(view.current.state.error).toBe(POSITION_SYNC_TIMEOUT_MESSAGE);
    },
    SLOW,
  );

  it("再開の最中に止めたら、後から返ってきた席を返して再開しない", async () => {
    let releaseStart: (sessionId: string) => void = () => {};
    startCore.mockResolvedValueOnce("session-1");
    startCore.mockImplementation(
      () =>
        new Promise<string>((resolve) => {
          releaseStart = resolve;
        }),
    );

    const view = mountAnalysis(adapter("P1", "P1"));
    await act(async () => {
      await view.current.startInfiniteAnalysis();
    });

    // 盤とエンジンが揃って1手進む。再開が走り、開始の応答待ちで止まる。
    await view.setSync(adapter("P2", "P2"));
    await advance(150);

    await act(async () => {
      await view.current.stopAnalysis();
    });
    expect(view.current.state.isAnalyzing).toBe(false);

    stopCore.mockClear();
    await act(async () => {
      releaseStart("session-2");
    });
    await advance(50);

    // 世代を見ないと、止めたのに「解析中」へ戻り、Rust では新しい席が走り続ける。
    // 停止ボタンが撃てるのはその時点で握っている古い席までで、この席はここでしか返せない。
    expect(view.current.state.isAnalyzing).toBe(false);
    expect(stopCore).toHaveBeenCalledWith("session-2", "late-restart");
  });
});

describe("AnalysisProvider の結果の照合", () => {
  it("結果の購読に失敗したら、断りを立てる", async () => {
    tauri = true;
    listenerSetupFails = true;

    const view = mountAnalysis(adapter("P1", "P1"));
    await advance(50);
    listenerSetupFails = false;

    // 張り直す経路が無いので、断らないと「解析中・候補手0」で永久に固まる。
    expect(view.current.state.error).toBe(LISTENERS_FAILED_MESSAGE);

    // **▶ を押しても `go` を出さない。** 出すと `clear_results` が断りを消し、
    // 「解析中・候補手0・断りも無し」になって唯一の案内が画面から消える。
    await act(async () => {
      await view.current.startInfiniteAnalysis().catch(() => {});
    });
    expect(startCore).not.toHaveBeenCalled();
    expect(view.current.state.error).toBe(LISTENERS_FAILED_MESSAGE);
  });

  it("再開した席で届いた info を、前の席と照らして落とさない", async () => {
    tauri = true;
    let releaseStart: (sessionId: string) => void = () => {};
    startCore.mockResolvedValueOnce("session-1");
    startCore.mockImplementation(
      () =>
        new Promise<string>((resolve) => {
          releaseStart = resolve;
        }),
    );

    const view = mountAnalysis(adapter("P1", "P1"));
    await act(async () => {
      await view.current.startInfiniteAnalysis();
    });

    // 盤とエンジンが揃って1手進む。再開が走り、開始の応答待ちで止まる。
    await view.setSync(adapter("P2", "P2"));
    await advance(150);

    // **席を欄に入れるより前**に最初の `info` が届く。Rust は席を作った時点で
    // 配り始めるので、応答が返るより早く着くことがある。
    await act(async () => {
      releaseStart("session-2");
      listeners?.onUpdate("session-2", oneCandidate);
    });
    await advance(150);

    expect(view.current.state.candidates).toHaveLength(1);
  });

  it("席を続けて2つ手放しても、古い方の info を採らない", async () => {
    tauri = true;
    startCore.mockResolvedValueOnce("session-1");

    const view = mountAnalysis(adapter("P1", "P1"));
    await act(async () => {
      await view.current.startInfiniteAnalysis();
    });

    // 1手進める。再開が `session-1` を返し（1つ目の手放し）、開始の応答待ちで止まる。
    let releaseStart: (sessionId: string) => void = () => {};
    startCore.mockImplementationOnce(
      () =>
        new Promise<string>((resolve) => {
          releaseStart = resolve;
        }),
    );
    await view.setSync(adapter("P2", "P2"));
    await advance(150);

    // もう1手進めて世代を上げ、返ってきた席を捨てさせる（2つ目の手放し）。
    // 張り直される再開は応答が返らないので、席の欄は空のまま。
    startCore.mockImplementation(() => new Promise<string>(() => {}));
    await view.setSync(adapter("P3", "P3"));
    await advance(150);
    await act(async () => {
      releaseStart("session-2");
    });
    await advance(150);

    // ここで `session-1` の遅れた `info` が届く。覚えているのが1件だけだと、
    // `session-2` に上書きされていて `session-1` が通る。
    await act(async () => {
      listeners?.onUpdate("session-1", oneCandidate);
    });
    await advance(150);

    expect(view.current.state.candidates).toHaveLength(0);
  });

  it(
    "▶ の応答待ちにエンジンが落ちたら、その席を握らない",
    async () => {
      let releaseStart: (sessionId: string) => void = () => {};
      startCore.mockImplementationOnce(
        () =>
          new Promise<string>((resolve) => {
            releaseStart = resolve;
          }),
      );

      const view = mountAnalysis(adapter("P1", "P1"));
      const pressed = view.current.startInfiniteAnalysis().catch(() => {});
      await advance(50);

      // 席の往復の最中に、断りが案内している操作（オプションを変えて保存）をする。
      engine = { isReady: false, notReadyReason: "starting" };
      await view.setSync(adapter("P1", null));
      await advance(50);

      // 席が返ってくる。Rust はエンジンを落とす前に席を全部空けるので、この席は死んでいる。
      await act(async () => {
        releaseStart("s1");
      });
      await pressed;
      await advance(50);

      // **撃たずに捨てる**——席が空の回の停止は、起こし直したエンジンへ裸の `stop` を書く。
      expect(stopCore).not.toHaveBeenCalled();

      // 検討の意思は残る。断りは立てない
      expect(view.current.state.isAnalyzing).toBe(true);
      expect(view.current.state.error).toBeNull();

      // 戻ってきたら押し直さずに読み始める。
      engine = { isReady: true, notReadyReason: null };
      startCore.mockClear();
      startCore.mockResolvedValue("s2");
      await view.setSync(adapter("P1", "P1"));
      await advance(waits().restartDebounceMs * 2);
      expect(startCore).toHaveBeenCalledTimes(1);
    },
    SLOW,
  );

  it("同期待ちの最中にエンジンが起動し直しに入ったら、上限を待たずに意思を残す", async () => {
    const view = mountAnalysis(adapter("P1", "P1"));

    // 送信は通るが、エンジンは追いつかない（起こし直しの最中）。
    await view.setSync(adapter("P2", "P1"));
    const startedAt = Date.now();
    const pressed = view.current.startInfiniteAnalysis().catch(() => {});
    await advance(50);
    engine = { isReady: false, notReadyReason: "starting" };
    await view.setSync(adapter("P2", "P1"));
    await pressed;
    const elapsed = Date.now() - startedAt;
    await advance(50);

    // **上限まで待たせない。** 待っても追いつかないし、待った末に告げる理由
    // （同期が遅い＝押し直し）はここでは効かない。
    expect(elapsed).toBeLessThan(limitMs() / 2);
    expect(view.current.state.error).toBeNull();
    expect(view.current.state.isAnalyzing).toBe(true);
    expect(startCore).not.toHaveBeenCalled();
  });

  it(
    "解析中にエンジンを起こし直したら、戻ったときに読み直す",
    async () => {
      const view = mountAnalysis(adapter("P1", "P1"));
      await act(async () => {
        await view.current.startInfiniteAnalysis();
      });
      expect(startCore).toHaveBeenCalledTimes(1);

      // 設定でエンジンのオプションを変えて保存した回。**この画面の断りが案内している操作。**
      // Rust はエンジンを落とす前に席を全部空けるので、こちらが握っている席はもう無い。
      engine = { isReady: false, notReadyReason: "starting" };
      await view.setSync(adapter("P1", null));
      await advance(50);

      // 戻ってくる。投げ済みのフラグを捨てていないと、**「解析中」の表示のまま数字が
      // 一切動かない**（席は死んだまま握られ、断りも出ない）。
      engine = { isReady: true, notReadyReason: null };
      await view.setSync(adapter("P1", "P1"));
      await advance(300);

      expect(startCore).toHaveBeenCalledTimes(2);
      expect(view.current.state.isAnalyzing).toBe(true);
      // もう無い席へ停止は撃たない（→ `analysis.md` の ※13）。
      expect(stopCore).not.toHaveBeenCalled();
    },
    SLOW,
  );

  it(
    "エンジンを2回続けて起こし直しても、戻ったときに読み直す",
    async () => {
      let releaseStart: (sessionId: string) => void = () => {};

      const view = mountAnalysis(adapter("P1", "P1"));
      await act(async () => {
        await view.current.startInfiniteAnalysis();
      });
      expect(startCore).toHaveBeenCalledTimes(1);

      // 1回目。戻ったところで再開が飛び、その席はまだ返ってこない。
      engine = { isReady: false, notReadyReason: "starting" };
      await view.setSync(adapter("P1", null));
      await advance(50);

      startCore.mockImplementationOnce(
        () =>
          new Promise<string>((resolve) => {
            releaseStart = resolve;
          }),
      );
      engine = { isReady: true, notReadyReason: null };
      await view.setSync(adapter("P1", "P1"));
      await advance(150);
      expect(startCore).toHaveBeenCalledTimes(2);

      // 2回目。**飛んでいる再開の最中**に落ちて戻る。
      engine = { isReady: false, notReadyReason: "starting" };
      await view.setSync(adapter("P1", null));
      await advance(50);
      engine = { isReady: true, notReadyReason: null };
      await view.setSync(adapter("P1", "P1"));
      await advance(50);

      // 飛んでいた席が**最後に**着地する。死んでいるので捨てられ、この経路には
      // 再開を張り直す者が居ない——予約しないと、盤を動かすまで何も起きない。
      await act(async () => {
        releaseStart("dead");
      });
      await advance(300);

      expect(startCore).toHaveBeenCalledTimes(3);
      expect(view.current.state.isAnalyzing).toBe(true);
      expect(view.current.state.error).toBeNull();
    },
    SLOW,
  );

  // **席が返る回と、Rust が断る回は同じ区間に居る。** 落としている最中のエンジンへの
  // 開始は `Err` で返るので、起こし直しの区間では断られるほうが起きやすい。
  it(
    "起こし直しの最中に自動再開が断られても、解析は止まらず戻ったら読み直す",
    async () => {
      const view = mountAnalysis(adapter("P1", "P1"));
      await act(async () => {
        await view.current.startInfiniteAnalysis();
      });

      // 盤が動いて自動再開が走り、その開始が応答を返さないまま止まる。
      let rejectStart: (e: unknown) => void = () => {};
      startCore.mockImplementationOnce(
        () =>
          new Promise<string>((_resolve, reject) => {
            rejectStart = reject;
          }),
      );
      await view.setSync(adapter("P2", "P2"));
      await advance(200);
      expect(startCore).toHaveBeenCalledTimes(2);

      // 往復の最中に、断りが案内している操作（オプションを変えて保存）をする。
      engine = { isReady: false, notReadyReason: "starting" };
      await view.setSync(adapter("P2", null));
      await advance(50);

      // 落としている最中のエンジンは開始を `Err` で返す。
      await act(async () => {
        rejectStart(new Error("engine is shutting down"));
      });
      await advance(50);

      // **止めない。** 止めると `isAnalyzing` が倒れ、戻ってもその判定で降りる
      // ——盤を動かしても解析が返らない。
      expect(view.current.state.isAnalyzing).toBe(true);
      expect(view.current.state.error).toBeNull();

      engine = { isReady: true, notReadyReason: null };
      await view.setSync(adapter("P2", "P2"));
      await advance(300);

      expect(startCore).toHaveBeenCalledTimes(3);
      expect(view.current.state.isAnalyzing).toBe(true);
    },
    SLOW,
  );

  it("起こし直しの最中に ▶ が断られても、断りを出さず意思を残す", async () => {
    let rejectStart: (e: unknown) => void = () => {};
    startCore.mockImplementationOnce(
      () =>
        new Promise<string>((_resolve, reject) => {
          rejectStart = reject;
        }),
    );

    const view = mountAnalysis(adapter("P1", "P1"));
    const pressed = view.current.startInfiniteAnalysis().catch(() => {});
    await advance(50);

    engine = { isReady: false, notReadyReason: "starting" };
    await view.setSync(adapter("P1", null));
    await advance(50);

    await act(async () => {
      rejectStart(new Error("engine is shutting down"));
    });
    await pressed;
    await advance(50);

    expect(view.current.state.error).toBeNull();
    expect(view.current.state.isAnalyzing).toBe(true);
  });

  it("席が着く前にエンジンが戻っていたら、押し直さずに読み直す", async () => {
    let releaseStart: (sessionId: string) => void = () => {};
    startCore.mockImplementationOnce(
      () =>
        new Promise<string>((resolve) => {
          releaseStart = resolve;
        }),
    );

    const view = mountAnalysis(adapter("P1", "P1"));
    const pressed = view.current.startInfiniteAnalysis().catch(() => {});
    await advance(50);

    // 落ちて、席が着く前に戻る。
    engine = { isReady: false, notReadyReason: "starting" };
    await view.setSync(adapter("P1", null));
    await advance(50);
    engine = { isReady: true, notReadyReason: null };
    await view.setSync(adapter("P1", "P1"));
    await advance(50);

    await act(async () => {
      releaseStart("dead");
    });
    await pressed;
    await advance(50);

    await view.setSync(adapter("P1", "P1"));
    await advance(waits().restartDebounceMs * 2);

    expect(view.current.state.error).toBeNull();
    expect(startCore).toHaveBeenCalledTimes(2);
    expect(view.current.state.analyzedSfen).toBe("P1");
  });

  it("棋譜を閉じた後に席が着地したら、断りを立てない", async () => {
    let releaseStart: (sessionId: string) => void = () => {};
    startCore.mockImplementationOnce(
      () =>
        new Promise<string>((resolve) => {
          releaseStart = resolve;
        }),
    );

    const view = mountAnalysis(adapter("P1", "P1"));
    const pressed = view.current.startInfiniteAnalysis().catch(() => {});
    await advance(50);

    // 棋譜を閉じ、そのうえでエンジンが消える。`receiveSeat` はエンジンを先に見るので
    // `"engine-gone"` が返るが、出す先の画面はもう無い。
    await view.setSync(adapter(null, null));
    engine = { isReady: false, notReadyReason: "starting" };
    await view.setSync(adapter(null, null));
    await act(async () => {
      releaseStart("late");
    });
    await pressed;
    await advance(50);

    expect(view.current.state.error).toBeNull();
  });

  /**
   * 候補手のキャッシュは、候補手を出したエンジンの鍵へ書く（`lib/candidateCacheKey.ts`）。
   * 席を取った時点のエンジンを記さないと、中断中にプリセットを替えたとき前のエンジンの候補手が
   * 新しいエンジンの鍵へ入る
   */
  it("席を取った時点で動いているエンジンを、読んでいる局面と組で記す", async () => {
    tauri = true;
    startCore.mockResolvedValueOnce("s1");
    activeRuntime = { enginePath: "/e/a", evalPath: null, book: null, values: {} };

    const view = mountAnalysis(adapter("P1", "P1"));
    await act(async () => {
      await view.current.startInfiniteAnalysis();
    });

    expect(view.current.state.analyzedSfen).toBe("P1");
    expect(view.current.state.analyzedBy).toBe(runtimeKeyOf(activeRuntime));
  });

  it(
    "盤を1手進めてすぐ戻したら、戻した局面を読み直す",
    async () => {
      tauri = true;
      startCore.mockResolvedValueOnce("s1");

      const view = mountAnalysis(adapter("P1", "P1"));
      await act(async () => {
        await view.current.startInfiniteAnalysis();
      });
      expect(view.current.state.analyzedSfen).toBe("P1");

      // 1手進めて、再開が飛んでいる最中に戻す（棋譜で → のあと ←）。
      let releaseRestart: (sessionId: string) => void = () => {};
      startCore.mockImplementationOnce(
        () =>
          new Promise<string>((resolve) => {
            releaseRestart = resolve;
          }),
      );
      await view.setSync(adapter("P2", "P2"));
      await advance(150);
      await view.setSync(adapter("P1", "P1"));

      startCore.mockResolvedValue("s3");
      await act(async () => {
        releaseRestart("s2");
      });
      await advance(300);

      // 読ませたい局面を判定の後ろに書くと、盤は P1・エンジンは P2 のまま止まり、
      // **P2 基準の読み筋と評価値が P1 の盤の下に出続ける**（表示は「解析中」、断りも無い）。
      expect(view.current.state.analyzedSfen).toBe("P1");
      expect(view.current.state.isAnalyzing).toBe(true);
      expect(view.current.state.error).toBeNull();
    },
    SLOW,
  );

  it("捨てた席の反映待ちを、いまの局面の結果として出さない", async () => {
    tauri = true;
    startCore.mockResolvedValueOnce("s1");

    const view = mountAnalysis(adapter("P1", "P1"));
    await act(async () => {
      await view.current.startInfiniteAnalysis();
    });

    // 1手進む。再開が `s1` を返し、次の席の応答待ちで止まる。
    let releaseStart: (sessionId: string) => void = () => {};
    startCore.mockImplementation(
      () =>
        new Promise<string>((resolve) => {
          releaseStart = resolve;
        }),
    );
    await view.setSync(adapter("P2", "P2"));
    await advance(150);

    // もう1手進む。**エンジンはまだ追いついていない**ので、次の再開は同期待ちで止まり、
    // 画面の候補手を捨てる `discardShown` を通らない。
    await view.setSync(adapter("P3", "P2"));
    await advance(150);

    // 応答待ちの区間で `s2` の最初の `info` が届く（席が欄に入るより早いので通る）。
    // 間引きのタイマーが起きる前に応答が返り、その席は捨てられる。
    await act(async () => {
      listeners?.onUpdate("s2", oneCandidate);
      releaseStart("s2");
    });
    await advance(150);

    // 捨てた席の反映待ちを残すと、**P2 の評価値と読み筋が、盤が P3 を映したまま
    // 解析結果として出る**（盤がその局面へ戻るとペインのキャッシュにも焼き付く）。
    expect(view.current.state.candidates).toHaveLength(0);
  });

  // **席が返ってきて捨てる回と、Rust に断られる回は同じ区間に居る。** 後始末が分岐で割れると、
  // 断られた側だけが反映待ちを落とし忘れる。
  it("開始が断られた回も、反映待ちを残さない", async () => {
    tauri = true;
    startCore.mockResolvedValueOnce("s1");

    const view = mountAnalysis(adapter("P1", "P1"));
    await act(async () => {
      await view.current.startInfiniteAnalysis();
    });

    // 盤が動いて再開が走り、その開始が応答を返さないまま止まる。
    let rejectStart: (e: unknown) => void = () => {};
    startCore.mockImplementationOnce(
      () =>
        new Promise<string>((_resolve, reject) => {
          rejectStart = reject;
        }),
    );
    await view.setSync(adapter("P2", "P2"));
    await advance(150);

    // 席が欄に入る前に `info` が1本届く（`accepts` は欄が空の間どの席も通す）。
    // そのあとエンジンが消え、開始は `Err` で返る。
    await act(async () => {
      listeners?.onUpdate("s2", oneCandidate);
    });
    engine = { isReady: false, notReadyReason: "starting" };
    await view.setSync(adapter("P2", null));
    await advance(50);
    await act(async () => {
      rejectStart(new Error("engine is shutting down"));
    });
    await advance(150);

    // 残すと、死んだエンジンの読み筋が「解析中」の表示のまま commit される
    // （この分岐は `stop_analysis` を dispatch しないので `isAnalyzing` は true のまま）。
    expect(view.current.state.candidates).toHaveLength(0);
  });

  // **間引きの1周期を跨がせる。** 反映待ちを落とす形の後始末は、落とす前に
  // タイマーが起きた回を守れない——着地が遅い回だけが素通りする。
  it("席が着くのが間引きより遅くても、捨てた席の結果は出さない", async () => {
    tauri = true;
    startCore.mockResolvedValueOnce("s1");

    const view = mountAnalysis(adapter("P1", "P1"));
    await act(async () => {
      await view.current.startInfiniteAnalysis();
    });

    let rejectStart: (e: unknown) => void = () => {};
    startCore.mockImplementationOnce(
      () =>
        new Promise<string>((_resolve, reject) => {
          rejectStart = reject;
        }),
    );
    await view.setSync(adapter("P2", "P2"));
    await advance(150);

    // 席が欄に入る前に `info` が1本届く（`accepts` は欄が空の間どの席も通す）。
    await act(async () => {
      listeners?.onUpdate("s2", oneCandidate);
    });

    // **間引きより長く待つ。** ここでタイマーが起きる。
    engine = { isReady: false, notReadyReason: "starting" };
    await view.setSync(adapter("P2", null));
    await advance(flushMs() * 6);

    await act(async () => {
      rejectStart(new Error("engine is shutting down"));
    });
    await advance(150);

    expect(view.current.state.candidates).toHaveLength(0);
  });

  it("同期が先に追いついても、猶予より早く取り直さない", async () => {
    startCore.mockResolvedValueOnce("s1");
    const view = mountAnalysis(adapter("P1", "P1"));
    await act(async () => {
      await view.current.startInfiniteAnalysis();
    });

    // 盤と同期が同じ描画で動く。追従の effect は猶予を張った直後に、
    // 同じ再開を 0ms で張り直しに来る——`scheduleRestart` は先頭でタイマーを
    // 消すので、止めないと**猶予そのものが消える**。
    stopCore.mockClear();
    await view.setSync(adapter("P2", "P2"));

    await advance(waits().restartDebounceMs / 5);
    expect(stopCore).not.toHaveBeenCalled();

    await advance(waits().restartDebounceMs * 4);
    expect(stopCore).toHaveBeenCalledWith("s1", "restart");
  });

  it(
    "同期の往復の最中に起こし直されたら、席を取りに行かない",
    async () => {
      // **盤は既に同期済み。** `waitUntil` はループへ入らないので、`abort` を
      // 本体だけで見る形だと1度も評価されない。
      let releaseSync: () => void = () => {};
      syncPosition.mockImplementationOnce(
        () =>
          new Promise<void>((resolve) => {
            releaseSync = resolve;
          }),
      );

      const view = mountAnalysis(adapter("P1", "P1"));
      const pressed = view.current.startInfiniteAnalysis().catch(() => {});
      await advance(50);

      // 送信の往復の最中に、利用者が設定でオプションを変えて保存する。
      engine = { isReady: false, notReadyReason: "starting" };
      await view.setSync(adapter("P1", "P1"));

      startCore.mockClear();
      await act(async () => {
        releaseSync();
      });
      await advance(150);
      await pressed;

      // **席を取りに行くと、死んだエンジンの席を握ったまま固まる。** 意思だけを残す
      expect(startCore).not.toHaveBeenCalled();
      expect(view.current.state.isAnalyzing).toBe(true);
    },
    SLOW,
  );

  it(
    "席を返している最中に起こし直されたら、自動再開は黙って降りる",
    async () => {
      startCore.mockResolvedValueOnce("s1");
      const view = mountAnalysis(adapter("P1", "P1"));
      await act(async () => {
        await view.current.startInfiniteAnalysis();
      });

      // 自動再開の返却を往復の途中で止める。**要求の番号を取るのはこの後。**
      let releaseStop: () => void = () => {};
      stopCore.mockImplementationOnce(
        () =>
          new Promise<void>((resolve) => {
            releaseStop = resolve;
          }),
      );
      await view.setSync(adapter("P2", "P2"));
      await advance(150);

      // 返却を待っている間に、利用者が設定でオプションを変えて保存する。
      engine = { isReady: false, notReadyReason: "starting" };
      await view.setSync(adapter("P2", "P2"));

      // 落としている最中のエンジンへの開始は Rust が断る。
      startCore.mockRejectedValueOnce(new Error("engine is shutting down"));
      await act(async () => {
        releaseStop();
      });
      await advance(150);

      // **押した人が居ないので黙って降りる。** 断りを立てると、利用者がいま
      // 済ませた操作（オプションを変えて保存）をもう一度やれと案内することになる。
      expect(view.current.state.error).toBeNull();
    },
    SLOW,
  );

  it("捨てる停止が落ちて席が欄へ戻っても、その席の結果は出さない", async () => {
    tauri = true;
    startCore.mockResolvedValueOnce("s1");

    // 捨てる停止**だけ**を落とす。再開のための返却は通す——通さないと `isAnalyzing` が
    // 倒れ、`commitLatest` の `analyzing` の判定が先に止めてしまい、席の判定を見られない。
    stopCore.mockImplementation((_sessionId, by) =>
      by === "late-restart" ? Promise.reject(new Error("ipc lost")) : Promise.resolve(),
    );

    const view = mountAnalysis(adapter("P1", "P1"));
    await act(async () => {
      await view.current.startInfiniteAnalysis();
    });

    // 自動再開の開始を待たせ、その間にもう1手進めて世代を上げる。
    let releaseStart: (sessionId: string) => void = () => {};
    startCore.mockImplementationOnce(
      () =>
        new Promise<string>((resolve) => {
          releaseStart = resolve;
        }),
    );
    await view.setSync(adapter("P2", "P2"));
    await advance(150);
    await view.setSync(adapter("P3", "P2"));
    await advance(150);

    // 席が欄に入る前に `info` が1本届き（`accepts` は欄が空の間どの席も通す）、
    // 直後に追い越された席が着く。捨てる停止は落ち、`keepOrForget` が欄へ書き戻す。
    await act(async () => {
      listeners?.onUpdate("s2", oneCandidate);
      releaseStart("s2");
    });
    await advance(150);

    // 書き戻しで席の判定は通るが、反映待ちはその手前で落ちている。
    expect(view.current.state.candidates).toHaveLength(0);
  });

  it("捨てる停止の応答を待っている間も、その席の info は採らない", async () => {
    tauri = true;
    startCore.mockResolvedValueOnce("session-1");

    const view = mountAnalysis(adapter("P1", "P1"));
    await act(async () => {
      await view.current.startInfiniteAnalysis();
    });

    // 再開の開始を待たせ、その間にもう1手進めて世代を上げる。
    let releaseStart: (sessionId: string) => void = () => {};
    startCore.mockImplementationOnce(
      () =>
        new Promise<string>((resolve) => {
          releaseStart = resolve;
        }),
    );
    await view.setSync(adapter("P2", "P2"));
    await advance(150);
    await view.setSync(adapter("P3", "P3"));
    await advance(150);

    // 追い越された席が返る。捨てる停止は応答待ちのまま。
    stopCore.mockImplementation(() => new Promise<void>(() => {}));
    await act(async () => {
      releaseStart("session-2");
    });
    await advance(50);

    // その席はまだ Rust で読んでいるので `info` を配ってくる。
    await act(async () => {
      listeners?.onUpdate("session-2", oneCandidate);
    });
    await advance(150);

    // 採ると、前の局面の評価値と読み筋が現在の盤面の解析結果として出る。
    expect(view.current.state.candidates).toHaveLength(0);
  });

  it("席を握り直した後でも、その前に手放した席の info は採らない", async () => {
    tauri = true;
    startCore.mockResolvedValueOnce("session-1");
    startCore.mockResolvedValueOnce("session-2");
    startCore.mockImplementation(() => new Promise<string>(() => {}));

    const view = mountAnalysis(adapter("P1", "P1"));
    await act(async () => {
      await view.current.startInfiniteAnalysis();
    });

    // 1手進む。`session-1` を返し、`session-2` を**握る**。
    await view.setSync(adapter("P2", "P2"));
    await advance(150);

    // もう1手進む。`session-2` も返し、次の席は応答が返らない＝欄は空。
    await view.setSync(adapter("P3", "P3"));
    await advance(150);

    // 盤を1手ずつ動かすだけの、いちばん普通の経路。ここで `session-1` の
    // 遅れた `info` が届く。席を握った時点で「採らない」を空にしていると、
    // P1 の評価値と読み筋が、P3 を映した盤の解析結果として出る。
    await act(async () => {
      listeners?.onUpdate("session-1", oneCandidate);
    });
    await advance(150);

    expect(view.current.state.candidates).toHaveLength(0);
  });

  it("捨てた席を握り直しても、その席の info は採らない", async () => {
    tauri = true;
    startCore.mockResolvedValueOnce("session-1");

    const view = mountAnalysis(adapter("P1", "P1"));
    await act(async () => {
      await view.current.startInfiniteAnalysis();
    });

    // 再開の開始を待たせ、その間にもう1手進めて世代を上げる。
    let releaseStart: (sessionId: string) => void = () => {};
    startCore.mockImplementationOnce(
      () =>
        new Promise<string>((resolve) => {
          releaseStart = resolve;
        }),
    );
    await view.setSync(adapter("P2", "P2"));
    await advance(150);
    startCore.mockImplementation(() => new Promise<string>(() => {}));
    await view.setSync(adapter("P3", "P3"));
    await advance(150);

    // 追い越された席を捨てにいくが、停止が落ちる。席の欄が空なので握り直される
    // ——Rust にまだ居るなら、unmount されたときに返しにいけるように。
    // 握り直した席を返す次の停止は応答が返らない＝席を握ったままにする。
    stopCore.mockImplementation(() => new Promise<void>(() => {}));
    stopCore.mockRejectedValueOnce(new Error("stop failed"));
    await act(async () => {
      releaseStart("session-2");
    });
    await advance(150);

    // 握り直しても、捨てると決めた事実は消えない。席の照合を先に見ると、
    // 捨てた席が「自分の席」に昇格して `info` が通る。
    await act(async () => {
      listeners?.onUpdate("session-2", oneCandidate);
    });
    await advance(150);

    expect(view.current.state.candidates).toHaveLength(0);
  });

  it("返したばかりの席で届いた info は採らない", async () => {
    tauri = true;
    startCore.mockResolvedValueOnce("session-1");
    startCore.mockImplementation(() => new Promise<string>(() => {}));

    const view = mountAnalysis(adapter("P1", "P1"));
    await act(async () => {
      await view.current.startInfiniteAnalysis();
    });

    // 1手進む。再開は `session-1` を返し終え、新しい席の応答待ちで止まる。
    // この間、席の欄は空。
    await view.setSync(adapter("P2", "P2"));
    await advance(150);

    // 止めたばかりの `session-1` の `info` が遅れて届く。
    await act(async () => {
      listeners?.onUpdate("session-1", oneCandidate);
    });
    await advance(150);

    // 採ると、前の局面の評価値と読み筋が新しい局面の解析結果として盤に出る。
    expect(view.current.state.candidates).toHaveLength(0);
  });
});

describe("AnalysisProvider の状態だけの読み手", () => {
  it("候補手が変わっても、状態だけを読む部品は描き直さない", async () => {
    tauri = true;
    let statusRenders = 0;
    let latest!: AnalysisContextType;
    function StatusProbe() {
      useAnalysisStatus();
      statusRenders += 1;
      return null;
    }
    function CandidateProbe() {
      latest = useAnalysis();
      return null;
    }
    render(
      <AnalysisProvider positionSync={adapter("P1", "P1")}>
        <StatusProbe />
        <CandidateProbe />
      </AnalysisProvider>,
    );
    await act(async () => {
      await latest.startInfiniteAnalysis();
    });
    await advance(flushMs() * 2);
    expect(latest.state.isAnalyzing).toBe(true);
    const before = statusRenders;

    for (const pv of ["7g7f", "2g2f", "5g5f"]) {
      await act(async () => {
        listeners?.onUpdate("session-1", { candidates: [{ rank: 1, pv_line: [pv] }] });
      });
      await advance(flushMs() * 2);
    }

    expect(latest.state.candidates[0]?.pv_line).toEqual(["5g5f"]);
    expect(statusRenders).toBe(before);
  });
});

describe("AnalysisProvider の開始", () => {
  it("応答待ちの間に押し直しても、開始は1本にする", async () => {
    let releaseStart: (sessionId: string) => void = () => {};
    startCore.mockImplementation(
      () =>
        new Promise<string>((resolve) => {
          releaseStart = resolve;
        }),
    );

    const view = mountAnalysis(adapter("P1", "P1"));

    void view.current.startInfiniteAnalysis();
    await advance(50);
    void view.current.startInfiniteAnalysis();
    await advance(50);

    // 2本目は Rust の `take_session` に断られ、その断りは画面に出ない。
    expect(startCore).toHaveBeenCalledTimes(1);

    await act(async () => {
      releaseStart("session-1");
    });
    expect(view.current.state.isAnalyzing).toBe(true);
  });

  it(
    "▶ が席を返している間に局面が無くなったら、始めない",
    async () => {
      const view = mountAnalysis(adapter("P1", "P1"));
      await act(async () => {
        await view.current.startInfiniteAnalysis();
      });

      // 停止が届かず、席を握ったまま「停止中」になる。
      stopCore.mockRejectedValueOnce(new Error("ipc is gone"));
      await act(async () => {
        await view.current.stopAnalysis().catch(() => {});
      });

      // ▶ を押す。席を返す往復の最中に棋譜を閉じる。
      let releaseStop: () => void = () => {};
      stopCore.mockImplementationOnce(
        () =>
          new Promise<void>((resolve) => {
            releaseStop = resolve;
          }),
      );
      startCore.mockClear();
      void view.current.startInfiniteAnalysis().catch(() => {});
      await advance(50);

      await view.setSync(adapter(null, null));
      await act(async () => {
        releaseStop();
      });

      // 同期待ちの上限を越えるまで進める（テスト中は縮めた寸法。値は `waits.ts`）。
      // 世代を返却より前に読まないと、ここまで待ってから閉じた棋譜のために断りを積む。
      await advance(limitMs() * 1.4);

      expect(startCore).not.toHaveBeenCalled();
      // ■ が届かなかったことだけが残る。閉じた棋譜のぶんの断りは積まれない。
      expect(reportUnreachable).toHaveBeenCalledTimes(1);
      expect(view.current.state.error).toBeNull();
    },
    SLOW,
  );

  it("再開の返却が飛んでいる間に止めても、席への停止は1本にする", async () => {
    const pendingStops: Array<() => void> = [];
    const view = mountAnalysis(adapter("P1", "P1"));
    await act(async () => {
      await view.current.startInfiniteAnalysis();
    });

    stopCore.mockImplementation(
      () =>
        new Promise<void>((resolve) => {
          pendingStops.push(resolve);
        }),
    );

    // 1手進む。再開が席を返しにいって止まる。
    await view.setSync(adapter("P2", "P2"));
    await advance(150);
    expect(pendingStops).toHaveLength(1);

    // その最中に ■ を押す。停止も同じ席を返そうとする。
    void view.current.stopAnalysis().catch(() => {});
    await advance(50);

    // 相乗りしないと同じ席へ2本飛び、順序も結末も保証できない。
    expect(pendingStops).toHaveLength(1);
  });

  it(
    "飛んでいる返却が落ちたら、▶ は席を握ったまま go を出さない",
    async () => {
      const view = mountAnalysis(adapter("P1", "P1"));
      await act(async () => {
        await view.current.startInfiniteAnalysis();
      });

      // 同期待ちの打ち切りが席を返しにいく。その応答はまだ来ない。
      let failRelease: (e: Error) => void = () => {};
      stopCore.mockImplementationOnce(
        () =>
          new Promise<void>((_, reject) => {
            failRelease = reject;
          }),
      );
      await view.setSync(adapter("P2", "P1"));
      await advance(limitMs() * 1.4);
      expect(view.current.state.isAnalyzing).toBe(false);

      // 盤とエンジンを揃えておく（同期待ちで止まらないように）。
      await view.setSync(adapter("P2", "P2"));
      startCore.mockClear();
      stopCore.mockClear();

      // その最中に ▶。返却の結末を見ずに相乗りすると、**席を返さないまま** go を出す。
      void view.current.startInfiniteAnalysis().catch(() => {});
      await advance(50);
      await act(async () => {
        failRelease(new Error("ipc is gone"));
      });
      await advance(150);

      expect(stopCore).toHaveBeenCalledWith("session-1", "start");
    },
    SLOW,
  );

  it("押した後に盤が動いたら、動いた先の局面で始める", async () => {
    const view = mountAnalysis(adapter("P1", null));

    void view.current.startInfiniteAnalysis().catch(() => {});
    await advance(50);
    expect(startCore).not.toHaveBeenCalled();

    // 押した局面には追いつかないまま、盤が進んでエンジンもそこへ追いつく。
    await view.setSync(adapter("P2", "P2"));
    await advance(150);

    // 押した瞬間の局面を待ち続けると、上限の後に何も失敗していないのに断りを積む。
    expect(startCore).toHaveBeenCalled();
    expect(view.current.state.analyzedSfen).toBe("P2");
    expect(view.current.state.error).toBeNull();
  });

  it("開始の応答より早く届いた info を、応答の後に出す", async () => {
    tauri = true;
    let releaseStart: (sessionId: string) => void = () => {};
    startCore.mockImplementation(
      () =>
        new Promise<string>((resolve) => {
          releaseStart = resolve;
        }),
    );

    const view = mountAnalysis(adapter("P1", "P1"));
    const pressed = act(async () => {
      await view.current.startInfiniteAnalysis().catch(() => {});
    });

    // 席が欄に入る前に最初の `info` が届く。Rust は席を作った時点で配り始める。
    await advance(50);
    await act(async () => {
      listeners?.onUpdate("session-1", oneCandidate);
    });

    // 間引きのタイマーが、開始の応答より先に起きる。
    await advance(flushMs() * 7);
    await act(async () => {
      releaseStart("session-1");
    });
    await pressed;
    await advance(150);

    // 出し直さないと、次の `info` が来るまで「解析中」のまま空のペインが残る
    // ——深い局面ほどその間隔は伸びる。
    expect(view.current.state.isAnalyzing).toBe(true);
    expect(view.current.state.candidates).toHaveLength(1);
  });

  it(
    "再開の開始が飛んでいる間に ■ → ▶ と押しても、Rust に断られない",
    async () => {
      // Rust と同じ相互排除を模す。**席は開始が返る前に取られる**
      // （`bridge.rs` の `start_infinite_analysis_impl`）。
      let taken = false;
      let releaseRestart: (sessionId: string) => void = () => {};
      let nth = 0;
      startCore.mockImplementation(() => {
        nth += 1;
        if (taken) return Promise.reject(new Error("Analysis already running"));
        taken = true;
        // 1本目（手動）と3本目（▶）は即返る。2本目（自動再開）だけが往復の途中で止まる。
        if (nth === 2) {
          return new Promise<string>((resolve) => {
            releaseRestart = resolve;
          });
        }
        return Promise.resolve(`s${nth}`);
      });
      stopCore.mockImplementation(async () => {
        taken = false;
      });
      const view = mountAnalysis(adapter("P1", "P1"));
      await act(async () => {
        await view.current.startInfiniteAnalysis();
      });

      // 盤が動いて自動再開が走り出す。開始の往復は返ってこない（席は Rust が握っている）。
      await view.setSync(adapter("P2", "P2"));
      await advance(150);

      // ■ を押す。席の欄は空なので、ここでは何も撃たない。
      await act(async () => {
        await view.current.stopAnalysis().catch(() => {});
      });

      // その状態で ▶。待たずに頼むと `take_session` に断られ、
      // **数百ミリ秒待てば通る回に「エンジンを起こし直せ」と案内する**ことになる。
      const pressed = view.current.startInfiniteAnalysis().catch(() => {});
      await advance(50);
      await act(async () => {
        releaseRestart("s2");
      });
      await advance(150);
      await pressed;

      expect(view.current.state.error).toBeNull();
      expect(view.current.state.isAnalyzing).toBe(true);
    },
    SLOW,
  );

  it(
    "再開の開始が飛んでいる間にもう1手進んでも、2本目を重ねない",
    async () => {
      // 上と同じ相互排除。**違うのは2手目を ▶ ではなく盤で進めること**
      // ——猶予のタイマーは飛んでいる再開を1つも見ないので、
      // `bookIfRestarting` が無ければ2本目が並ぶ。
      let taken = false;
      let releaseRestart: (sessionId: string) => void = () => {};
      let nth = 0;
      const refused: number[] = [];
      startCore.mockImplementation(() => {
        nth += 1;
        if (taken) {
          refused.push(nth);
          return Promise.reject(new Error("Analysis already running"));
        }
        taken = true;
        if (nth === 2) {
          return new Promise<string>((resolve) => {
            releaseRestart = resolve;
          });
        }
        return Promise.resolve(`s${nth}`);
      });
      stopCore.mockImplementation(async () => {
        taken = false;
      });

      const view = mountAnalysis(adapter("P1", "P1"));
      await act(async () => {
        await view.current.startInfiniteAnalysis();
      });

      // 1手目。自動再開が走り出し、開始の往復で止まる。
      await view.setSync(adapter("P2", "P2"));
      await advance(150);

      // **2手目。** ここで猶予のタイマーが張られ、飛んでいる再開の後ろに予約される。
      await view.setSync(adapter("P3", "P3"));
      await advance(150);

      await act(async () => {
        releaseRestart("s2");
      });
      await advance(150);

      // 重ねると Rust が両方断り、解析は1手目で止まったまま断りが出る。
      expect(refused).toEqual([]);
      expect(view.current.state.error).toBeNull();
      expect(view.current.state.isAnalyzing).toBe(true);
      expect(view.current.state.analyzedSfen).toBe("P3");
    },
    SLOW,
  );

  it("停止が届かなかったら、表示は停止中にしたうえで投げ返す", async () => {
    const view = mountAnalysis(adapter("P1", "P1"));
    await act(async () => {
      await view.current.startInfiniteAnalysis();
    });

    stopCore.mockRejectedValueOnce(new Error("ipc is gone"));
    let settled: "resolved" | "rejected" = "resolved";
    await act(async () => {
      await view.current.stopAnalysis().catch(() => {
        settled = "rejected";
      });
    });

    // 呼び出し側はこの向きを見て `.catch` を書く。飲むと、席が残った回を誰も知らない。
    expect(settled).toBe("rejected");
    expect(view.current.state.isAnalyzing).toBe(false);
  });

  it.each([
    ["cancelled", ENGINE_CANCELLED_MESSAGE],
    ["no-engine", NO_ENGINE_SELECTED_MESSAGE],
  ] as const)("エンジンが %s のまま押したら、その理由の断りを立てる", async (reason, message) => {
    engine = { isReady: false, notReadyReason: reason };

    const view = mountAnalysis(adapter("P1", "P1"));
    await act(async () => {
      await view.current.startInfiniteAnalysis().catch(() => {});
    });

    expect(view.current.state.error).toBe(message);
    expect(startCore).not.toHaveBeenCalled();
  });

  it("自動再開が落ちたら、▶ を先に案内する断りを立てる", async () => {
    const view = mountAnalysis(adapter("P1", "P1"));
    await act(async () => {
      await view.current.startInfiniteAnalysis();
    });

    // 盤が動いて自動再開が走り、Rust が開始を断る。
    startCore.mockRejectedValueOnce(new Error("Analysis already running"));
    await view.setSync(adapter("P2", "P2"));
    await advance(200);

    // 上流の英文は載せない。まず ▶ を案内する（席は返し終えているので通りうる）。
    expect(view.current.state.error).toBe(RESTART_FAILED_MESSAGE);
    expect(view.current.state.isAnalyzing).toBe(false);
  });

  it("席を返せなかったら、応答なしにする", async () => {
    const view = mountAnalysis(adapter("P1", "P1"));
    await act(async () => {
      await view.current.startInfiniteAnalysis();
    });

    // 停止が Rust に届かない。席は握ったまま、画面は「停止中」になる。
    stopCore.mockRejectedValueOnce(new Error("ipc is gone"));
    await act(async () => {
      await view.current.stopAnalysis().catch(() => {});
    });

    // その席を返せないまま ▶ を押す。
    stopCore.mockRejectedValueOnce(new Error("ipc is gone"));
    startCore.mockClear();
    await act(async () => {
      await view.current.startInfiniteAnalysis().catch(() => {});
    });

    expect(reportUnreachable).toHaveBeenCalledTimes(2);
    expect(view.current.state.error).toBeNull();
    expect(startCore).not.toHaveBeenCalled();
  });

  it("開始が断られたら、断りを立てる", async () => {
    const view = mountAnalysis(adapter("P1", "P1"));

    startCore.mockRejectedValueOnce(new Error("Analysis already running"));
    await act(async () => {
      await view.current.startInfiniteAnalysis().catch(() => {});
    });

    // 席が残ったときの断り。上流の英文は画面へ出さない。
    expect(view.current.state.error).toBe(START_REFUSED_MESSAGE);
    expect(view.current.state.error).not.toContain("Analysis already running");
    expect(view.current.state.isAnalyzing).toBe(false);
  });

  it("局面の送信そのものが落ちたら、応答なしにする", async () => {
    const view = mountAnalysis(adapter("P1", "P1"));
    syncPosition.mockRejectedValueOnce(new Error("engine is gone"));

    await act(async () => {
      await view.current.startInfiniteAnalysis().catch(() => {});
    });

    // 押し直しても同じところで落ちるので、断りの文ではなく語が言う。意思は残る
    expect(reportUnreachable).toHaveBeenCalledTimes(1);
    expect(view.current.state.error).toBeNull();
    expect(view.current.state.isAnalyzing).toBe(true);
    expect(startCore).not.toHaveBeenCalled();
  });

  it("▶ で始め直したら、前の局面の候補手を出さない", async () => {
    tauri = true;
    startCore.mockResolvedValueOnce("session-1");

    const view = mountAnalysis(adapter("P1", "P1"));
    await act(async () => {
      await view.current.startInfiniteAnalysis();
    });
    await act(async () => {
      listeners?.onUpdate("session-1", oneCandidate);
    });
    await advance(150);
    expect(view.current.state.candidates).toHaveLength(1);

    // ■ を押す。候補手は画面に残ったまま（停止中の表示に使う）。
    await act(async () => {
      await view.current.stopAnalysis();
    });

    // 盤を動かして ▶。新しい席の最初の `info` が届くまでの間に、
    // 消さないと **P1 の評価値と読み筋が P2 の解析結果として出る**
    // ——`AnalysisPane` はその間に P2 の鍵でキャッシュへ焼き付ける。
    startCore.mockResolvedValueOnce("session-2");
    await view.setSync(adapter("P2", "P2"));
    await act(async () => {
      await view.current.startInfiniteAnalysis();
    });

    expect(view.current.state.isAnalyzing).toBe(true);
    expect(view.current.state.analyzedSfen).toBe("P2");
    expect(view.current.state.candidates).toHaveLength(0);
  });

  it("席を握ったまま止まっていたら、▶ で返してから始める", async () => {
    const view = mountAnalysis(adapter("P1", "P1"));
    await act(async () => {
      await view.current.startInfiniteAnalysis();
    });

    // 停止が Rust に届かない。席は握ったまま、画面は「停止中」になる。
    stopCore.mockRejectedValueOnce(new Error("ipc is gone"));
    await act(async () => {
      await view.current.stopAnalysis().catch(() => {});
    });
    expect(view.current.state.isAnalyzing).toBe(false);

    // この状態で ▶。返さずに頼むと Rust に断られ続け、画面から復帰できない。
    stopCore.mockClear();
    startCore.mockClear();
    stopCore.mockResolvedValue("stopped");
    startCore.mockResolvedValue("session-2");
    await act(async () => {
      await view.current.startInfiniteAnalysis();
    });

    expect(stopCore).toHaveBeenCalledWith("session-1", "start");
    expect(startCore).toHaveBeenCalled();
    expect(view.current.state.isAnalyzing).toBe(true);
  });

  it("席を握ったまま止まっていても、局面が無くなったら返す", async () => {
    const view = mountAnalysis(adapter("P1", "P1"));
    await act(async () => {
      await view.current.startInfiniteAnalysis();
    });

    // 停止が届かない。画面は「停止中」、席は握ったまま、エンジンは読み続けている。
    stopCore.mockRejectedValueOnce(new Error("ipc is gone"));
    await act(async () => {
      await view.current.stopAnalysis().catch(() => {});
    });
    expect(view.current.state.isAnalyzing).toBe(false);

    stopCore.mockClear();
    stopCore.mockResolvedValue("stopped");

    // 棋譜を閉じる。`isAnalyzing` で判定すると、ここで席が置き去りになる。
    await view.setSync(adapter(null, null));
    await advance(50);

    expect(stopCore).toHaveBeenCalledWith("session-1", "no-position");
  });

  it("開始の応答待ちで局面が無くなったら、待つのをやめて始めない", async () => {
    const view = mountAnalysis(adapter("P1", null));

    let settled = false;
    const done = () => {
      settled = true;
    };
    void view.current.startInfiniteAnalysis().then(done, done);
    await advance(50);

    // 席が返る前なので `isAnalyzing` は false。世代を上げないと、閉じた棋譜のために
    // 同期待ちが上限まで回り、その後で「送れませんでした」を積む。
    await view.setSync(adapter(null, null));
    await advance(200);

    expect(settled).toBe(true);
    expect(startCore).not.toHaveBeenCalled();
    expect(view.current.state.error).toBeNull();
  });

  it("返却が飛んでいる最中に局面が無くなっても、席へ2本目を撃たない", async () => {
    const pendingStops: Array<() => void> = [];
    const view = mountAnalysis(adapter("P1", "P1"));
    await act(async () => {
      await view.current.startInfiniteAnalysis();
    });

    stopCore.mockImplementation(
      () =>
        new Promise<void>((resolve) => {
          pendingStops.push(resolve);
        }),
    );

    // ■ を押す。停止の応答が返らないまま置く。
    void view.current.stopAnalysis();
    await advance(50);
    expect(pendingStops).toHaveLength(1);

    // その最中に棋譜を閉じる。同じ席へ2本目を撃つと、順序も結末も保証できない。
    await view.setSync(adapter(null, null));
    await advance(50);
    expect(pendingStops).toHaveLength(1);

    // 1本目が成功すれば席は空く。後ろに並んだ分は撃たない。
    await act(async () => {
      pendingStops[0]();
    });
    await advance(50);
    expect(stopCore).toHaveBeenCalledTimes(1);
  });

  it("飛んでいた返却が落ちたら、局面が無くなった側が撃ち直す", async () => {
    const view = mountAnalysis(adapter("P1", "P1"));
    await act(async () => {
      await view.current.startInfiniteAnalysis();
    });

    let failFirst: (e: Error) => void = () => {};
    stopCore.mockImplementationOnce(
      () =>
        new Promise<void>((_, reject) => {
          failFirst = reject;
        }),
    );

    void view.current.stopAnalysis().catch(() => {});
    await advance(50);

    // 応答が返らないうちに棋譜を閉じる。後ろに並ぶだけで、まだ撃たない。
    await view.setSync(adapter(null, null));
    await advance(50);
    stopCore.mockClear();

    // 1本目が落ちる。席は握ったままなので、並んだ側が撃ち直す。
    // 撃ち直さないと、棋譜を閉じた画面には ▶ も ■ も無く、誰も返せない。
    await act(async () => {
      failFirst(new Error("ipc is gone"));
    });
    await advance(50);

    expect(stopCore).toHaveBeenCalledWith("session-1", "no-position");
  });

  it("読む局面が無くなったら、席を返して止める", async () => {
    const view = mountAnalysis(adapter("P1", "P1"));
    await act(async () => {
      await view.current.startInfiniteAnalysis();
    });

    stopCore.mockClear();

    // 棋譜を閉じた。provider は unmount されないが、ペインごと消えるので ▶ も ■ も無くなる。
    await view.setSync(adapter(null, null));
    await advance(50);

    expect(stopCore).toHaveBeenCalledWith("session-1", "no-position");
    expect(view.current.state.isAnalyzing).toBe(false);
  });

  it("捨てた席の停止が飛んでいる間は、次の再開を始めない", async () => {
    const pendingStops: Array<() => void> = [];
    startCore.mockResolvedValueOnce("session-1");

    const view = mountAnalysis(adapter("P1", "P1"));
    await act(async () => {
      await view.current.startInfiniteAnalysis();
    });

    // 再開の開始を待たせ、その間にもう1手進めて世代を上げる。
    let releaseStart: (sessionId: string) => void = () => {};
    startCore.mockImplementationOnce(
      () =>
        new Promise<string>((resolve) => {
          releaseStart = resolve;
        }),
    );
    await view.setSync(adapter("P2", "P2"));
    await advance(150);

    stopCore.mockImplementation(
      () =>
        new Promise<void>((resolve) => {
          pendingStops.push(resolve);
        }),
    );
    await view.setSync(adapter("P3", "P3"));
    await advance(150);

    startCore.mockClear();
    startCore.mockResolvedValue("session-3");

    // 追い越された席が返ってくる。捨てる停止が飛び、その応答はまだ来ない。
    await act(async () => {
      releaseStart("session-2");
    });
    await advance(150);
    expect(stopCore).toHaveBeenCalledWith("session-2", "late-restart");

    // 捨てる停止が飛んでいる間に次の go を出すと、Rust の席がまだ空いていない。
    expect(startCore).not.toHaveBeenCalled();
  });
});

describe("AnalysisProvider のアンマウント", () => {
  it("後ろに並んだ返却が飛んでいる間は、unmount されても指さない停止を撃たない", async () => {
    const view = mountAnalysis(adapter("P1", "P1"));
    await act(async () => {
      await view.current.startInfiniteAnalysis();
    });

    stopCore.mockClear();
    let failFirst: (e: unknown) => void = () => {};
    let releaseSecond: () => void = () => {};
    stopCore
      .mockImplementationOnce(
        () =>
          new Promise<void>((_, reject) => {
            failFirst = reject;
          }),
      )
      .mockImplementationOnce(
        () =>
          new Promise<void>((resolve) => {
            releaseSecond = resolve;
          }),
      );

    // 棋譜を閉じる。1本目が飛ぶ。
    await view.setSync(adapter(null, null));
    expect(stopCore).toHaveBeenCalledTimes(1);

    // 1本目が落ちる。席は握ったままなので、並んでいた側が撃ち直す。
    await act(async () => {
      failFirst(new Error("ipc is gone"));
      await Promise.resolve();
    });
    expect(stopCore).toHaveBeenCalledTimes(2);

    // 2本目が飛んでいる最中に unmount される。指さない停止は席を全部空けるので、
    // 重ねると、開始の応答を待っている席まで止める。
    view.unmount();
    await advance(50);
    expect(stopCore.mock.calls).not.toContainEqual([undefined, "unmount"]);

    await act(async () => {
      releaseSecond();
    });
  });

  it(
    "unmount した後に捨てる停止が落ちて席が戻ってきたら、その席も返す",
    async () => {
      tauri = true;
      startCore.mockResolvedValueOnce("s1");

      // 捨てる停止**だけ**を落とす。落ちた席は `keepOrForget` が欄へ書き戻す。
      let failDiscard: (e: unknown) => void = () => {};
      stopCore.mockImplementation((_sessionId, by) =>
        by === "late-restart"
          ? new Promise<void>((_, reject) => {
              failDiscard = reject;
            })
          : Promise.resolve(),
      );

      const view = mountAnalysis(adapter("P1", "P1"));
      await act(async () => {
        await view.current.startInfiniteAnalysis();
      });

      // 盤を2手進める。1手目の席は追い越され、着地したところで捨てられる。
      let releaseStart: (sessionId: string) => void = () => {};
      startCore.mockImplementationOnce(
        () =>
          new Promise<string>((resolve) => {
            releaseStart = resolve;
          }),
      );
      await view.setSync(adapter("P2", "P2"));
      await advance(150);
      await view.setSync(adapter("P3", "P2"));
      await advance(150);
      await act(async () => {
        releaseStart("s2");
      });
      await advance(150);

      // 捨てる停止が飛んでいる最中に unmount される。ここで席の欄は空。
      stopCore.mockClear();
      view.unmount();
      await advance(50);

      // その後で停止が落ちる。席が欄へ戻るので、返さないと Rust に席が残り、以後の開始が全部断られる。
      await act(async () => {
        failDiscard(new Error("ipc is gone"));
        await Promise.resolve();
      });
      await advance(50);

      // 打ち切りに先を越されると、席は `sync-timeout` が返す（上と同じ理由）。
      expect(stopCore.mock.calls.map((c) => c[1])).not.toContain("sync-timeout");
      expect(stopCore.mock.calls).toContainEqual([undefined, "unmount"]);
    },
    SLOW,
  );

  it(
    "unmount された後に着地した席の停止が落ちても、その席を返し直す",
    async () => {
      tauri = true;

      // ▶ の開始を往復の途中で止める。**着地するのは unmount した後。**
      let releaseStart: (sessionId: string) => void = () => {};
      startCore.mockImplementationOnce(
        () =>
          new Promise<string>((resolve) => {
            releaseStart = resolve;
          }),
      );

      const view = mountAnalysis(adapter("P1", "P1"));
      const pressed = view.current.startInfiniteAnalysis().catch(() => {});
      await advance(50);

      // unmount した時点で席の欄は空。飛んでいる停止も無い。
      stopCore.mockClear();
      view.unmount();
      await advance(50);
      expect(stopCore).not.toHaveBeenCalled();

      // ここで席が着地し、捨てる停止が落ちる——`keepOrForget` が欄へ書き戻す。
      stopCore.mockRejectedValue(new Error("ipc is gone"));
      await act(async () => {
        releaseStart("session-late");
      });
      await advance(150);
      await pressed;

      // 同期待ちの打ち切りに先を越されると、席は `sync-timeout` が返すので筋が変わる。
      // 寸法を動かした人が席の取り残しと読み違えないよう先に見る。
      expect(stopCore.mock.calls.map((c) => c[1])).not.toContain("sync-timeout");

      // 書き戻した席を返し直さないと、Rust に残ったままになる。
      expect(stopCore.mock.calls).toContainEqual([undefined, "unmount"]);

      // **着地は1本なので、撃ち直しも1本。** 席を指さない停止は書き戻しに乗らない
      // （`keepOrForget` の先頭で降りる）ので、落ち続けても回り続けない。
      await advance(300);
      expect(startCore).toHaveBeenCalledTimes(1);
      expect(stopCore.mock.calls.filter((c) => c[1] === "unmount")).toHaveLength(1);
    },
    SLOW,
  );

  it(
    "effect が張り直されただけなら、席を指さない停止は撃たない",
    async () => {
      tauri = true;
      startCore.mockResolvedValueOnce("s1");

      // **unmount していない。** StrictMode が setup → cleanup → setup を走らせるだけ。
      // unmount したフラグを setup で戻さないと、以後この画面は「unmount された」ものとして扱われる。
      const view = mountAnalysis(adapter("P1", "P1"), { strict: true });
      await act(async () => {
        await view.current.startInfiniteAnalysis();
      });

      let releaseStart: (sessionId: string) => void = () => {};
      startCore.mockImplementationOnce(
        () =>
          new Promise<string>((resolve) => {
            releaseStart = resolve;
          }),
      );
      stopCore.mockImplementation((_sessionId, by) =>
        by === "late-restart" ? Promise.reject(new Error("ipc lost")) : Promise.resolve(),
      );

      await view.setSync(adapter("P2", "P2"));
      await advance(150);
      await view.setSync(adapter("P3", "P2"));
      await advance(150);
      await act(async () => {
        releaseStart("s2");
      });
      await advance(150);

      // 指さない停止は Rust の席を**全部**空けるので、生きている画面へ撃つと
      // 別の経路が取った席まで巻き添えにする。
      expect(stopCore.mock.calls).not.toContainEqual([undefined, "unmount"]);
    },
    SLOW,
  );

  it("解析中にunmount されたら、エンジンのセッションを返す", async () => {
    const view = mountAnalysis(adapter("P1", "P1"));

    await act(async () => {
      await view.current.startInfiniteAnalysis();
    });
    expect(view.current.state.isAnalyzing).toBe(true);

    stopCore.mockClear();
    view.unmount();

    // 返さないと Rust の `active_sessions` に席が残り、以降どの解析も
    // 「Analysis already running」で断られる。エンジンを起動し直すまで戻れない。
    expect(stopCore).toHaveBeenCalledTimes(1);

    // 指さない理由は `docs/state-transitions/analysis.md` ※12。ここで見るのは
    // 「指していないこと」だけ。
    expect(stopCore).toHaveBeenCalledWith(undefined, "unmount");
  });

  it("同期待ちの最中にunmount されたら、待つのをやめる", async () => {
    const view = mountAnalysis(adapter("P1", null));

    let settled = false;
    const done = () => {
      settled = true;
    };
    void view.current.startInfiniteAnalysis().then(done, done);
    await advance(50);

    view.unmount();

    // **上限に届かないうちに見る**（unmount したら待つのをやめる）。合計を上限の半分より
    // 十分下に置くこと——半分まで使うと、遅い機械では抜けていない回まで緑になる。
    await advance(limitMs() * 0.2);

    // 抜けないと、unmount された画面のために `syncedSfen` を上限いっぱい見続ける。
    expect(settled).toBe(true);
    expect(startCore).not.toHaveBeenCalled();
  });

  it("席を受け取った直後、state に載る前にunmount されても、席を返す", async () => {
    let releaseStart: (sessionId: string) => void = () => {};
    startCore.mockImplementation(
      () =>
        new Promise<string>((resolve) => {
          releaseStart = resolve;
        }),
    );

    const view = mountAnalysis(adapter("P1", "P1"));

    // 応答待ちのまま置く（返ってこないので await しない）
    void view.current.startInfiniteAnalysis();
    await advance(50);

    stopCore.mockClear();

    // **`act` で包まない。** 包むと effect が流れて `state` の写しが更新され、
    // 見たい区間——dispatch と unmount が同じバッチに入り、写しが一度も
    // 更新されないままunmount される回——を踏めなくなる。
    releaseStart("session-late");
    await Promise.resolve();

    view.unmount();

    // 席の在処を `state` の写しから導くと、ここで「席は無い」と読んで
    // 何も撃たず、Rust に席が残る。
    expect(stopCore).toHaveBeenCalled();
  });

  it("返せなかった席を握り直して、unmount されたときにもう一度返す", async () => {
    let releaseStart: (sessionId: string) => void = () => {};
    startCore.mockImplementation(
      () =>
        new Promise<string>((resolve) => {
          releaseStart = resolve;
        }),
    );

    const view = mountAnalysis(adapter("P1", "P1"));
    void view.current.startInfiniteAnalysis();
    await advance(50);

    // 止めた後に席が返ってくる。返しにいくが、その停止が届かない。
    await act(async () => {
      await view.current.stopAnalysis();
    });
    stopCore.mockRejectedValueOnce(new Error("ipc is gone"));
    await act(async () => {
      releaseStart("session-late");
    });
    await advance(50);
    expect(stopCore).toHaveBeenCalledWith("session-late", "late-start");

    stopCore.mockClear();
    stopCore.mockResolvedValue("stopped");
    view.unmount();

    // 握り直していないと、席の存在を知る者が居ないまま画面が消える。
    expect(stopCore).toHaveBeenCalledTimes(1);
  });

  it("解析していないままunmount されたら、停止を撃たない", async () => {
    // StrictMode は mount 直後に setup → cleanup → setup を走らせる。
    // ここで撃つと、席を持っていないのに停止が飛ぶ。
    const view = mountAnalysis(adapter("P1", "P1"), { strict: true });
    expect(stopCore).not.toHaveBeenCalled();

    view.unmount();
    expect(stopCore).not.toHaveBeenCalled();
  });

  it("開始の応答がunmount された後に返ってきたら、その席を返す", async () => {
    let releaseStart: (sessionId: string) => void = () => {};
    startCore.mockImplementation(
      () =>
        new Promise<string>((resolve) => {
          releaseStart = resolve;
        }),
    );

    const view = mountAnalysis(adapter("P1", "P1"));

    // 応答待ちのまま置く。await しない（返ってこないので）。
    void view.current.startInfiniteAnalysis();
    await advance(50);

    // unmount した時点ではまだ席を握っていない（開始の応答が返っていない）。
    // 後始末は席の判定で止まる。
    view.unmount();
    stopCore.mockClear();

    await act(async () => {
      releaseStart("session-late");
    });
    await advance(50);

    // 返さないと、誰も見ていない解析が Rust の席に居座り続ける。
    expect(stopCore).toHaveBeenCalledWith("session-late", "late-start");
  });

  it("再開の開始がunmount された後に返ってきたら、その席を返す", async () => {
    let releaseStart: (sessionId: string) => void = () => {};
    startCore.mockResolvedValueOnce("session-1");
    startCore.mockImplementation(
      () =>
        new Promise<string>((resolve) => {
          releaseStart = resolve;
        }),
    );

    const view = mountAnalysis(adapter("P1", "P1"));
    await act(async () => {
      await view.current.startInfiniteAnalysis();
    });

    // 盤とエンジンが揃って進む。再開が走り、開始の応答待ちで止まる。
    await view.setSync(adapter("P2", "P2"));
    await advance(150);

    view.unmount();
    stopCore.mockClear();

    await act(async () => {
      releaseStart("session-2");
    });
    await advance(50);

    // unmount した時点で握っている席は無い——古い方は再開が先に返している。
    // 後始末は席の判定で止まるので、この席を返せるのはここだけ。
    expect(stopCore).toHaveBeenCalledWith("session-2", "late-restart");
  });

  it("同期の追いつきで張ったタイマーを、アンマウントで止める", async () => {
    const view = mountAnalysis(adapter("P1", "P1"));

    await act(async () => {
      await view.current.startInfiniteAnalysis();
    });

    // 盤だけ進める。再開待ちのタイマーが張られ、望む局面が P2 になる。
    await view.setSync(adapter("P2", "P1"));

    // 盤を戻し、同時にエンジンが P2 へ追いつく。局面を見る effect は
    // 「解析済みと同じ局面」で早期 return するので、この回は cleanup を登録しない。
    // 追いつきを見る effect は、そこへタイマーを張る。
    await view.setSync(adapter("P1", "P2"));

    startCore.mockClear();

    view.unmount();

    // unmount した時点の後始末（席を返す停止）は数に入れない。ここで見たいのは
    // 「タイマーが後から動かないこと」だけ。
    stopCore.mockClear();
    await advance(200);

    // 残っていると、unmount された後にエンジンへ go を出し、window の無くなった
    // テスト環境ではタイマー自身が投げる。
    expect(startCore).not.toHaveBeenCalled();
    expect(stopCore).not.toHaveBeenCalled();
  });

  it("同じインスタンスに effect が張り直されても、自動再開は死なない", async () => {
    // StrictMode は setup → cleanup → setup を1つのインスタンスに走らせる。
    // unmount したフラグを cleanup で立てるだけだと、そこで立ったフラグが残る。
    const view = mountAnalysis(adapter("P1", "P1"), { strict: true });

    await act(async () => {
      await view.current.startInfiniteAnalysis();
    });

    startCore.mockClear();

    // 盤とエンジンが揃って1手進む。自動再開が走るはず。
    await view.setSync(adapter("P2", "P2"));
    await advance(400);

    expect(startCore).toHaveBeenCalled();
    expect(view.current.state.isAnalyzing).toBe(true);
  });

  it("停止の応答を待っている間にunmount されたら、そのまま go を出さない", async () => {
    // **待たせている停止を1本ずつ持つ。** 変数1つに上書きしていくと、
    // unmount したときの後始末で撃たれる停止が同じ変数を奪い、下で解いているのが
    // 「再開が待っている停止」でなくなる——再開は止まったままなので
    // テストは通り続けるが、見たかった経路は踏まなくなる。
    const pendingStops: Array<() => void> = [];
    stopCore.mockImplementation(
      () =>
        new Promise<void>((resolve) => {
          pendingStops.push(resolve);
        }),
    );

    const view = mountAnalysis(adapter("P1", "P1"));
    await act(async () => {
      await view.current.startInfiniteAnalysis();
    });

    // 1手進める。再開は「前のセッションの停止待ち」で止まる。
    await view.setSync(adapter("P2", "P2"));
    await advance(150);

    // 再開はここで止まっている
    expect(pendingStops).toHaveLength(1);

    view.unmount();
    startCore.mockClear();

    await act(async () => {
      pendingStops[0]();
    });
    await advance(50);

    expect(startCore).not.toHaveBeenCalled();
  });

  it("再開の応答がunmount された後に返っても、タイマーを張り直さない", async () => {
    let releaseStart: (sessionId: string) => void = () => {};
    startCore.mockResolvedValueOnce("session-1");
    startCore.mockImplementation(
      () =>
        new Promise<string>((resolve) => {
          releaseStart = resolve;
        }),
    );

    const view = mountAnalysis(adapter("P1", "P1"));
    await act(async () => {
      await view.current.startInfiniteAnalysis();
    });

    // 盤とエンジンが揃って進む。再開が走り出し、エンジンの応答待ちで止まる。
    await view.setSync(adapter("P2", "P2"));
    await advance(150);

    // 待っている間にもう1手進む。応答が返った後に張り直す予約だけが積まれる。
    await view.setSync(adapter("P3", "P3"));
    await advance(150);

    view.unmount();

    startCore.mockClear();
    stopCore.mockClear();

    await act(async () => {
      releaseStart("session-2");
    });
    await advance(50);

    expect(startCore).not.toHaveBeenCalled();

    // 撃たれる停止は、返ってきた席を返す1本だけ。**次の再開の前置きではない。**
    // 前置きなら、その後に go が続く。
    expect(stopCore).toHaveBeenCalledTimes(1);
    expect(stopCore).toHaveBeenCalledWith("session-2", "late-restart");
  });
});

/**
 * キャッシュを provider が持つことの要点は「読み手より長生きする」こと。
 * キャッシュそのものの振る舞いは `candidateCache.test.ts` が見る。
 */
describe("AnalysisProvider が渡す候補手のキャッシュ", () => {
  it("読み手が unmount されて作り直されても残る", () => {
    const seen: AnalysisContextType["candidateCache"][] = [];

    function Probe() {
      const { candidateCache } = useAnalysis();
      useEffect(() => {
        seen.push(candidateCache);
      }, [candidateCache]);
      return null;
    }

    const tree = (mounted: boolean) => (
      <AnalysisProvider positionSync={adapter(null, null)}>
        {mounted ? <Probe /> : null}
      </AnalysisProvider>
    );

    const view = render(tree(true));
    seen[0].remember("k", [{ rank: 1, pv_line: [] }]);

    act(() => view.rerender(tree(false)));
    act(() => view.rerender(tree(true)));

    expect(seen).toHaveLength(2);
    expect(seen[1].lookup("k")).toEqual([{ rank: 1, pv_line: [] }]);
  });
});

/**
 * (V3, E9) エンジンが自分で探索を終えた回。
 *
 * **検討の意思は残る**ので `isAnalyzing` は倒れない。倒すと、局面を動かしても読み始めない。
 */
describe("エンジンが自分で探索を終えた回", () => {
  const finalResult: AnalysisResult = { candidates: [{ rank: 1, pv_line: ["2g2f"] }] };

  it("完了になり、候補手が残り、席を握らない", async () => {
    tauri = true;
    const view = mountAnalysis(adapter("P1", "P1"));
    await act(async () => {
      await view.current.startInfiniteAnalysis();
    });

    await act(async () => {
      listeners?.onComplete("session-1", finalResult);
    });

    expect(view.current.state.finished).toBe(true);
    expect(view.current.state.isAnalyzing).toBe(true);
    expect(view.current.state.candidates).toEqual(finalResult.candidates);

    // 席はもう Rust に無い。■ で撃つと、次のエンジンへ裸の `stop` が書かれる
    stopCore.mockClear();
    await act(async () => {
      await view.current.stopAnalysis();
    });
    expect(stopCore).not.toHaveBeenCalled();
    expect(view.current.state.isAnalyzing).toBe(false);
    expect(view.current.state.finished).toBe(false);
  });

  it("局面を動かすと、押さずに読み始める", async () => {
    tauri = true;
    const view = mountAnalysis(adapter("P1", "P1"));
    await act(async () => {
      await view.current.startInfiniteAnalysis();
    });
    await act(async () => {
      listeners?.onComplete("session-1", finalResult);
    });
    startCore.mockClear();
    startCore.mockResolvedValue("session-2");

    await view.setSync(adapter("P2", "P2"));
    await advance(waits().restartDebounceMs * 2);

    expect(startCore).toHaveBeenCalledTimes(1);
    expect(view.current.state.finished).toBe(false);
    expect(view.current.state.analyzedSfen).toBe("P2");
  });

  it("別の席の完了では終わらない", async () => {
    tauri = true;
    const view = mountAnalysis(adapter("P1", "P1"));
    await act(async () => {
      await view.current.startInfiniteAnalysis();
    });

    await act(async () => {
      listeners?.onComplete("session-0", finalResult);
    });

    expect(view.current.state.finished).toBe(false);
  });

  it("開始の応答と同じ描画の中で完了が届いても、候補手が残る", async () => {
    tauri = true;
    let answer: (id: string) => void = () => {};
    startCore.mockImplementation(() => new Promise<string>((resolve) => (answer = resolve)));
    const view = mountAnalysis(adapter("P1", "P1"));
    await act(async () => {
      void view.current.startInfiniteAnalysis();
      await new Promise((r) => setTimeout(r, 10));
    });

    await act(async () => {
      answer("session-1");
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
      listeners?.onComplete("session-1", finalResult);
    });

    expect(view.current.state.finished).toBe(true);
    expect(view.current.state.candidates).toEqual(finalResult.candidates);
  });

  it("完了が先に届いた席は、要らなくなっても停止を撃たない", async () => {
    tauri = true;
    let answer: (id: string) => void = () => {};
    startCore.mockImplementation(() => new Promise<string>((resolve) => (answer = resolve)));
    const view = mountAnalysis(adapter("P1", "P1"));
    await act(async () => {
      void view.current.startInfiniteAnalysis();
      await new Promise((r) => setTimeout(r, 10));
    });
    await act(async () => {
      listeners?.onComplete("session-1", finalResult);
    });

    await act(async () => {
      await view.current.stopAnalysis();
    });
    stopCore.mockClear();
    await act(async () => {
      answer("session-1");
      await new Promise((r) => setTimeout(r, 10));
    });

    expect(stopCore).not.toHaveBeenCalled();
    expect(view.current.state.isAnalyzing).toBe(false);
  });

  it("開始の応答より先に完了が届いても、完了のまま残り、席を握らない", async () => {
    tauri = true;
    let answer: (id: string) => void = () => {};
    startCore.mockImplementation(() => new Promise<string>((resolve) => (answer = resolve)));

    const view = mountAnalysis(adapter("P1", "P1"));
    await act(async () => {
      void view.current.startInfiniteAnalysis();
      await new Promise((r) => setTimeout(r, 10));
    });
    expect(startCore).toHaveBeenCalledTimes(1);

    await act(async () => {
      listeners?.onComplete("session-1", finalResult);
    });
    await act(async () => {
      answer("session-1");
      await new Promise((r) => setTimeout(r, 10));
    });

    expect(view.current.state.isAnalyzing).toBe(true);
    expect(view.current.state.finished).toBe(true);
    expect(view.current.state.candidates).toEqual(finalResult.candidates);

    stopCore.mockClear();
    await act(async () => {
      await view.current.stopAnalysis();
    });
    expect(stopCore).not.toHaveBeenCalled();
  });
});

/**
 * (V3, E11) AC-9: 局面を動かした自動再開の中断に、エンジンが答えない回。
 *
 * **検討の意思は残す。** `応答なし` から戻ったら読み直すため。断りも立てない（語が言う）。
 */
describe("中断に答えない回の自動再開", () => {
  it("上限の直後に答えが来て語が動かなくても、読み直す", async () => {
    const view = mountAnalysis(adapter("P1", "P1"));
    await act(async () => {
      await view.current.startInfiniteAnalysis();
    });
    stopCore.mockResolvedValueOnce("unanswered");
    startCore.mockClear();
    startCore.mockResolvedValue("session-2");

    await view.setSync(adapter("P2", "P2"));
    await advance(waits().restartDebounceMs * 4);

    expect(startCore).toHaveBeenCalledTimes(1);
    expect(view.current.state.analyzedSfen).toBe("P2");
  });

  it("▶ の先頭の返却に答えが無ければ、開始を頼まない", async () => {
    const view = mountAnalysis(adapter("P1", "P1"));
    await act(async () => {
      await view.current.startInfiniteAnalysis();
    });
    stopCore.mockRejectedValueOnce(new Error("ipc is gone"));
    await act(async () => {
      await view.current.stopAnalysis().catch(() => {});
    });
    // Rust は応答より先に `応答なし` を知らせるので、`unanswered` が返る時点で `isReady` は倒れている
    stopCore.mockImplementationOnce(async () => {
      engine = { isReady: false, notReadyReason: "failed" };
      return "unanswered";
    });
    startCore.mockClear();

    await act(async () => {
      await view.current.startInfiniteAnalysis().catch(() => {});
    });
    await advance(waits().restartDebounceMs * 2);

    expect(startCore).not.toHaveBeenCalled();
  });

  it("エンジンが使えなくなったら、次を読み始めず、検討を切らず、断りも立てない", async () => {
    const view = mountAnalysis(adapter("P1", "P1"));
    await act(async () => {
      await view.current.startInfiniteAnalysis();
    });
    stopCore.mockImplementationOnce(async () => {
      engine = { isReady: false, notReadyReason: "failed" };
      return "unanswered";
    });
    startCore.mockClear();

    await view.setSync(adapter("P2", "P2"));
    await advance(waits().restartDebounceMs * 1.2);
    await view.setSync(adapter("P2", "P2"));
    await advance(waits().restartDebounceMs * 4);

    expect(stopCore).toHaveBeenCalledWith("session-1", "restart");
    expect(startCore).not.toHaveBeenCalled();
    expect(view.current.state.isAnalyzing).toBe(true);
    expect(view.current.state.error).toBeNull();
  });
});

/** (V3, E15) `analysis.md` の `(S4/S5, E11)` */
describe("中断が届かなかった回", () => {
  it("▶ の返却を待つ間に棋譜を閉じて開き直したら、答えが無くても検討を立て直さない", async () => {
    const view = mountAnalysis(adapter("P1", "P1"));
    await act(async () => {
      await view.current.startInfiniteAnalysis();
    });
    stopCore.mockRejectedValueOnce(new Error("ipc is gone"));
    await act(async () => {
      await view.current.stopAnalysis().catch(() => {});
    });
    let answer: () => void = () => {};
    stopCore.mockImplementationOnce(
      () => new Promise((resolve) => (answer = () => resolve("unanswered"))),
    );
    startCore.mockClear();

    let pressed: Promise<void> = Promise.resolve();
    await act(async () => {
      pressed = view.current.startInfiniteAnalysis();
    });
    await view.setSync(adapter(null, null));
    await view.setSync(adapter("P1", "P1"));
    await act(async () => {
      answer();
      await pressed;
    });
    await advance(waits().restartDebounceMs * 2);

    expect(view.current.state.isAnalyzing).toBe(false);
    expect(startCore).not.toHaveBeenCalled();
  });

  it("返却の答えが無い局面を ▶ で保留しても、答えが来たら同じ局面を読み直す", async () => {
    const view = mountAnalysis(adapter("P1", "P1"));
    await act(async () => {
      await view.current.startInfiniteAnalysis();
    });

    // 棋譜を閉じたときの返却が2本とも落ち、席を握ったまま停止中になる
    stopCore.mockRejectedValue(new Error("ipc is gone"));
    await view.setSync(adapter(null, null));
    await advance(50);
    await view.setSync(adapter("P1", "P1"));
    await advance(waits().restartDebounceMs * 2);
    expect(view.current.state.isAnalyzing).toBe(false);

    // 開き直して ▶。返却に答えが無いので検討の意思だけ残る。答えは同じ描画にまとめられ、`isReady` は動かない
    stopCore.mockReset();
    stopCore.mockResolvedValueOnce("unanswered");
    stopCore.mockResolvedValue("stopped");
    startCore.mockClear();
    startCore.mockResolvedValue("session-2");
    await act(async () => {
      await view.current.startInfiniteAnalysis();
    });
    await advance(waits().restartDebounceMs * 4);

    expect(startCore).toHaveBeenCalledTimes(1);
    expect(view.current.state.analyzedSfen).toBe("P1");

    await act(async () => {
      await view.current.stopAnalysis();
    });
    expect(stopCore).toHaveBeenLastCalledWith("session-2", "stop");
  });

  it("■ が届かなければ応答なしにする", async () => {
    const view = mountAnalysis(adapter("P1", "P1"));
    await act(async () => {
      await view.current.startInfiniteAnalysis();
    });

    stopCore.mockRejectedValueOnce(new Error("ipc is gone"));
    await act(async () => {
      await view.current.stopAnalysis().catch(() => {});
    });

    expect(reportUnreachable).toHaveBeenCalledTimes(1);
    expect(view.current.state.error).toBeNull();
  });

  it("再開の途中で届かなければ応答なしにし、検討を切らず、読み始めない", async () => {
    const view = mountAnalysis(adapter("P1", "P1"));
    await act(async () => {
      await view.current.startInfiniteAnalysis();
    });
    stopCore.mockRejectedValueOnce(new Error("ipc is gone"));
    startCore.mockClear();

    await view.setSync(adapter("P2", "P2"));
    await advance(waits().restartDebounceMs * 2);

    expect(reportUnreachable).toHaveBeenCalledTimes(1);
    expect(startCore).not.toHaveBeenCalled();
    expect(view.current.state.isAnalyzing).toBe(true);
    expect(view.current.state.error).toBeNull();
  });

  it("往復の間にエンジンが替わっていたら、新しいエンジンを応答なしにしない", async () => {
    const view = mountAnalysis(adapter("P1", "P1"));
    await act(async () => {
      await view.current.startInfiniteAnalysis();
    });
    let refuse: (e: Error) => void = () => {};
    stopCore.mockImplementationOnce(() => new Promise((_, reject) => (refuse = reject)));
    let pressed: Promise<void> = Promise.resolve();
    await act(async () => {
      pressed = view.current.stopAnalysis().catch(() => {});
    });

    // 落ちて戻る。前のエンジンへの停止は飛んだまま
    engine = { isReady: false, notReadyReason: "starting" };
    await view.setSync(adapter("P1", "P1"));
    engine = { isReady: true, notReadyReason: null };
    await view.setSync(adapter("P1", "P1"));

    await act(async () => {
      refuse(new Error("ipc is gone"));
      await pressed;
    });

    expect(reportUnreachable).not.toHaveBeenCalled();
  });

  it("次の局面が保留されていても、届かなかった回に読み始めない", async () => {
    const view = mountAnalysis(adapter("P1", "P1"));
    await act(async () => {
      await view.current.startInfiniteAnalysis();
    });
    let refuse: (e: Error) => void = () => {};
    stopCore.mockImplementationOnce(() => new Promise((_, reject) => (refuse = reject)));
    startCore.mockClear();

    await view.setSync(adapter("P2", "P2"));
    await advance(waits().restartDebounceMs * 2);
    await view.setSync(adapter("P3", "P3"));
    await advance(waits().restartDebounceMs * 2);
    // `engine` の変化は再描画で provider に届く。`refuse` の後に描画すると、`finally` が張る
    // 0ms の再試行と順序が競り、再試行が先に起きれば下のテストの筋へ入って読み始める。
    engine = { isReady: false, notReadyReason: "failed" };
    await view.setSync(adapter("P3", "P3"));
    await act(async () => {
      refuse(new Error("ipc is gone"));
    });
    await advance(waits().restartDebounceMs * 2);

    expect(startCore).not.toHaveBeenCalled();
  });

  it("返却が落ちても次の局面が保留されていれば、返し直せたときに読み始める", async () => {
    const view = mountAnalysis(adapter("P1", "P1"));
    await act(async () => {
      await view.current.startInfiniteAnalysis();
    });
    let refuse: (e: Error) => void = () => {};
    stopCore.mockImplementationOnce(() => new Promise((_, reject) => (refuse = reject)));
    startCore.mockClear();

    await view.setSync(adapter("P2", "P2"));
    await advance(waits().restartDebounceMs * 2);
    await view.setSync(adapter("P3", "P3"));
    await advance(waits().restartDebounceMs * 2);
    await act(async () => {
      refuse(new Error("ipc is gone"));
    });
    await advance(waits().restartDebounceMs * 2);

    expect(startCore).toHaveBeenCalledTimes(1);
    expect(reportUnreachable).not.toHaveBeenCalled();
    expect(view.current.state.analyzedSfen).toBe("P3");
  });

  it("保留の局面で返し直しても届かなければ、応答なしにして読み始めない", async () => {
    const view = mountAnalysis(adapter("P1", "P1"));
    await act(async () => {
      await view.current.startInfiniteAnalysis();
    });
    let refuse: (e: Error) => void = () => {};
    stopCore.mockImplementationOnce(() => new Promise((_, reject) => (refuse = reject)));
    startCore.mockClear();

    await view.setSync(adapter("P2", "P2"));
    await advance(waits().restartDebounceMs * 2);
    await view.setSync(adapter("P3", "P3"));
    await advance(waits().restartDebounceMs * 2);
    stopCore.mockRejectedValueOnce(new Error("ipc is gone"));
    await act(async () => {
      refuse(new Error("ipc is gone"));
    });
    await advance(waits().restartDebounceMs * 2);

    expect(startCore).not.toHaveBeenCalled();
    expect(reportUnreachable).toHaveBeenCalledTimes(1);
    expect(view.current.state.isAnalyzing).toBe(true);
  });
});

/** (V3, E4) (V4, E10) AC-8、(V3, E14) AC-21 */
describe("中断と棋譜を閉じる回", () => {
  it("■ の後、止まるまで検討中のまま押せず、止まったら待機中", async () => {
    const view = mountAnalysis(adapter("P1", "P1"));
    await act(async () => {
      await view.current.startInfiniteAnalysis();
    });
    let answer: () => void = () => {};
    stopCore.mockImplementationOnce(
      () => new Promise((resolve) => (answer = () => resolve("stopped"))),
    );

    await act(async () => {
      void view.current.stopAnalysis();
    });
    expect(view.current.state.isAnalyzing).toBe(true);
    expect(view.current.state.stopping).toBe(true);

    await act(async () => {
      answer();
    });
    expect(view.current.state.isAnalyzing).toBe(false);
    expect(view.current.state.stopping).toBe(false);
  });

  it("検討中に棋譜を閉じて開き直すと、待機中で読み始めない", async () => {
    const view = mountAnalysis(adapter("P1", "P1"));
    await act(async () => {
      await view.current.startInfiniteAnalysis();
    });
    startCore.mockClear();

    await view.setSync(adapter(null, null));
    await view.setSync(adapter("P1", "P1"));
    await advance(waits().restartDebounceMs * 2);

    expect(view.current.state.isAnalyzing).toBe(false);
    expect(startCore).not.toHaveBeenCalled();
    expect(stopCore).toHaveBeenCalledWith("session-1", "no-position");
  });

  it("検討完了で棋譜を閉じて開き直しても、読み始めない", async () => {
    tauri = true;
    const view = mountAnalysis(adapter("P1", "P1"));
    await act(async () => {
      await view.current.startInfiniteAnalysis();
    });
    await act(async () => {
      listeners?.onComplete("session-1", oneCandidate);
    });
    startCore.mockClear();

    await view.setSync(adapter(null, null));
    await view.setSync(adapter("P1", "P1"));
    await advance(waits().restartDebounceMs * 2);

    expect(view.current.state.isAnalyzing).toBe(false);
    expect(startCore).not.toHaveBeenCalled();
  });

  it("エンジンが居ない間に棋譜を閉じても、検討は入っていない状態に戻る", async () => {
    const view = mountAnalysis(adapter("P1", "P1"));
    await act(async () => {
      await view.current.startInfiniteAnalysis();
    });
    engine = { isReady: false, notReadyReason: "failed" };
    await view.setSync(adapter("P1", "P1"));

    await view.setSync(adapter(null, null));

    expect(view.current.state.isAnalyzing).toBe(false);
  });
});

/** (V3, E15): `go` の直前の書き込みが落ちた回 */
describe("開始がエンジンへ届かなかった回", () => {
  const unreachable = { unreachable: true, message: "stalled" };

  it("自動再開なら応答なしにし、検討を切らず、断りも立てない", async () => {
    const view = mountAnalysis(adapter("P1", "P1"));
    await act(async () => {
      await view.current.startInfiniteAnalysis();
    });
    startCore.mockRejectedValueOnce(unreachable);

    await view.setSync(adapter("P2", "P2"));
    await advance(waits().restartDebounceMs * 2);

    expect(reportUnreachable).toHaveBeenCalledTimes(1);
    expect(view.current.state.isAnalyzing).toBe(true);
    expect(view.current.state.error).toBeNull();
  });

  it("▶ でも断りを立てず、検討の意思を残す", async () => {
    startCore.mockRejectedValueOnce(unreachable);
    const view = mountAnalysis(adapter("P1", "P1"));

    await act(async () => {
      await view.current.startInfiniteAnalysis();
    });

    expect(reportUnreachable).toHaveBeenCalledTimes(1);
    expect(view.current.state.error).toBeNull();
    expect(view.current.state.isAnalyzing).toBe(true);
  });
});

/** (V3, E8) AC-18 */
describe("検討中に局面を続けて動かす回", () => {
  it("検討中のまま、最後の局面だけを読む", async () => {
    const view = mountAnalysis(adapter("P1", "P1"));
    await act(async () => {
      await view.current.startInfiniteAnalysis();
    });
    startCore.mockClear();
    startCore.mockResolvedValue("session-2");

    await view.setSync(adapter("P2", "P2"));
    await view.setSync(adapter("P3", "P3"));
    await view.setSync(adapter("P4", "P4"));
    expect(view.current.state.isAnalyzing).toBe(true);
    await advance(waits().restartDebounceMs * 2);

    expect(startCore).toHaveBeenCalledTimes(1);
    expect(view.current.state.analyzedSfen).toBe("P4");
    expect(view.current.state.isAnalyzing).toBe(true);
  });
});

/** 検討の意思。`engine-standardization.md` の (V1, E3) (V1, E5) (V1, E7) (V1, E2) (V7, E13) (V8, E13) (V3, E1) */
describe("検討の意思", () => {
  const backToReady = async (view: ReturnType<typeof mountAnalysis>) => {
    engine = { isReady: true, notReadyReason: null };
    await view.setSync(adapter("P1", "P1"));
    await advance(waits().restartDebounceMs * 2);
  };

  it("起動中に ▶ を押すと断らず、起動が終わると押し直さずに読み始める", async () => {
    engine = { isReady: false, notReadyReason: "starting" };
    const view = mountAnalysis(adapter("P1", null));

    await act(async () => {
      await view.current.startInfiniteAnalysis();
    });
    expect(view.current.state.isAnalyzing).toBe(true);
    expect(view.current.state.error).toBeNull();
    expect(startCore).not.toHaveBeenCalled();

    await backToReady(view);

    expect(startCore).toHaveBeenCalledTimes(1);
    expect(view.current.state.analyzedSfen).toBe("P1");
  });

  it("起動中に ■ を押すと意思が下り、起動しても読まない", async () => {
    engine = { isReady: false, notReadyReason: "starting" };
    const view = mountAnalysis(adapter("P1", null));
    await act(async () => {
      await view.current.startInfiniteAnalysis();
    });

    await act(async () => {
      await view.current.stopAnalysis();
    });
    await backToReady(view);

    expect(startCore).not.toHaveBeenCalled();
    expect(view.current.state.isAnalyzing).toBe(false);
  });

  it.each(["failed", "starting"] as const)(
    "%s を経て戻ると、同じ局面を押し直さずに読み直す",
    async (reason) => {
      const view = mountAnalysis(adapter("P1", "P1"));
      await act(async () => {
        await view.current.startInfiniteAnalysis();
      });
      startCore.mockClear();
      startCore.mockResolvedValue("session-2");

      engine = { isReady: false, notReadyReason: reason };
      await view.setSync(adapter("P1", "P1"));
      expect(view.current.state.isAnalyzing).toBe(true);

      await backToReady(view);

      expect(startCore).toHaveBeenCalledTimes(1);
    },
  );

  it.each(["no-engine", "cancelled"] as const)("%s になったら意思が下りる", async (reason) => {
    const view = mountAnalysis(adapter("P1", "P1"));
    await act(async () => {
      await view.current.startInfiniteAnalysis();
    });
    startCore.mockClear();

    engine = { isReady: false, notReadyReason: reason };
    await view.setSync(adapter("P1", "P1"));
    expect(view.current.state.isAnalyzing).toBe(false);

    await backToReady(view);
    expect(startCore).not.toHaveBeenCalled();
  });
});

/** (V2, E3) AC-7 */
describe("▶ を押した時点", () => {
  it("席が返る前に語が変わり、席が返っても自動再開と重ならず、断られたら戻る", async () => {
    let answer: (id: string) => void = () => {};
    startCore.mockImplementationOnce(() => new Promise((resolve) => (answer = resolve)));
    const view = mountAnalysis(adapter("P1", "P1"));

    await act(async () => {
      void view.current.startInfiniteAnalysis();
      await new Promise((r) => setTimeout(r, 10));
    });
    expect(view.current.state.starting).toBe(true);
    expect(view.current.state.isAnalyzing).toBe(false);

    await act(async () => {
      answer("session-1");
      await new Promise((r) => setTimeout(r, 10));
    });
    expect(view.current.state.starting).toBe(false);
    expect(view.current.state.isAnalyzing).toBe(true);
    await advance(waits().restartDebounceMs * 2);
    expect(startCore).toHaveBeenCalledTimes(1);
  });

  it("断られたら語が戻る", async () => {
    startCore.mockRejectedValueOnce(new Error("Analysis already running"));
    const view = mountAnalysis(adapter("P1", "P1"));

    await act(async () => {
      await view.current.startInfiniteAnalysis().catch(() => {});
    });

    expect(view.current.state.starting).toBe(false);
    expect(view.current.state.isAnalyzing).toBe(false);
  });
});

/** レビューの指摘の回 */
describe("▶ と語の食い違い", () => {
  it("席が返る前の ■ で開始を打ち切る", async () => {
    let answer: (id: string) => void = () => {};
    startCore.mockImplementationOnce(() => new Promise((resolve) => (answer = resolve)));
    const view = mountAnalysis(adapter("P1", "P1"));
    await act(async () => {
      void view.current.startInfiniteAnalysis();
      await new Promise((r) => setTimeout(r, 10));
    });

    await act(async () => {
      await view.current.stopAnalysis();
    });
    await act(async () => {
      answer("session-1");
      await new Promise((r) => setTimeout(r, 10));
    });

    expect(view.current.state.isAnalyzing).toBe(false);
    expect(view.current.state.starting).toBe(false);
    expect(stopCore).toHaveBeenCalledWith("session-1", "late-start");
  });

  it("同じ文で断られても、押すたびに断りが立て直される", async () => {
    startCore.mockRejectedValue(new Error("Analysis already running"));
    const view = mountAnalysis(adapter("P1", "P1"));
    for (let i = 0; i < 2; i++) {
      await act(async () => {
        await view.current.startInfiniteAnalysis().catch(() => {});
      });
    }

    expect(view.current.state.error).toBe(START_REFUSED_MESSAGE);
  });

  it("エンジンが戻ったら断りが消える", async () => {
    startCore.mockRejectedValueOnce(new Error("Analysis already running"));
    const view = mountAnalysis(adapter("P1", "P1"));
    await act(async () => {
      await view.current.startInfiniteAnalysis().catch(() => {});
    });
    expect(view.current.state.error).toBe(START_REFUSED_MESSAGE);

    engine = { isReady: false, notReadyReason: "starting" };
    await view.setSync(adapter("P1", "P1"));
    engine = { isReady: true, notReadyReason: null };
    await view.setSync(adapter("P1", "P1"));

    expect(view.current.state.error).toBeNull();
  });

  it("▶ の往復中にエンジンが終わっても断らず、意思を残す", async () => {
    let answer: (id: string) => void = () => {};
    startCore.mockImplementationOnce(() => new Promise((resolve) => (answer = resolve)));
    const view = mountAnalysis(adapter("P1", "P1"));
    await act(async () => {
      void view.current.startInfiniteAnalysis();
      await new Promise((r) => setTimeout(r, 10));
    });

    engine = { isReady: false, notReadyReason: "failed" };
    await view.setSync(adapter("P1", "P1"));
    await act(async () => {
      answer("dead");
      await new Promise((r) => setTimeout(r, 10));
    });

    expect(view.current.state.error).toBeNull();
    expect(view.current.state.isAnalyzing).toBe(true);
  });

  it("▶ の先頭の返却が届かなくても意思を残す", async () => {
    const view = mountAnalysis(adapter("P1", "P1"));
    await act(async () => {
      await view.current.startInfiniteAnalysis();
    });
    stopCore.mockRejectedValueOnce(new Error("ipc is gone"));
    await act(async () => {
      await view.current.stopAnalysis().catch(() => {});
    });
    stopCore.mockRejectedValueOnce(new Error("ipc is gone"));

    await act(async () => {
      await view.current.startInfiniteAnalysis().catch(() => {});
    });

    expect(view.current.state.isAnalyzing).toBe(true);
  });
});
