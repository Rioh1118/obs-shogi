// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { act, cleanup, render } from "@testing-library/react";

import type { EngineInfo } from "@/entities/engine/api/rust-types";
import type { EngineEventListeners } from "@/entities/engine/api/events";
import type { EngineContextType, EngineRuntimeConfig } from "@/entities/engine/model/types";

/**
 * 失敗（`engine.md` の S3）から抜ける道を固定する。
 *
 * **同じ設定のまま自動では再トライしない**のは無限リトライを避けるためで、直すべき
 * 振る舞いではない（同じ設定での起動し直しは、帯の「もう一度起動」を押した回だけ）。
 * ただしこれを落とすと、パスが無いまま毎フレーム起動しにいく形に戻る——
 * その形は画面からは「重い」としか見えないので、ここで止める。
 */

const initialize = vi.fn<(runtime: EngineRuntimeConfig, request: number) => Promise<EngineInfo>>();
const shutdown = vi.fn<(request: number) => Promise<void>>();

vi.mock("@/entities/engine/api/initializer", () => ({
  engineInitializer: {
    // 起動が返す警告はここでは見ない（橋のテストが見る）。`info` だけを差し替える
    initialize: (runtime: EngineRuntimeConfig, request: number) =>
      initialize(runtime, request).then((info) => ({ info, warnings: [] })),
    shutdown: (request: number) => shutdown(request),
  },
}));

/** Rust の通知を差し込む関数 */
let listeners: EngineEventListeners | null = null;
// `isTauri()` はこのグローバル値を読む（`@tauri-apps/api/core`）
vi.stubGlobal("isTauri", true);
vi.mock(
  "@/entities/engine/api/events",
  async (actual) =>
    ({
      ...(await actual<typeof import("@/entities/engine/api/events")>()),
      setupEngineEventListeners: async (next: EngineEventListeners) => {
        listeners = next;
        return () => {
          listeners = null;
        };
      },
    }) satisfies typeof import("@/entities/engine/api/events"),
);

const { EngineProvider } = await import("@/entities/engine/model/provider");
const { useEngine } = await import("@/entities/engine/model/useEngine");

const RUNTIME: EngineRuntimeConfig = {
  enginePath: "/ai/engines/yaneuraou",
  evalPath: "/ai/suisho/eval/nn.bin",
  book: null,
  values: { MultiPV: "1" },
};

/**
 * 値は同じで入れ物だけ新しい設定。
 *
 * 実際に作るのは、選択中のプリセットの編集（`updatePreset` が `set_presets` で
 * 箱ごと差し替える。ラベルや解析の既定だけ直せば runtime の欄は同値）と、
 * プリセットの読み直し。同じプリセットを選び直しても `selectedPresetId` は
 * 動かないので、そちらでは `runtimeConfig` のメモが再計算されない
 */
const sameValues = (): EngineRuntimeConfig => ({ ...RUNTIME, values: { ...RUNTIME.values } });

const INFO: EngineInfo = { name: "YaneuraOu", author: "yaneurao", options: [] };

function mountWith(runtime: EngineRuntimeConfig) {
  let engine!: EngineContextType;

  function Probe() {
    engine = useEngine();
    return null;
  }

  const app = (desired: EngineRuntimeConfig | null) => (
    <EngineProvider desiredRuntime={desired}>
      <Probe />
    </EngineProvider>
  );

  const view = render(app(runtime));

  return {
    /** 設定が入れ替わった、を実物と同じ順序で起こす */
    async setRuntime(next: EngineRuntimeConfig | null) {
      await act(async () => {
        view.rerender(app(next));
      });
    },
    get phase() {
      return engine.state.phase;
    },
    get state() {
      return engine.state;
    },
    get engine() {
      return engine;
    },
  };
}

/** 起動の promise を掴んだまま次へ進めないので、reject が伝わるまで待つ */
const settle = () => act(async () => {});

beforeEach(() => {
  initialize.mockReset();
  shutdown.mockReset();
  shutdown.mockResolvedValue(undefined);
});

afterEach(() => cleanup());

describe("EngineProvider の起動した設定", () => {
  /** 共有すると、渡した設定を書き換えただけで起動し直さないまま一致したことになる */
  test("起動した設定は、渡された設定の写しを持つ", async () => {
    initialize.mockResolvedValue(INFO);
    const desired = sameValues();

    const app = mountWith(desired);
    await settle();

    expect(app.state.activeRuntime).toEqual(desired);
    expect(app.state.activeRuntime).not.toBe(desired);
    expect(app.state.activeRuntime?.values).not.toBe(desired.values);
  });
});

describe("EngineProvider の失敗からの復帰", () => {
  /**
   * 表の (S3, E4)。同じ runtime での再設定。
   *
   * `equalRuntime` は値で比べる。参照で比べる形に倒すと、プリセットを編集する
   * たびに起動し直すことになり、**落ちる設定なら落ち続ける**
   */
  test("同じ値の設定が来ても、失敗したまま再トライしない", async () => {
    initialize.mockRejectedValue(new Error("no such file"));

    const app = mountWith(RUNTIME);
    await settle();
    expect(app.phase).toBe("error");
    expect(initialize).toHaveBeenCalledTimes(1);

    await app.setRuntime(sameValues());

    expect(initialize).toHaveBeenCalledTimes(1);
    expect(app.phase).toBe("error");
  });

  /**
   * 表の (S3, E3)。別の runtime。**自動で起動し直す唯一の入口**（手動は帯の「もう一度起動」）。
   *
   * 帯の「設定を開く」が連れて行く先はここで、設定を直せば自動で起動し直す。
   * これが落ちると、帯の本文（「設定を直せば自動でもう一度起動します」）が嘘になる
   */
  test("設定を直せば、失敗したままでも起動し直す", async () => {
    initialize.mockRejectedValueOnce(new Error("no such file"));
    initialize.mockResolvedValueOnce(INFO);

    const app = mountWith(RUNTIME);
    await settle();
    expect(app.phase).toBe("error");

    await app.setRuntime({ ...sameValues(), enginePath: "/ai/engines/naoetsu" });
    await settle();

    expect(initialize).toHaveBeenCalledTimes(2);
    expect(app.phase).toBe("ready");
  });
});
/** 解決を外から決める promise。起動の途中に割り込む順序を作るのに使う */
function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

describe("EngineProvider の起動中の切り替え", () => {
  /**
   * 表の (S1, E3)。起動中に別の設定になったら、**待たずに**その設定で起動し直す
   * （前の起動は Rust が落とし、前の呼び出しは `cancelled` で断られる）。
   *
   * 前の起動の結果を待ってから起こし直す形だと、`readyok` を返さないエンジンを
   * 選んだ回に、設定を直しても何も起きない
   */
  test("起動中に設定が変わったら、その設定で起動し直す", async () => {
    const first = deferred<EngineInfo>();
    initialize.mockReturnValueOnce(first.promise);
    initialize.mockResolvedValueOnce({ ...INFO, name: "Naoetsu" });

    const app = mountWith(RUNTIME);
    await settle();
    expect(app.phase).toBe("initializing");

    const next = { ...sameValues(), enginePath: "/ai/engines/naoetsu" };
    await app.setRuntime(next);
    await settle();

    expect(initialize).toHaveBeenCalledTimes(2);
    expect(initialize.mock.calls[1][0].enginePath).toBe("/ai/engines/naoetsu");
    expect(app.phase).toBe("ready");
    expect(app.state.activeRuntime?.enginePath).toBe("/ai/engines/naoetsu");

    // 前の起動が遅れて断られても、後の起動の結果を上書きしない
    await act(async () => {
      first.reject({ kind: "cancelled", message: "the engine start was cancelled" });
    });
    expect(app.phase).toBe("ready");
    expect(app.state).not.toHaveProperty("error");
  });

  /** 表の (S1, E4)。同じ値の設定が来ただけなら起こし直さない */
  test("起動中に同じ値の設定が来ても、起こし直さない", async () => {
    const first = deferred<EngineInfo>();
    initialize.mockReturnValueOnce(first.promise);

    const app = mountWith(RUNTIME);
    await settle();
    await app.setRuntime(sameValues());
    await settle();

    expect(initialize).toHaveBeenCalledTimes(1);
    await act(async () => {
      first.resolve(INFO);
    });
    expect(app.phase).toBe("ready");
  });

  /** 失敗は種類ごと state に載る（帯の文言は種類から組む） */
  test("失敗の種類を state に載せる", async () => {
    initialize.mockRejectedValueOnce({ kind: "exitedEarly", message: "engine exited" });

    const app = mountWith(RUNTIME);
    await settle();

    expect(app.phase).toBe("error");
    expect(app.state).toHaveProperty("error", {
      kind: "exitedEarly",
      message: "engine exited",
      lastOutput: null,
      evalType: null,
    });
  });
});

describe("EngineProvider の要求の順序", () => {
  /**
   * 呼んだ順の番号を Rust に渡す（`startAnalysisEngine` の `request`）。Rust はより古い番号の
   * 要求を断るので、番号は呼ぶたびに上がっていなければならない
   */
  test("起動と停止に、呼ぶたびに上がる番号を付ける", async () => {
    initialize.mockResolvedValue(INFO);

    const app = mountWith(RUNTIME);
    await settle();
    await app.setRuntime(null);
    await settle();
    await app.setRuntime({ ...sameValues(), enginePath: "/ai/engines/naoetsu" });
    await settle();

    const first = initialize.mock.calls[0][1];
    const stop = shutdown.mock.calls[0][0];
    const second = initialize.mock.calls[1][1];
    expect(first).toBeLessThan(stop);
    expect(stop).toBeLessThan(second);
  });

  /**
   * 番号は webview の読み直しを跨いで下がらない（`nextRequestNumber`）。Rust の「最新」は
   * アプリのプロセスが続く間残るので、読み直した後に 1 から数えると起動が黙って断られる。
   * 読み直しはこのテストでは作れないので、番号が時刻を下限にしていること（0 から数えていないこと）を見る
   */
  test("番号は時刻を下限にしていて、0 から数え直さない", async () => {
    initialize.mockResolvedValue(INFO);
    const before = Date.now();

    mountWith(RUNTIME);
    await settle();

    expect(initialize.mock.calls[0][1]).toBeGreaterThanOrEqual(before);
  });

  /**
   * 表の (S1, E2) の後に E1。**停止の往復の間に撃った起動を、停止の結果が `idle` で上書きしない。**
   * 上書きすると effect の `idle` の分岐が同じ設定でもう1回起動し、進行中の起動が捨てられる
   * （読み込みの重いエンジンでは1回ぶんの読み込みがまるごと無駄になる）
   */
  test("停止の往復中に撃った起動を、停止の結果で撃ち直さない", async () => {
    const first = deferred<EngineInfo>();
    const stopping = deferred<void>();
    const next = deferred<EngineInfo>();
    initialize.mockReturnValueOnce(first.promise).mockReturnValueOnce(next.promise);
    initialize.mockResolvedValue(INFO);
    shutdown.mockReturnValueOnce(stopping.promise);

    const app = mountWith(RUNTIME);
    await settle();
    await app.setRuntime(null);
    await settle();
    const b = { ...sameValues(), enginePath: "/ai/engines/naoetsu" };
    await app.setRuntime(b);
    await settle();
    expect(initialize).toHaveBeenCalledTimes(2);

    await act(async () => {
      stopping.resolve();
    });
    await settle();

    expect(initialize).toHaveBeenCalledTimes(2);
    expect(app.phase).toBe("initializing");
    await act(async () => {
      next.resolve(INFO);
    });
    expect(app.phase).toBe("ready");
    expect(app.state.activeRuntime?.enginePath).toBe("/ai/engines/naoetsu");
  });

  /**
   * 「起動を中止」。**失敗（`cancelled`）として止まる**——`idle` に戻すと、設定が選ばれたままなので
   * 同じ設定で起動し直す。止めた起動が遅れて返っても書かない
   */
  test("起動をやめたら、同じ設定では起動し直さずに止まる", async () => {
    const first = deferred<EngineInfo>();
    initialize.mockReturnValueOnce(first.promise);

    const app = mountWith(RUNTIME);
    await settle();
    await act(async () => {
      app.engine.cancelStart();
    });
    await settle();

    expect(app.phase).toBe("error");
    expect(app.state).toHaveProperty("error.kind", "cancelled");
    expect(shutdown).toHaveBeenCalledTimes(1);

    await act(async () => {
      first.resolve(INFO);
    });
    await app.setRuntime(sameValues());
    await settle();
    expect(app.phase).toBe("error");
    expect(initialize).toHaveBeenCalledTimes(1);
  });
});

/**
 * `engine-standardization.md` の (V3, E12) (V2, E12) (V7, E1) と不変条件1。
 *
 * **番号の照合が要。** 起動し直しの区間に古いプロセスの終わりが届くので、照合しないと
 * 動いている新しいエンジンを「終了」と言う。
 */
describe("同じプリセットを選び直す回", () => {
  test("起動済みで同じ値の設定が来ても、起動し直さない", async () => {
    initialize.mockResolvedValue(INFO);
    const app = mountWith(RUNTIME);
    await settle();
    initialize.mockClear();

    await app.setRuntime(sameValues());

    expect(initialize).not.toHaveBeenCalled();
    expect(shutdown).not.toHaveBeenCalled();
    expect(app.engine.isReady).toBe(true);
  });

  test("起動を待っている間は使えない理由が starting のまま", async () => {
    initialize.mockImplementation(() => new Promise(() => {}));
    const app = mountWith(RUNTIME);
    await settle();

    expect(app.phase).toBe("initializing");
    expect(app.engine.notReadyReason).toBe("starting");
  });
});

describe("エンジンが自分で終わった回", () => {
  const lastRequest = () => initialize.mock.calls[initialize.mock.calls.length - 1][1];
  const tell = (request: number) =>
    act(async () => {
      listeners?.onExited(request, null);
    });

  test("最後の起動のプロセスが終わったら exited になり、使えなくなる", async () => {
    initialize.mockResolvedValue(INFO);
    const app = mountWith(RUNTIME);
    await settle();
    expect(app.engine.isReady).toBe(true);

    await tell(lastRequest());

    expect(app.phase).toBe("exited");
    expect(app.engine.isReady).toBe(false);
    expect(app.engine.notReadyReason).toBe("failed");
  });

  test("古い起動のプロセスの終わりは捨てる", async () => {
    initialize.mockResolvedValue(INFO);
    const app = mountWith(RUNTIME);
    await settle();

    await tell(lastRequest() - 1);

    expect(app.phase).toBe("ready");
  });

  test("起動の応答より先に終わりが届いても、起動済みと言わない", async () => {
    let answer: (info: EngineInfo) => void = () => {};
    initialize.mockImplementation(() => new Promise((resolve) => (answer = resolve)));
    const app = mountWith(RUNTIME);
    await settle();

    await tell(lastRequest());
    expect(app.phase).toBe("initializing");

    await act(async () => {
      answer(INFO);
    });

    expect(app.phase).toBe("exited");
  });

  test("同じ設定のままでは自分で起動し直さない", async () => {
    initialize.mockResolvedValue(INFO);
    const app = mountWith(RUNTIME);
    await settle();
    await tell(lastRequest());
    initialize.mockClear();

    await app.setRuntime(sameValues());

    expect(initialize).not.toHaveBeenCalled();
    expect(app.phase).toBe("exited");
  });

  test("別の設定になれば起動し直す", async () => {
    initialize.mockResolvedValue(INFO);
    const app = mountWith(RUNTIME);
    await settle();
    await tell(lastRequest());
    initialize.mockClear();

    await app.setRuntime({ ...RUNTIME, values: { MultiPV: "3" } });

    expect(initialize).toHaveBeenCalledTimes(1);
    expect(app.phase).toBe("ready");
  });

  test("再起動する（initialize）で起動し直せる", async () => {
    initialize.mockResolvedValue(INFO);
    const app = mountWith(RUNTIME);
    await settle();
    await tell(lastRequest());

    await act(async () => {
      await app.engine.initialize();
    });

    expect(app.phase).toBe("ready");
    expect(app.engine.isReady).toBe(true);
  });

  test("選択が外れたら止めて idle へ戻す", async () => {
    initialize.mockResolvedValue(INFO);
    const app = mountWith(RUNTIME);
    await settle();
    await tell(lastRequest());

    await app.setRuntime(null);

    expect(shutdown).toHaveBeenCalledTimes(1);
    expect(app.phase).toBe("idle");
  });
});

/** `engine-standardization.md` の (V3, E11) (V6, E10) (V6, E13) (V6, E1) (V6, E12) */
describe("エンジンが答えなくなった回", () => {
  const lastRequest = () => initialize.mock.calls[initialize.mock.calls.length - 1][1];
  /** 動いているプロセスを起動した要求の番号 */
  let running = 0;
  const mounted = async () => {
    initialize.mockResolvedValue(INFO);
    const app = mountWith(RUNTIME);
    await settle();
    running = lastRequest();
    await act(async () => {
      listeners?.onUnresponsive(running, "noAnswer", "last line");
    });
    return app;
  };

  test("unresponsive になり、使えなくなり、理由が残る", async () => {
    const app = await mounted();

    expect(app.phase).toBe("unresponsive");
    expect(app.state).toMatchObject({ unresponsiveReason: "noAnswer", lastOutput: "last line" });
    expect(app.engine.isReady).toBe(false);
  });

  test("遅れて答えが来たら起動済みへ戻り、起動し直さない", async () => {
    const app = await mounted();
    initialize.mockClear();

    await act(async () => {
      listeners?.onAnswered(running);
    });

    expect(app.phase).toBe("ready");
    expect(app.engine.isReady).toBe(true);
    expect(initialize).not.toHaveBeenCalled();
  });

  test("古い起動の知らせは捨てる", async () => {
    initialize.mockResolvedValue(INFO);
    const app = mountWith(RUNTIME);
    await settle();

    await act(async () => {
      listeners?.onUnresponsive(lastRequest() - 1, "noAnswer", null);
    });

    expect(app.phase).toBe("ready");
  });

  test("同じ設定のままでは自分で起動し直さない", async () => {
    const app = await mounted();
    initialize.mockClear();

    await app.setRuntime(sameValues());

    expect(initialize).not.toHaveBeenCalled();
  });

  test("別の設定になれば落として起動し直す", async () => {
    const app = await mounted();
    initialize.mockClear();

    await app.setRuntime({ ...RUNTIME, values: { MultiPV: "3" } });

    expect(shutdown).toHaveBeenCalled();
    expect(initialize).toHaveBeenCalledTimes(1);
    expect(app.phase).toBe("ready");
  });

  test("終了が届いたら exited へ移る", async () => {
    const app = await mounted();

    await act(async () => {
      listeners?.onExited(running, "last line");
    });

    expect(app.phase).toBe("exited");
    expect(app.state).toHaveProperty("lastOutput", "last line");
  });
});

describe("最後の出力の持ち方", () => {
  const started = async () => {
    initialize.mockResolvedValue(INFO);
    const app = mountWith(RUNTIME);
    await settle();
    return app;
  };

  test("呼び出し側が先に応答なしにしても、遅れて届く知らせの出力を受ける", async () => {
    const app = await started();
    await act(async () => {
      app.engine.reportUnreachable();
    });

    await act(async () => {
      listeners?.onUnresponsive(initialize.mock.calls[0][1], "unwritable", "stderr: stuck");
    });

    expect(app.state).toHaveProperty("lastOutput", "stderr: stuck");
  });

  test("止めたら前のエンジンの出力を残さない", async () => {
    const app = await started();
    await act(async () => {
      listeners?.onExited(initialize.mock.calls[0][1], "stderr: died");
    });

    await app.setRuntime(null);

    expect(app.state).not.toHaveProperty("lastOutput");
  });
});
