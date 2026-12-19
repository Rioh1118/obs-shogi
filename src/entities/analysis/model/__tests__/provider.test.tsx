// @vitest-environment happy-dom
import { describe, expect, it, vi, afterEach, beforeEach } from "vitest";
import { act, cleanup, render } from "@testing-library/react";
import { StrictMode, useEffect } from "react";

import { AnalysisProvider } from "@/entities/analysis/model/provider";
import { useAnalysis, useAnalysisStatus } from "@/entities/analysis/model/useAnalysis";
import { shortenWaits, waits } from "@/entities/analysis/model/waits";
import type { AnalysisContextType } from "@/entities/analysis/model/types";
import type {
  AnalysisResult,
  EngineNotReadyReason,
  EnginePhase,
  EngineRuntimeConfig,
} from "@/entities/engine";
import { runtimeKeyOf } from "@/entities/engine";
import { lookupCachedCandidates } from "@/entities/analysis/lib/candidateCacheKey";
import {
  LISTENERS_FAILED_MESSAGE,
  RESTART_FAILED_MESSAGE,
  START_REFUSED_MESSAGE,
} from "@/entities/analysis/model/refusals";

const startCore = vi.fn<(sfen: string) => Promise<string>>();
const reportUnreachable = vi.fn<() => void>();
const stopCore = vi.fn<(sessionId?: string, by?: string) => Promise<"stopped" | "unanswered">>();

// リスナを実際に登録させたい回だけ true にする。既定を true にすると、
// 全部の回で登録と解除が挟まって、見たい経路が長くなる。
let tauri = false;
vi.mock("@tauri-apps/api/core", () => ({ isTauri: () => tauri }));
vi.mock("@/entities/analysis/api/tauri", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/entities/analysis/api/tauri")>();
  return {
    ...actual,
    startAnalysis: (sfen: string) => startCore(sfen),
    stopAnalysis: (sessionId?: string, by?: string) => stopCore(sessionId, by),
  };
});

/** エンジンの状態。起動が通ったかは `phase`、検討の意思を下ろすかは `notReadyReason` が決める */
let engine: { phase: EnginePhase; notReadyReason: EngineNotReadyReason | null } = {
  phase: "ready",
  notReadyReason: null,
};
/** 動いているエンジンの起動の設定。開始のときに読んだエンジンとして記される */
let activeRuntime: EngineRuntimeConfig | null = null;
vi.mock("@/entities/engine", async (importOriginal) => ({
  runtimeKeyOf: (await importOriginal<typeof import("@/entities/engine")>()).runtimeKeyOf,
  useEngine: () => ({
    notReadyReason: engine.notReadyReason,
    reportUnreachable,
    state: { phase: engine.phase, activeRuntime },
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

/** Rust の `StartRefusal` の3種 */
const noEngine = {
  unreachable: false,
  noEngine: true,
  message: "the analysis engine is not running",
};
const unreachable = { unreachable: true, noEngine: false, message: "the engine has not answered" };
const refused = { unreachable: false, noEngine: false, message: "Position setting failed" };

/** 実時間を進める。間引きのタイマーは実時計で張る */
const advance = (ms: number) => act(async () => void (await new Promise((r) => setTimeout(r, ms))));

/**
 * 縮めた寸法（`shortenWaits`）。数字も比も写さない。写すと片方だけ動かせる。
 * 間引きを跨ぐ待ちだけをここから導く。
 */
const flushMs = () => waits().resultFlushMs;
/** 盤を動かした後、局面の追従が開始を頼むまで待つ */
const settle = () => advance(waits().restartDebounceMs * 3);

function mountAnalysis(initialSfen: string | null, { strict = false } = {}) {
  const seen: AnalysisContextType[] = [];
  let sfen = initialSfen;

  function Probe() {
    const analysis = useAnalysis();
    useEffect(() => {
      seen.push(analysis);
    });
    return null;
  }

  const tree = () => {
    const provider = (
      <AnalysisProvider currentSfen={sfen}>
        <Probe />
      </AnalysisProvider>
    );
    return strict ? <StrictMode>{provider}</StrictMode> : provider;
  };

  const utils = render(tree());
  return {
    /** 盤の局面を変える */
    async setSfen(next: string | null) {
      sfen = next;
      await act(async () => {
        utils.rerender(tree());
      });
    },
    /** `engine` を書き換えた後に描き直し、provider へ届ける */
    async rerender() {
      await act(async () => {
        utils.rerender(tree());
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

type View = ReturnType<typeof mountAnalysis>;

const press = (view: View) =>
  act(async () => {
    await view.current.startAnalysis();
  });

const pressQuietly = (view: View) =>
  act(async () => {
    await view.current.startAnalysis().catch(() => {});
  });

/** ▶ を押し、応答を待たずに戻る。`starting` の間を見る回に使う */
const pressWithoutWaiting = (view: View) =>
  act(async () => {
    void view.current.startAnalysis().catch(() => {});
    await new Promise((r) => setTimeout(r, 10));
  });

const stop = (view: View) =>
  act(async () => {
    await view.current.stopAnalysis();
  });

/** 投げた値を返す。`act` が返すのは `Promise` ではないので、外で `.catch` を繋がない */
async function thrownBy(run: () => Promise<void>): Promise<unknown> {
  let thrown: unknown = null;
  await act(async () => {
    await run().catch((e: unknown) => {
      thrown = e;
    });
  });
  return thrown;
}

/** 次の開始の応答を手で返す。返すまで開始は Rust の中で止まっている */
function holdNextStart() {
  const handle = { answer: (_: string) => {}, refuse: (_: unknown) => {} };
  startCore.mockImplementationOnce(
    () =>
      new Promise<string>((resolve, reject) => {
        handle.answer = resolve;
        handle.refuse = reject;
      }),
  );
  return handle;
}

/** エンジンを起動が通っていない状態にする。`reason` は検討の意思を下ろすかを決める */
async function engineDown(
  view: View,
  phase: EnginePhase = "initializing",
  reason: EngineNotReadyReason = "starting",
) {
  engine = { phase, notReadyReason: reason };
  await view.rerender();
}

async function engineUp(view: View) {
  engine = { phase: "ready", notReadyReason: null };
  await view.rerender();
}

let restoreWaits: () => void = () => {};
beforeEach(() => {
  restoreWaits = shortenWaits();
  activeRuntime = null;
  tauri = false;
  listeners = null;
  listenerSetupFails = false;
  engine = { phase: "ready", notReadyReason: null };
  startCore.mockReset();
  stopCore.mockReset();
  reportUnreachable.mockReset();
  startCore.mockResolvedValue("session-1");
  stopCore.mockResolvedValue("stopped");
});
afterEach(() => {
  restoreWaits();
});

// 自動 cleanup は入っていない（`vite.config.ts` の test に setup ファイルが無い）。アンマウントせずに
// 次のテストへ渡すと、前のテストのタイマーが後のテストの中で開始を頼む。
afterEach(cleanup);

describe("AnalysisProvider の開始", () => {
  it("▶ で盤の局面を Rust へ渡し、セッションを持って検討中になる", async () => {
    const view = mountAnalysis("P1");

    await press(view);

    expect(startCore).toHaveBeenCalledExactlyOnceWith("P1");
    expect(view.current.state.isAnalyzing).toBe(true);
    expect(view.current.state.analyzedSfen).toBe("P1");
    expect(view.current.state.error).toBeNull();
  });

  it("読む局面が無ければ、断りを立てずに投げ、開始を頼まない", async () => {
    const view = mountAnalysis(null);

    expect(await thrownBy(() => view.current.startAnalysis())).toBeInstanceOf(Error);

    expect(startCore).not.toHaveBeenCalled();
    expect(view.current.state.error).toBeNull();
  });

  it("応答待ちの間に押し直しても、開始は1本にする", async () => {
    const start = holdNextStart();
    const view = mountAnalysis("P1");

    await pressWithoutWaiting(view);
    await pressWithoutWaiting(view);
    expect(startCore).toHaveBeenCalledTimes(1);

    await act(async () => {
      start.answer("session-1");
    });
    expect(view.current.state.isAnalyzing).toBe(true);
  });

  it("開始の応答より早く届いた info を、応答の後に出す", async () => {
    tauri = true;
    const start = holdNextStart();
    const view = mountAnalysis("P1");
    await pressWithoutWaiting(view);

    // セッションを持つ前に最初の `info` が届く。Rust はセッションを作った時点で配り始める。
    await act(async () => {
      listeners?.onUpdate("session-1", oneCandidate);
    });
    // 間引きのタイマーが、開始の応答より先に起きる。
    await advance(flushMs() * 3);
    await act(async () => {
      start.answer("session-1");
    });
    await advance(flushMs() * 3);

    // 出し直さないと、次の `info` が来るまで「検討中」のまま空のペインが残る
    expect(view.current.state.candidates).toHaveLength(1);
  });

  it("▶ で始め直したら、前の局面の候補手を出さない", async () => {
    tauri = true;
    const view = mountAnalysis("P1");
    await press(view);
    await act(async () => {
      listeners?.onUpdate("session-1", oneCandidate);
    });
    await advance(flushMs() * 3);
    expect(view.current.state.candidates).toHaveLength(1);

    // ■ の後も候補手は残る（停止中の表示に使う）
    await stop(view);
    startCore.mockResolvedValueOnce("session-2");
    await view.setSfen("P2");
    await press(view);

    // 消さないと P1 の評価値と読み筋が P2 の解析結果として出て、provider がキャッシュへ焼き付ける
    expect(view.current.state.analyzedSfen).toBe("P2");
    expect(view.current.state.candidates).toHaveLength(0);
  });

  it("セッションが返った時点で動いているエンジンを、読んでいる局面と組で記す", async () => {
    activeRuntime = { enginePath: "/e/a", evalPath: null, book: null, values: {} };
    const view = mountAnalysis("P1");

    await press(view);

    expect(view.current.state.analyzedSfen).toBe("P1");
    expect(view.current.state.analyzedEngineKey).toBe(runtimeKeyOf(activeRuntime));
  });
});

/** (V2, E3) AC-7 */
describe("▶ を押した時点", () => {
  it("セッションが返る前に語が変わり、セッションが返っても局面の追従と重ならない", async () => {
    const start = holdNextStart();
    const view = mountAnalysis("P1");

    await pressWithoutWaiting(view);
    expect(view.current.state.starting).toBe(true);
    expect(view.current.state.isAnalyzing).toBe(false);

    await act(async () => {
      start.answer("session-1");
    });
    expect(view.current.state.starting).toBe(false);
    expect(view.current.state.isAnalyzing).toBe(true);
    await settle();
    expect(startCore).toHaveBeenCalledTimes(1);
  });

  it("断られたら語が戻る", async () => {
    startCore.mockRejectedValueOnce(refused);
    const view = mountAnalysis("P1");

    await pressQuietly(view);

    expect(view.current.state.starting).toBe(false);
    expect(view.current.state.isAnalyzing).toBe(false);
  });
});

/** ※15 の断りの分岐。断りの3種（エンジンが無い、書けない、それ以外）を見る */
describe("開始の断り", () => {
  it("Rust が断ったら、断りを立てて投げる", async () => {
    startCore.mockRejectedValueOnce(refused);
    const view = mountAnalysis("P1");

    expect(await thrownBy(() => view.current.startAnalysis())).toBe(refused);

    expect(view.current.state.error).toBe(START_REFUSED_MESSAGE);
    expect(view.current.state.isAnalyzing).toBe(false);
  });

  it("同じ文で断られても、押すたびに断りが立て直される", async () => {
    startCore.mockRejectedValue(refused);
    const view = mountAnalysis("P1");
    await pressQuietly(view);
    expect(view.current.state.error).toBe(START_REFUSED_MESSAGE);

    await pressWithoutWaiting(view);
    await advance(10);

    expect(startCore).toHaveBeenCalledTimes(2);
    expect(view.current.state.error).toBe(START_REFUSED_MESSAGE);
  });

  it("エンジンが戻ったら断りが消える", async () => {
    startCore.mockRejectedValueOnce(refused);
    const view = mountAnalysis("P1");
    await pressQuietly(view);
    expect(view.current.state.error).toBe(START_REFUSED_MESSAGE);

    await engineDown(view);
    await engineUp(view);

    expect(view.current.state.error).toBeNull();
  });

  it("局面の追従が断られたら、検討を切って再開の断りを立てる", async () => {
    const view = mountAnalysis("P1");
    await press(view);
    startCore.mockRejectedValueOnce(refused);

    await view.setSfen("P2");
    await settle();

    expect(view.current.state.error).toBe(RESTART_FAILED_MESSAGE);
    expect(view.current.state.isAnalyzing).toBe(false);
  });

  it("エンジンが無いと断られたら、断りを立てずに検討の意思を残す", async () => {
    startCore.mockRejectedValueOnce(noEngine);
    const view = mountAnalysis("P1");

    await press(view);

    expect(view.current.state.error).toBeNull();
    expect(view.current.state.isAnalyzing).toBe(true);
    expect(reportUnreachable).not.toHaveBeenCalled();
  });

  it("エンジンを待つ間は頼まず、起動が通ったら同じ局面でもう一度頼む", async () => {
    startCore.mockRejectedValueOnce(noEngine);
    const view = mountAnalysis("P1");
    await press(view);

    // 起動が通るまでは何度頼んでも同じ断りが返る
    await settle();
    expect(startCore).toHaveBeenCalledTimes(1);

    await engineDown(view);
    await engineUp(view);
    await settle();

    expect(startCore).toHaveBeenCalledTimes(2);
    expect(startCore).toHaveBeenLastCalledWith("P1");
    expect(view.current.state.analyzedSfen).toBe("P1");
  });

  it("エンジンを待つ間に盤が動いたら、起動が通ったときに動いた先の局面で頼む", async () => {
    startCore.mockRejectedValueOnce(noEngine);
    const view = mountAnalysis("P1");
    await press(view);

    await view.setSfen("P2");
    await settle();
    expect(startCore).toHaveBeenCalledTimes(1);

    await engineDown(view);
    await engineUp(view);
    await settle();

    expect(startCore).toHaveBeenCalledTimes(2);
    expect(startCore).toHaveBeenLastCalledWith("P2");
    expect(view.current.state.analyzedSfen).toBe("P2");
  });

  it("エンジンが無いと断られた往復の間に起動が通っていたら、待たずにもう一度頼む", async () => {
    engine = { phase: "initializing", notReadyReason: "starting" };
    const start = holdNextStart();
    const view = mountAnalysis("P1");
    await pressWithoutWaiting(view);

    // ▶ の応答待ちに起動が通る。検討の意思はまだ立っていないので、起動の側はもう一度は頼まない
    await engineUp(view);
    await act(async () => {
      start.refuse(noEngine);
    });
    await settle();

    expect(startCore).toHaveBeenCalledTimes(2);
    expect(view.current.state.analyzedSfen).toBe("P1");
  });

  it("▶ の往復の間にエンジンが落ちたら、断らず意思を残し、次のエンジンでもう一度頼む", async () => {
    const start = holdNextStart();
    const view = mountAnalysis("P1");
    await pressWithoutWaiting(view);

    await engineDown(view);
    await engineUp(view);
    await act(async () => {
      start.refuse(refused);
    });
    await settle();

    expect(view.current.state.error).toBeNull();
    expect(view.current.state.isAnalyzing).toBe(true);
    expect(startCore).toHaveBeenCalledTimes(2);
  });
});

/** (V3, E15): エンジンへ書けなかった回 */
describe("開始がエンジンへ届かなかった回", () => {
  it("▶ でも断りを立てず、検討の意思を残し、応答なしから戻ったら読み直す", async () => {
    startCore.mockRejectedValueOnce(unreachable);
    const view = mountAnalysis("P1");

    await press(view);
    expect(reportUnreachable).toHaveBeenCalledTimes(1);
    expect(view.current.state.error).toBeNull();
    expect(view.current.state.isAnalyzing).toBe(true);

    await settle();
    expect(startCore).toHaveBeenCalledTimes(1);

    await engineDown(view, "unresponsive", "failed");
    await engineUp(view);
    await settle();

    expect(startCore).toHaveBeenCalledTimes(2);
    expect(view.current.state.analyzedSfen).toBe("P1");
  });

  it("局面の追従なら応答なしにし、検討を切らず、断りも立てない", async () => {
    const view = mountAnalysis("P1");
    await press(view);
    startCore.mockRejectedValueOnce(unreachable);

    await view.setSfen("P2");
    await settle();

    expect(reportUnreachable).toHaveBeenCalledTimes(1);
    expect(view.current.state.isAnalyzing).toBe(true);
    expect(view.current.state.error).toBeNull();
  });

  it("往復の間にエンジンが替わっていたら、新しいエンジンを応答なしにしない", async () => {
    const start = holdNextStart();
    const view = mountAnalysis("P1");
    await pressWithoutWaiting(view);

    await engineDown(view);
    await engineUp(view);
    await act(async () => {
      start.refuse(unreachable);
    });

    expect(reportUnreachable).not.toHaveBeenCalled();
  });
});

/** (V3, E8) AC-18 */
describe("検討中に局面を続けて動かす回", () => {
  it("検討中のまま、最後の局面だけを読む", async () => {
    const view = mountAnalysis("P1");
    await press(view);
    startCore.mockClear();
    startCore.mockResolvedValue("session-2");

    await view.setSfen("P2");
    await view.setSfen("P3");
    await view.setSfen("P4");
    expect(view.current.state.isAnalyzing).toBe(true);
    await settle();

    expect(startCore).toHaveBeenCalledExactlyOnceWith("P4");
    expect(view.current.state.analyzedSfen).toBe("P4");
  });

  it("盤を1手進めてすぐ戻したら、もう一度は頼まない", async () => {
    const view = mountAnalysis("P1");
    await press(view);
    startCore.mockClear();

    await view.setSfen("P2");
    await view.setSfen("P1");
    await settle();

    expect(startCore).not.toHaveBeenCalled();
    expect(view.current.state.analyzedSfen).toBe("P1");
  });

  it("開始の応答を待つ間に盤が動いても2本目を重ねず、返ってから最後の局面を頼む", async () => {
    const view = mountAnalysis("P1");
    await press(view);
    const start = holdNextStart();
    startCore.mockResolvedValue("session-3");

    await view.setSfen("P2");
    await settle();
    await view.setSfen("P3");
    await settle();
    await view.setSfen("P4");
    await settle();
    // 2本を同時に頼むと、Rust がどちらを先に読むかで生きているセッションと持つセッションが食い違う
    expect(startCore).toHaveBeenCalledTimes(2);

    await act(async () => {
      start.answer("session-2");
    });
    await settle();

    // 要らなくなったセッションは、次を頼む前に返し終える
    expect(stopCore).toHaveBeenCalledWith("session-2", "late-restart");
    expect(startCore).toHaveBeenCalledTimes(3);
    expect(startCore).toHaveBeenLastCalledWith("P4");
    expect(view.current.state.analyzedSfen).toBe("P4");
  });
});

/** (V3, E4) (V4, E10) AC-8、(V3, E14) AC-21 */
describe("中断と棋譜を閉じる回", () => {
  it("■ は持っているセッションを指して止め、止まるまで検討中のまま押せず、止まったら待機中", async () => {
    const view = mountAnalysis("P1");
    await press(view);
    let answer: () => void = () => {};
    stopCore.mockImplementationOnce(
      () => new Promise((resolve) => (answer = () => resolve("stopped"))),
    );

    await act(async () => {
      void view.current.stopAnalysis();
    });
    expect(stopCore).toHaveBeenCalledWith("session-1", "stop");
    expect(view.current.state.isAnalyzing).toBe(true);
    expect(view.current.state.stopping).toBe(true);

    await act(async () => {
      answer();
    });
    expect(view.current.state.isAnalyzing).toBe(false);
    expect(view.current.state.stopping).toBe(false);
  });

  it("■ の答えを待つ間に盤が動いても、次の局面の開始を頼まない", async () => {
    const view = mountAnalysis("P1");
    await press(view);
    let answer: () => void = () => {};
    stopCore.mockImplementationOnce(
      () => new Promise((resolve) => (answer = () => resolve("stopped"))),
    );
    await act(async () => {
      void view.current.stopAnalysis();
    });

    await view.setSfen("P2");
    await settle();
    await act(async () => {
      answer();
    });
    await settle();

    expect(startCore).toHaveBeenCalledTimes(1);
    expect(view.current.state.isAnalyzing).toBe(false);
  });

  it("▶ の応答待ちで止めたら、後から返ってきたセッションを返して始めない", async () => {
    const start = holdNextStart();
    const view = mountAnalysis("P1");
    await pressWithoutWaiting(view);

    // 応答待ちの間はセッションを持っていない。そのセッションは返った側が捨てる
    await stop(view);
    expect(stopCore).not.toHaveBeenCalled();

    await act(async () => {
      start.answer("session-1");
      await new Promise((r) => setTimeout(r, 10));
    });

    expect(view.current.state.isAnalyzing).toBe(false);
    expect(view.current.state.starting).toBe(false);
    expect(stopCore).toHaveBeenCalledExactlyOnceWith("session-1", "late-start");
  });

  it("局面の追従の応答待ちで止めたら、後から返ってきたセッションを返して再開しない", async () => {
    const view = mountAnalysis("P1");
    await press(view);
    const start = holdNextStart();
    await view.setSfen("P2");
    await settle();

    await stop(view);
    await act(async () => {
      start.answer("session-2");
    });
    await settle();

    expect(view.current.state.isAnalyzing).toBe(false);
    expect(stopCore).toHaveBeenCalledWith("session-2", "late-restart");
    expect(startCore).toHaveBeenCalledTimes(2);
  });

  it("検討中に棋譜を閉じて開き直すと、セッションを返し、待機中で読み始めない", async () => {
    const view = mountAnalysis("P1");
    await press(view);
    startCore.mockClear();

    await view.setSfen(null);
    await view.setSfen("P1");
    await settle();

    expect(view.current.state.isAnalyzing).toBe(false);
    expect(startCore).not.toHaveBeenCalled();
    expect(stopCore).toHaveBeenCalledExactlyOnceWith("session-1", "no-position");
  });

  it("検討完了で棋譜を閉じて開き直しても、読み始めない", async () => {
    tauri = true;
    const view = mountAnalysis("P1");
    await press(view);
    await act(async () => {
      listeners?.onComplete("session-1", oneCandidate);
    });
    startCore.mockClear();

    await view.setSfen(null);
    await view.setSfen("P1");
    await settle();

    expect(view.current.state.isAnalyzing).toBe(false);
    expect(startCore).not.toHaveBeenCalled();
    // 終わった探索のセッションはもう Rust に無い
    expect(stopCore).not.toHaveBeenCalled();
  });

  it("エンジンが居ない間に棋譜を閉じても、検討は入っていない状態に戻る", async () => {
    const view = mountAnalysis("P1");
    await press(view);
    await engineDown(view, "exited", "failed");

    await view.setSfen(null);

    expect(view.current.state.isAnalyzing).toBe(false);
  });

  it("▶ の応答待ちで局面が無くなったら、返ってきたセッションを返して始めない", async () => {
    const start = holdNextStart();
    const view = mountAnalysis("P1");
    await pressWithoutWaiting(view);

    await view.setSfen(null);
    await act(async () => {
      start.answer("session-1");
      await new Promise((r) => setTimeout(r, 10));
    });

    expect(view.current.state.isAnalyzing).toBe(false);
    expect(stopCore).toHaveBeenCalledExactlyOnceWith("session-1", "late-start");
  });
});

/** (V3, E15) ■ がエンジンへ届かなかった回 */
describe("中断が届かなかった回", () => {
  it("■ が届かなければ応答なしにし、表示は停止中にしたうえで投げ返す", async () => {
    const view = mountAnalysis("P1");
    await press(view);
    stopCore.mockRejectedValueOnce(new Error("ipc is gone"));

    expect(await thrownBy(() => view.current.stopAnalysis())).toEqual(new Error("ipc is gone"));

    expect(reportUnreachable).toHaveBeenCalledTimes(1);
    expect(view.current.state.isAnalyzing).toBe(false);
    expect(view.current.state.error).toBeNull();
  });

  it("往復の間にエンジンが替わっていたら、新しいエンジンを応答なしにしない", async () => {
    const view = mountAnalysis("P1");
    await press(view);
    let refuse: (e: Error) => void = () => {};
    stopCore.mockImplementationOnce(() => new Promise((_, reject) => (refuse = reject)));
    let stopped: Promise<void> = Promise.resolve();
    await act(async () => {
      stopped = view.current.stopAnalysis().catch(() => {});
    });

    await engineDown(view);
    await engineUp(view);
    await act(async () => {
      refuse(new Error("ipc is gone"));
      await stopped;
    });

    expect(reportUnreachable).not.toHaveBeenCalled();
  });

  it("■ が届かずセッションが残っても、▶ で始め直せる", async () => {
    const view = mountAnalysis("P1");
    await press(view);
    stopCore.mockRejectedValueOnce(new Error("ipc is gone"));
    await thrownBy(() => view.current.stopAnalysis());
    startCore.mockResolvedValueOnce("session-2");

    await press(view);

    // Rust は読み始める前に残ったセッションを止めるので、画面から先に返さなくてよい
    expect(startCore).toHaveBeenCalledTimes(2);
    expect(view.current.state.isAnalyzing).toBe(true);
    expect(stopCore).toHaveBeenCalledTimes(1);
  });

  it("■ が届かずセッションが残ったまま棋譜を閉じたら、そのセッションを返す", async () => {
    const view = mountAnalysis("P1");
    await press(view);
    stopCore.mockRejectedValueOnce(new Error("ipc is gone"));
    await thrownBy(() => view.current.stopAnalysis());

    await view.setSfen(null);

    expect(stopCore).toHaveBeenLastCalledWith("session-1", "no-position");
  });
});

describe("AnalysisProvider の結果の照合", () => {
  it("結果の購読に失敗したら、断りを立て、▶ を押しても開始を頼まない", async () => {
    tauri = true;
    listenerSetupFails = true;

    const view = mountAnalysis("P1");
    await advance(50);

    // 張り直す経路が無いので、断らないと「検討中・候補手0」で固まる
    expect(view.current.state.error).toBe(LISTENERS_FAILED_MESSAGE);

    // 頼むと `clear_results` が断りを消し、唯一の案内が画面から消える
    await pressQuietly(view);
    expect(startCore).not.toHaveBeenCalled();
    expect(view.current.state.error).toBe(LISTENERS_FAILED_MESSAGE);
  });

  it("局面の追従のセッションで、応答より早く届いた info を採る", async () => {
    tauri = true;
    const view = mountAnalysis("P1");
    await press(view);
    const start = holdNextStart();

    await view.setSfen("P2");
    await settle();
    await act(async () => {
      start.answer("session-2");
      listeners?.onUpdate("session-2", oneCandidate);
    });
    await advance(flushMs() * 3);

    expect(view.current.state.candidates).toHaveLength(1);
  });

  it("局面の追従を頼んだ後に届いた前のセッションの info は採らない", async () => {
    tauri = true;
    const view = mountAnalysis("P1");
    await press(view);
    holdNextStart();

    await view.setSfen("P2");
    await settle();
    await act(async () => {
      listeners?.onUpdate("session-1", oneCandidate);
    });
    await advance(flushMs() * 3);

    // 採ると、前の局面の評価値と読み筋が新しい局面の結果として盤に出る
    expect(view.current.state.candidates).toHaveLength(0);
  });

  it("捨てたセッションの結果は出さない", async () => {
    tauri = true;
    const start = holdNextStart();
    const view = mountAnalysis("P1");
    await pressWithoutWaiting(view);
    await stop(view);

    await act(async () => {
      start.answer("session-1");
      listeners?.onUpdate("session-1", oneCandidate);
    });
    await advance(flushMs() * 3);

    expect(view.current.state.candidates).toHaveLength(0);
  });

  it("捨てる停止の応答を待つ間に届いたそのセッションの info も採らない", async () => {
    tauri = true;
    const start = holdNextStart();
    let answerStop: () => void = () => {};
    stopCore.mockImplementationOnce(
      () => new Promise((resolve) => (answerStop = () => resolve("stopped"))),
    );
    const view = mountAnalysis("P1");
    await pressWithoutWaiting(view);
    await stop(view);
    await act(async () => {
      start.answer("session-1");
    });

    await act(async () => {
      listeners?.onUpdate("session-1", oneCandidate);
    });
    await advance(flushMs() * 3);
    await act(async () => {
      answerStop();
    });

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
      <AnalysisProvider currentSfen="P1">
        <StatusProbe />
        <CandidateProbe />
      </AnalysisProvider>,
    );
    await act(async () => {
      await latest.startAnalysis();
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

describe("AnalysisProvider のアンマウント", () => {
  it("検討中にunmount されたら、セッションを指さない停止を送る", async () => {
    const view = mountAnalysis("P1");
    await press(view);

    view.unmount();

    expect(stopCore).toHaveBeenCalledExactlyOnceWith(undefined, "unmount");
  });

  it("検討していないままunmount されたら、停止を送らない", async () => {
    const view = mountAnalysis("P1");

    view.unmount();

    expect(stopCore).not.toHaveBeenCalled();
  });

  it("開始の応答がunmount された後に返ってきたら、そのセッションを返す", async () => {
    const start = holdNextStart();
    const view = mountAnalysis("P1");
    await pressWithoutWaiting(view);

    view.unmount();
    await act(async () => {
      start.answer("session-1");
      await new Promise((r) => setTimeout(r, 10));
    });

    expect(stopCore).toHaveBeenCalledExactlyOnceWith("session-1", "late-start");
  });

  it("unmount された後に捨てる停止が落ちたら、セッションを指さない停止を1本送る", async () => {
    const start = holdNextStart();
    stopCore.mockRejectedValueOnce(new Error("ipc lost"));
    const view = mountAnalysis("P1");
    await pressWithoutWaiting(view);

    view.unmount();
    await act(async () => {
      start.answer("session-1");
      await new Promise((r) => setTimeout(r, 10));
    });

    // 画面が無いので effect は再走せず、ここで送らないと誰も返せない
    expect(stopCore.mock.calls).toEqual([
      ["session-1", "late-start"],
      [undefined, "unmount"],
    ]);
  });

  it("局面の追従のタイマーを、アンマウントで止める", async () => {
    const view = mountAnalysis("P1");
    await press(view);
    await view.setSfen("P2");

    view.unmount();
    await settle();

    expect(startCore).toHaveBeenCalledTimes(1);
  });

  it("effect が張り直されただけなら、セッションを指さない停止は送らない", async () => {
    // **unmount していない。** StrictMode が setup → cleanup → setup を走らせるだけ
    const view = mountAnalysis("P1", { strict: true });
    await press(view);

    await view.setSfen("P2");
    await settle();

    // 指さない停止は Rust のセッションを全部空けるので、生きている画面へ送ると検討が止まる
    expect(stopCore.mock.calls).not.toContainEqual([undefined, "unmount"]);
  });

  it("同じインスタンスに effect が張り直されても、局面の追従は死なない", async () => {
    const view = mountAnalysis("P1", { strict: true });
    await press(view);
    startCore.mockClear();

    await view.setSfen("P2");
    await settle();

    expect(startCore).toHaveBeenCalledExactlyOnceWith("P2");
    expect(view.current.state.isAnalyzing).toBe(true);
  });
});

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
      <AnalysisProvider currentSfen={null}>{mounted ? <Probe /> : null}</AnalysisProvider>
    );

    const view = render(tree(true));
    seen[0].remember("k", [{ rank: 1, pv_line: [] }]);

    act(() => view.rerender(tree(false)));
    act(() => view.rerender(tree(true)));

    expect(seen).toHaveLength(2);
    expect(seen[1].lookup("k")).toEqual([{ rank: 1, pv_line: [] }]);
  });

  /**
   * 書くのも provider。検討のタブを開いていない間も、候補手の表はどこにも描かれない。
   * 表の側で書くと、その間に読んだ局面はキャッシュに入らず、止めてから戻ると出ない
   */
  it("候補手の表が描かれていなくても、届いた候補手を読んだ局面の鍵に覚える", async () => {
    tauri = true;
    activeRuntime = { enginePath: "/e/a", evalPath: null, book: null, values: {} };
    const view = mountAnalysis("P1");
    await press(view);

    await act(async () => {
      listeners?.onUpdate("session-1", oneCandidate);
    });
    await advance(flushMs() * 3);
    await stop(view);

    // 届いた候補手を重ねずに、キャッシュだけを引く
    const cached = lookupCachedCandidates(
      view.current.candidateCache,
      { engineKey: runtimeKeyOf(activeRuntime), sfen: "P1" },
      { analyzedSfen: null, analyzedEngineKey: null, candidates: [] },
    );
    expect(cached).toEqual(oneCandidate.candidates);
  });
});

/**
 * (V3, E9) エンジンが自分で探索を終えた回。
 *
 * **検討の意思は残る**ので `isAnalyzing` は倒れない。倒すと、局面を動かしても読み始めない。
 */
describe("エンジンが自分で探索を終えた回", () => {
  const finalResult: AnalysisResult = { candidates: [{ rank: 1, pv_line: ["2g2f"] }] };

  it("完了になり、候補手が残り、セッションを持たない", async () => {
    tauri = true;
    const view = mountAnalysis("P1");
    await press(view);

    await act(async () => {
      listeners?.onComplete("session-1", finalResult);
    });

    expect(view.current.state.finished).toBe(true);
    expect(view.current.state.isAnalyzing).toBe(true);
    expect(view.current.state.candidates).toEqual(finalResult.candidates);

    // セッションはもう Rust に無い。■ で送ると、次のエンジンへ裸の `stop` が書かれる
    await stop(view);
    expect(stopCore).not.toHaveBeenCalled();
    expect(view.current.state.isAnalyzing).toBe(false);
    expect(view.current.state.finished).toBe(false);
  });

  it("局面を動かすと、押さずに読み始める", async () => {
    tauri = true;
    const view = mountAnalysis("P1");
    await press(view);
    await act(async () => {
      listeners?.onComplete("session-1", finalResult);
    });
    startCore.mockClear();
    startCore.mockResolvedValue("session-2");

    await view.setSfen("P2");
    await settle();

    expect(startCore).toHaveBeenCalledExactlyOnceWith("P2");
    expect(view.current.state.finished).toBe(false);
    expect(view.current.state.analyzedSfen).toBe("P2");
  });

  it("別のセッションの完了では終わらない", async () => {
    tauri = true;
    const view = mountAnalysis("P1");
    await press(view);

    await act(async () => {
      listeners?.onComplete("session-0", finalResult);
    });

    expect(view.current.state.finished).toBe(false);
  });

  it("開始の応答と同じ描画の中で完了が届いても、候補手が残る", async () => {
    tauri = true;
    const start = holdNextStart();
    const view = mountAnalysis("P1");
    await pressWithoutWaiting(view);

    await act(async () => {
      start.answer("session-1");
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
      listeners?.onComplete("session-1", finalResult);
    });

    expect(view.current.state.finished).toBe(true);
    expect(view.current.state.candidates).toEqual(finalResult.candidates);
  });

  it("完了が先に届いたセッションは、要らなくなっても停止を送らない", async () => {
    tauri = true;
    const start = holdNextStart();
    const view = mountAnalysis("P1");
    await pressWithoutWaiting(view);
    await act(async () => {
      listeners?.onComplete("session-1", finalResult);
    });

    await stop(view);
    await act(async () => {
      start.answer("session-1");
      await new Promise((r) => setTimeout(r, 10));
    });

    expect(stopCore).not.toHaveBeenCalled();
    expect(view.current.state.isAnalyzing).toBe(false);
  });

  it("開始の応答より先に完了が届いても、完了のまま残り、セッションを持たない", async () => {
    tauri = true;
    const start = holdNextStart();
    const view = mountAnalysis("P1");
    await pressWithoutWaiting(view);

    await act(async () => {
      listeners?.onComplete("session-1", finalResult);
    });
    await act(async () => {
      start.answer("session-1");
      await new Promise((r) => setTimeout(r, 10));
    });

    expect(view.current.state.isAnalyzing).toBe(true);
    expect(view.current.state.finished).toBe(true);
    expect(view.current.state.candidates).toEqual(finalResult.candidates);

    await stop(view);
    expect(stopCore).not.toHaveBeenCalled();
  });
});

/** 検討の意思。`engine-standardization.md` の (V1, E3) (V1, E4) (V1, E5) (V1, E7) (V1, E2) (V7, E13) (V8, E13) (V3, E1) */
describe("検討の意思", () => {
  it("起動中に ▶ を押すと断らず、Rust が起動の終わりを待って読み始める", async () => {
    engine = { phase: "initializing", notReadyReason: "starting" };
    const start = holdNextStart();
    const view = mountAnalysis("P1");

    await pressWithoutWaiting(view);
    expect(view.current.state.error).toBeNull();
    expect(view.current.state.starting).toBe(true);

    await engineUp(view);
    await act(async () => {
      start.answer("session-1");
    });
    await settle();

    expect(startCore).toHaveBeenCalledTimes(1);
    expect(view.current.state.isAnalyzing).toBe(true);
    expect(view.current.state.analyzedSfen).toBe("P1");
  });

  it("起動中に ■ を押すと意思が下り、起動しても読まない", async () => {
    engine = { phase: "initializing", notReadyReason: "starting" };
    startCore.mockRejectedValueOnce(noEngine);
    const view = mountAnalysis("P1");
    await press(view);
    expect(view.current.state.isAnalyzing).toBe(true);

    await stop(view);
    await engineUp(view);
    await settle();

    expect(startCore).toHaveBeenCalledTimes(1);
    expect(view.current.state.isAnalyzing).toBe(false);
  });

  it.each([
    ["initializing", "starting"],
    ["error", "failed"],
    ["exited", "failed"],
    ["unresponsive", "failed"],
  ] as const)(
    "%s を経て戻ると、同じ局面を押し直さずに読み直し、前のセッションへ停止を送らない",
    async (phase, reason) => {
      const view = mountAnalysis("P1");
      await press(view);
      startCore.mockResolvedValue("session-2");

      await engineDown(view, phase, reason);
      expect(view.current.state.isAnalyzing).toBe(true);
      await engineUp(view);
      await settle();

      expect(startCore).toHaveBeenCalledTimes(2);
      expect(startCore).toHaveBeenLastCalledWith("P1");
      // 前のエンジンのセッションは Rust が空け終えている。送ると、セッションが空の Rust は次のエンジンの探索を止める
      expect(stopCore).not.toHaveBeenCalled();
    },
  );

  it("エンジンが落ちた後に ■ を押しても、前のエンジンのセッションへ停止を送らない", async () => {
    const view = mountAnalysis("P1");
    await press(view);

    await engineDown(view, "exited", "failed");
    await stop(view);

    expect(stopCore).not.toHaveBeenCalled();
    expect(view.current.state.isAnalyzing).toBe(false);
  });

  it.each(["no-engine", "cancelled"] as const)("%s になったら意思が下りる", async (reason) => {
    const view = mountAnalysis("P1");
    await press(view);

    await engineDown(view, reason === "cancelled" ? "error" : "idle", reason);
    expect(view.current.state.isAnalyzing).toBe(false);

    await engineUp(view);
    await settle();
    expect(startCore).toHaveBeenCalledTimes(1);
  });
});
