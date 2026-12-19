// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { StrictMode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { UpdaterProvider } from "@/entities/updater/model/provider";
import { useUpdater } from "@/entities/updater/model/useUpdater";
import type { UpdaterState } from "@/entities/updater/model/types";

/**
 * `docs/state-transitions/updater.md` のセルを踏む。
 *
 * **plugin を差し替えるのは、実プロセスが要る経路をここでは踏めないため。**
 * 入替そのもの（D1 → D2 / D3）はこちらから観測できないので、固定できるのは
 * 「plugin がどう振る舞ったとき、画面がどの状態に居るか」まで。
 */

const check = vi.fn();
const relaunch = vi.fn();
const loadUpdaterState = vi.fn();
const saveUpdaterState = vi.fn();

vi.mock("@tauri-apps/plugin-updater", () => ({
  check: (...args: unknown[]) => check(...args),
}));

vi.mock("@tauri-apps/plugin-process", () => ({
  relaunch: (...args: unknown[]) => relaunch(...args),
}));

const platform = vi.fn(() => "macos");
const work = vi.fn(() => ({ writes: [] as number[], unsavedInputs: [] as string[] }));

vi.mock(
  "@/shared/lib/platform",
  () =>
    ({
      currentPlatform: () =>
        platform() as ReturnType<typeof import("@/shared/lib/platform").currentPlatform>,
    }) satisfies typeof import("@/shared/lib/platform"),
);

vi.mock(
  "@/shared/lib/pendingWork",
  async (importActual) =>
    ({
      ...(await importActual<typeof import("@/shared/lib/pendingWork")>()),
      pendingWork: () => work(),
    }) satisfies typeof import("@/shared/lib/pendingWork"),
);

vi.mock("@/entities/updater/api/updaterState", () => ({
  loadUpdaterState: (...args: unknown[]) => loadUpdaterState(...args),
  saveUpdaterState: (...args: unknown[]) => saveUpdaterState(...args),
}));

const EMPTY: UpdaterState = { skippedVersion: null, lastCheckedMs: null };

type DownloadEvent =
  | { event: "Started"; data: { contentLength?: number } }
  | { event: "Progress"; data: { chunkLength: number } }
  | { event: "Finished" };

/** `Update` のうち、provider が触る分だけ */
function fakeUpdate(version: string, run: (emit: (e: DownloadEvent) => void) => Promise<void>) {
  return {
    version,
    close: vi.fn().mockResolvedValue(undefined),
    downloadAndInstall: vi.fn((onEvent: (e: DownloadEvent) => void) => run(onEvent)),
    download: vi.fn((onEvent: (e: DownloadEvent) => void) => run(onEvent)),
    install: vi.fn().mockResolvedValue(undefined),
  };
}

function Probe() {
  const {
    status,
    persisted,
    manualCheck,
    isChecking,
    downloadAndInstall,
    exitAndInstall,
    dismiss,
    skipCurrentVersion,
    unskip,
    checkNow,
  } = useUpdater();

  return (
    <div>
      <span data-testid="phase">{status.phase}</span>
      <span data-testid="detail">
        {status.phase === "error"
          ? `${status.failure.stage}:${status.failure.detail}`
          : status.phase === "available"
            ? status.version
            : status.phase === "awaitingExit"
              ? `${status.unsavedInputs.join(",")}:${String(status.writing)}`
              : status.phase === "downloading"
                ? String(status.progress)
                : "-"}
      </span>
      <span data-testid="skipped">{persisted?.skippedVersion ?? "-"}</span>
      <span data-testid="lastChecked">{String(persisted?.lastCheckedMs ?? "-")}</span>
      <span data-testid="manual">{manualCheck?.kind ?? "-"}</span>
      <span data-testid="checking">{String(isChecking)}</span>
      <button data-testid="install" onClick={() => void downloadAndInstall()}>
        install
      </button>
      <button data-testid="exitAndInstall" onClick={() => void exitAndInstall()}>
        exitAndInstall
      </button>
      <button data-testid="dismiss" onClick={dismiss}>
        dismiss
      </button>
      <button data-testid="skip" onClick={() => void skipCurrentVersion()}>
        skip
      </button>
      <button data-testid="unskip" onClick={() => void unskip()}>
        unskip
      </button>
      <button data-testid="checkNow" onClick={() => void checkNow()}>
        checkNow
      </button>
    </div>
  );
}

function mount() {
  render(
    <UpdaterProvider>
      <Probe />
    </UpdaterProvider>,
  );
}

function phase() {
  return screen.getByTestId("phase").textContent;
}

/** 起動時の確認が終わって状態が据わるまで待つ */
async function settled(expected: string) {
  await waitFor(() => expect(phase()).toBe(expected));
}

beforeEach(() => {
  vi.clearAllMocks();
  platform.mockReturnValue("macos");
  work.mockReturnValue({ writes: [], unsavedInputs: [] });
  loadUpdaterState.mockResolvedValue(EMPTY);
  saveUpdaterState.mockResolvedValue(undefined);
  check.mockResolvedValue(null);
  vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("確認", () => {
  /**
   * `idle` を待つだけでは「まだ始まっていない」と区別が付かない。
   * 初期値が `idle` なので、確認が走る前にその判定が通る。
   * 確認が終わったことは、確認が通ったときだけ書かれる記憶で見る。
   */
  async function checkSettled() {
    await waitFor(() => expect(saveUpdaterState).toHaveBeenCalled());
  }

  it("(S1, E3) 更新が無ければ何も描かない状態へ戻る", async () => {
    mount();
    await checkSettled();
    expect(phase()).toBe("idle");
    expect(screen.getByTestId("manual").textContent).toBe("-");
  });

  it("(S1, E2) 更新があれば告知の状態へ進む", async () => {
    check.mockResolvedValue(fakeUpdate("9.9.9", async () => {}));
    mount();
    await settled("available");
    expect(screen.getByTestId("detail").textContent).toBe("9.9.9");
  });

  it("(S1, E5) 確認が失敗しても状態は idle のままで、最後に確認できた時刻が動かない", async () => {
    check.mockRejectedValue(new Error("つながらない"));
    mount();
    // 失敗の分岐は記憶を書かないので、通ったことは記録で待つ
    await waitFor(() => expect(console.error).toHaveBeenCalled());
    expect(phase()).toBe("idle");
    expect(screen.getByTestId("lastChecked").textContent).toBe("-");
    // **書いてはいけない。** 書くと「確認できている」と「試みたが失敗した」が
    // 同じ値になり、配布先が壊れていることを読み取る手掛かりが消える
    expect(saveUpdaterState).not.toHaveBeenCalled();
  });

  it("確認が通れば最後に確認できた時刻を書く", async () => {
    mount();
    await waitFor(() => expect(saveUpdaterState).toHaveBeenCalledTimes(1));
    expect(saveUpdaterState.mock.calls[0]![0].lastCheckedMs).toBeTypeOf("number");
  });

  it("(S0, E1) Strict Mode で effect が2回走っても、読むのも確認も1回", async () => {
    render(
      <StrictMode>
        <UpdaterProvider>
          <Probe />
        </UpdaterProvider>
      </StrictMode>,
    );
    await checkSettled();

    expect(loadUpdaterState).toHaveBeenCalledTimes(1);
    expect(check).toHaveBeenCalledTimes(1);
  });

  /** 確認に失敗すると記憶を書かないので、読めた値は確認の結果と別に画面へ届く */
  it("確認に失敗しても、読めた記憶を画面へ渡す", async () => {
    loadUpdaterState.mockResolvedValue({ skippedVersion: "9.9.9", lastCheckedMs: 7 });
    check.mockRejectedValue(new Error("つながらない"));
    mount();

    await waitFor(() => expect(screen.getByTestId("skipped").textContent).toBe("9.9.9"));
    expect(screen.getByTestId("lastChecked").textContent).toBe("7");
  });

  it("上限を渡して確認する", async () => {
    mount();
    await checkSettled();
    expect(check.mock.calls[0]![0]).toMatchObject({
      timeout: expect.any(Number),
    });
  });

  it("(S1, E4) 飛ばす設定の版は告知しない", async () => {
    loadUpdaterState.mockResolvedValue({
      skippedVersion: "9.9.9",
      lastCheckedMs: 1,
    });
    const update = fakeUpdate("9.9.9", async () => {});
    check.mockResolvedValue(update);
    mount();
    // **`close` で待つ。** 飛ばす分岐だけがここを通るので、分岐を外すと待ちが空振りする
    await waitFor(() => expect(update.close).toHaveBeenCalled());
    expect(phase()).toBe("idle");
  });

  it("飛ばす設定と違う版なら告知する", async () => {
    loadUpdaterState.mockResolvedValue({
      skippedVersion: "9.9.8",
      lastCheckedMs: 1,
    });
    check.mockResolvedValue(fakeUpdate("9.9.9", async () => {}));
    mount();
    await settled("available");
  });
});

describe("取得と適用", () => {
  /** `Finished` を送ったあと、解決も棄却もしないまま止める */
  function pending(version: string) {
    let settle!: (ok: boolean) => void;
    const update = fakeUpdate(version, async (emit) => {
      emit({ event: "Started", data: { contentLength: 100 } });
      emit({ event: "Progress", data: { chunkLength: 50 } });
      emit({ event: "Finished" });
      await new Promise<void>((resolve, reject) => {
        settle = (ok) => (ok ? resolve() : reject(new Error("入替に失敗")));
      });
    });
    return { update, settle: (ok: boolean) => settle(ok) };
  }

  it("(S4) 取得の完了では ready にしない", async () => {
    const { update } = pending("9.9.9");
    check.mockResolvedValue(update);
    mount();
    await settled("available");

    fireEvent.click(screen.getByTestId("install"));
    await settled("installing");
  });

  it("(S4, E9) 入替が終わってから ready になる", async () => {
    const { update, settle } = pending("9.9.9");
    check.mockResolvedValue(update);
    mount();
    await settled("available");

    fireEvent.click(screen.getByTestId("install"));
    await settled("installing");
    settle(true);
    await settled("ready");
  });

  it("(S4, E10) 取得の後に落ちたら install の失敗になる", async () => {
    const { update, settle } = pending("9.9.9");
    check.mockResolvedValue(update);
    mount();
    await settled("available");

    fireEvent.click(screen.getByTestId("install"));
    await settled("installing");
    settle(false);
    await settled("error");
    expect(screen.getByTestId("detail").textContent).toBe("install:入替に失敗");
  });

  it("(S3, E10) 取得の最中に落ちたら download の失敗になる", async () => {
    check.mockResolvedValue(
      fakeUpdate("9.9.9", async (emit) => {
        emit({ event: "Started", data: { contentLength: 100 } });
        throw new Error("切れた");
      }),
    );
    mount();
    await settled("available");

    fireEvent.click(screen.getByTestId("install"));
    await settled("error");
    expect(screen.getByTestId("detail").textContent).toBe("download:切れた");
  });

  it("(S2, E6) を2回踏んでも取得は1本しか走らない", async () => {
    const { update } = pending("9.9.9");
    check.mockResolvedValue(update);
    mount();
    await settled("available");

    const button = screen.getByTestId("install");
    fireEvent.click(button);
    fireEvent.click(button);
    await settled("installing");
    expect(update.downloadAndInstall).toHaveBeenCalledTimes(1);
  });

  it("押した直後に状態が進む。最初のチャンクを待たない", async () => {
    let emitStarted!: () => void;
    const update = fakeUpdate(
      "9.9.9",
      (emit) =>
        new Promise<void>(() => {
          emitStarted = () => emit({ event: "Started", data: { contentLength: 100 } });
        }),
    );
    check.mockResolvedValue(update);
    mount();
    await settled("available");

    fireEvent.click(screen.getByTestId("install"));
    await settled("downloading");
    expect(emitStarted).toBeTypeOf("function");
  });
});

describe("進捗", () => {
  /** 中身を渡した後は `next` を呼ぶまで止める。合図のたびに描かれた進捗を見るため */
  function steppedDownload(events: DownloadEvent[]) {
    let next!: () => void;
    const update = fakeUpdate("9.9.9", async (emit) => {
      for (const event of events) {
        emit(event);
        await new Promise<void>((resolve) => (next = resolve));
      }
    });
    return { update, step: () => next() };
  }

  async function detailAfter(step: () => void, expected: string) {
    await act(async () => step());
    await waitFor(() => expect(screen.getByTestId("detail").textContent).toBe(expected));
  }

  it("届いた量を足し上げて百分率で出す", async () => {
    const { update, step } = steppedDownload([
      { event: "Started", data: { contentLength: 200 } },
      { event: "Progress", data: { chunkLength: 50 } },
      { event: "Progress", data: { chunkLength: 50 } },
      { event: "Progress", data: { chunkLength: 21 } },
    ]);
    check.mockResolvedValue(update);
    mount();
    await settled("available");

    fireEvent.click(screen.getByTestId("install"));
    await settled("downloading");
    await detailAfter(step, "25");
    await detailAfter(step, "50");
    await detailAfter(step, "61");
  });

  it("全体の大きさが分からなければ 0 のまま", async () => {
    const { update, step } = steppedDownload([
      { event: "Started", data: {} },
      { event: "Progress", data: { chunkLength: 50 } },
    ]);
    check.mockResolvedValue(update);
    mount();
    await settled("available");

    fireEvent.click(screen.getByTestId("install"));
    await settled("downloading");
    await detailAfter(step, "0");
  });
});

describe("飛ばす／解除", () => {
  it("(S2, E16) 飛ばすと永続され、状態は idle へ戻る", async () => {
    check.mockResolvedValue(fakeUpdate("9.9.9", async () => {}));
    mount();
    await settled("available");

    fireEvent.click(screen.getByTestId("skip"));
    await settled("idle");
    await waitFor(() =>
      expect(saveUpdaterState).toHaveBeenLastCalledWith(
        expect.objectContaining({ skippedVersion: "9.9.9" }),
      ),
    );
    expect(screen.getByTestId("skipped").textContent).toBe("9.9.9");
  });

  it("(S2, E16) 飛ばすと告知していた版を閉じる", async () => {
    const update = fakeUpdate("9.9.9", async () => {});
    check.mockResolvedValue(update);
    mount();
    await settled("available");

    fireEvent.click(screen.getByTestId("skip"));
    await settled("idle");
    expect(update.close).toHaveBeenCalledTimes(1);
  });

  /** `close` を受けないと、資源が1つ残るだけの失敗が未処理の棄却になる */
  it("閉じる失敗を受ける", async () => {
    const closing = { catch: vi.fn() };
    const update = fakeUpdate("9.9.9", async () => {});
    update.close.mockReturnValue(closing);
    check.mockResolvedValue(update);
    mount();
    await settled("available");

    fireEvent.click(screen.getByTestId("skip"));
    await settled("idle");
    expect(closing.catch).toHaveBeenCalledTimes(1);
  });

  it("飛ばしても最後に確認できた時刻を消さない", async () => {
    loadUpdaterState.mockResolvedValue({
      skippedVersion: null,
      lastCheckedMs: 111,
    });
    check.mockResolvedValue(fakeUpdate("9.9.9", async () => {}));
    mount();
    await settled("available");

    fireEvent.click(screen.getByTestId("skip"));
    await waitFor(() =>
      expect(saveUpdaterState).toHaveBeenLastCalledWith(
        expect.objectContaining({ skippedVersion: "9.9.9" }),
      ),
    );
    expect(saveUpdaterState.mock.lastCall![0].lastCheckedMs).toBeTypeOf("number");
  });

  it("(E18) 解除すると飛ばす版が消える", async () => {
    loadUpdaterState.mockResolvedValue({
      skippedVersion: "9.9.9",
      lastCheckedMs: 1,
    });
    const update = fakeUpdate("9.9.9", async () => {});
    check.mockResolvedValue(update);
    mount();
    await waitFor(() => expect(update.close).toHaveBeenCalled());

    fireEvent.click(screen.getByTestId("unskip"));
    await waitFor(() => expect(screen.getByTestId("skipped").textContent).toBe("-"));
  });

  /**
   * 確認は最長で上限のぶん走る。その間に解除できるので、確認の入口で読んだ値を
   * 書き戻すと**押した解除が取り消される。**
   */
  it("確認の最中に解除しても、確認の完了で飛ばす版が戻らない", async () => {
    loadUpdaterState.mockResolvedValue({ skippedVersion: "9.9.9", lastCheckedMs: 1 });

    let finishCheck!: () => void;
    check.mockReturnValue(
      new Promise((resolve) => {
        finishCheck = () => resolve(null);
      }),
    );

    mount();
    await waitFor(() => expect(check).toHaveBeenCalled());

    fireEvent.click(screen.getByTestId("unskip"));
    await waitFor(() => expect(screen.getByTestId("skipped").textContent).toBe("-"));

    finishCheck();
    await waitFor(() => expect(saveUpdaterState).toHaveBeenCalledTimes(2));
    expect(saveUpdaterState.mock.lastCall![0].skippedVersion).toBeNull();
    expect(screen.getByTestId("skipped").textContent).toBe("-");
  });

  it("(S2, E11) 閉じても飛ばす版は増えない", async () => {
    check.mockResolvedValue(fakeUpdate("9.9.9", async () => {}));
    mount();
    await settled("available");

    fireEvent.click(screen.getByTestId("dismiss"));
    await settled("idle");
    expect(screen.getByTestId("skipped").textContent).toBe("-");
  });
});

describe("設定からの確認", () => {
  it("(E17) 更新が無ければ最新版だと答える", async () => {
    mount();
    await waitFor(() => expect(saveUpdaterState).toHaveBeenCalled());

    fireEvent.click(screen.getByTestId("checkNow"));
    await waitFor(() => expect(screen.getByTestId("manual").textContent).toBe("upToDate"));
  });

  it("(E17) 確認を始めたら前の答えを消す", async () => {
    mount();
    await waitFor(() => expect(screen.getByTestId("checking").textContent).toBe("false"));
    fireEvent.click(screen.getByTestId("checkNow"));
    await waitFor(() => expect(screen.getByTestId("manual").textContent).toBe("upToDate"));

    check.mockReturnValue(new Promise(() => {}));
    fireEvent.click(screen.getByTestId("checkNow"));
    await waitFor(() => expect(screen.getByTestId("manual").textContent).toBe("-"));
  });

  it("(E17) 確認の最中に押しても2本目を走らせない", async () => {
    let answer!: (value: null) => void;
    check.mockReturnValue(new Promise((resolve) => (answer = resolve)));
    mount();
    await waitFor(() => expect(check).toHaveBeenCalledTimes(1));

    fireEvent.click(screen.getByTestId("checkNow"));
    await act(async () => {});
    expect(check).toHaveBeenCalledTimes(1);

    await act(async () => answer(null));
    await waitFor(() => expect(screen.getByTestId("checking").textContent).toBe("false"));
  });

  it("解除すると、飛ばす版が見つかったという答えを消す", async () => {
    loadUpdaterState.mockResolvedValue({ skippedVersion: "9.9.9", lastCheckedMs: null });
    check.mockResolvedValue(fakeUpdate("9.9.9", async () => {}));
    mount();
    await waitFor(() => expect(screen.getByTestId("checking").textContent).toBe("false"));
    fireEvent.click(screen.getByTestId("checkNow"));
    await waitFor(() => expect(screen.getByTestId("manual").textContent).toBe("foundButSkipped"));

    fireEvent.click(screen.getByTestId("unskip"));
    await waitFor(() => expect(screen.getByTestId("manual").textContent).toBe("-"));
  });

  it("(E17) 失敗したら押した本人には答える", async () => {
    mount();
    await waitFor(() => expect(saveUpdaterState).toHaveBeenCalled());

    check.mockRejectedValue(new Error("つながらない"));
    fireEvent.click(screen.getByTestId("checkNow"));
    await waitFor(() => expect(screen.getByTestId("manual").textContent).toBe("failed"));
    expect(phase()).toBe("idle");
  });

  it("(E17) 飛ばす版が見つかったことは伝える。告知は出さない", async () => {
    loadUpdaterState.mockResolvedValue({
      skippedVersion: "9.9.9",
      lastCheckedMs: 1,
    });
    mount();
    await waitFor(() => expect(saveUpdaterState).toHaveBeenCalled());

    check.mockResolvedValue(fakeUpdate("9.9.9", async () => {}));
    fireEvent.click(screen.getByTestId("checkNow"));
    await waitFor(() => expect(screen.getByTestId("manual").textContent).toBe("foundButSkipped"));
    expect(phase()).toBe("idle");
  });

  /**
   * 確認と取得は、確認が先に始まれば重なる（`available` の状態では確認しても
   * カードのボタンが残る）。重なったまま確認が掴み替えると、**走っている取得の
   * 相手を閉じて足元を外す。**
   */
  it("確認の最中に取得が始まったら、確認は掴み替えない", async () => {
    const first = fakeUpdate("9.9.9", async () => {
      await new Promise<void>(() => {});
    });
    check.mockResolvedValue(first);
    mount();
    await settled("available");

    let finishCheck!: (u: unknown) => void;
    check.mockReturnValue(
      new Promise((resolve) => {
        finishCheck = resolve;
      }),
    );
    fireEvent.click(screen.getByTestId("checkNow"));
    await waitFor(() => expect(check).toHaveBeenCalledTimes(2));

    fireEvent.click(screen.getByTestId("install"));
    await settled("downloading");

    const second = fakeUpdate("9.9.9", async () => {});
    finishCheck(second);
    await waitFor(() => expect(second.close).toHaveBeenCalled());
    // 取得を始めた相手は閉じられていない
    expect(first.close).not.toHaveBeenCalled();
    expect(phase()).toBe("downloading");
  });

  it("(S6, E2) 確認の最中に取得が落ちたら、確認の結果で告知へ進む", async () => {
    check.mockResolvedValue(
      fakeUpdate("9.9.9", async () => {
        throw new Error("落ちた");
      }),
    );
    mount();
    await settled("available");

    let answer!: (update: unknown) => void;
    check.mockReturnValue(new Promise((resolve) => (answer = resolve)));
    fireEvent.click(screen.getByTestId("checkNow"));
    await waitFor(() => expect(screen.getByTestId("checking").textContent).toBe("true"));

    fireEvent.click(screen.getByTestId("install"));
    await settled("error");

    answer(fakeUpdate("9.9.10", async () => {}));
    await settled("available");
    expect(screen.getByTestId("detail").textContent).toBe("9.9.10");
  });

  it("(E17) 取得の最中は確認しない", async () => {
    const { update } = pendingInstall("9.9.9");
    check.mockResolvedValue(update);
    mount();
    await settled("available");

    fireEvent.click(screen.getByTestId("install"));
    await settled("installing");

    const before = check.mock.calls.length;
    fireEvent.click(screen.getByTestId("checkNow"));
    await waitFor(() => expect(screen.getByTestId("checking").textContent).toBe("false"));
    expect(check.mock.calls.length).toBe(before);
  });

  it("(S2, E17) 告知の状態のまま確認し、掴み直した版で取得する", async () => {
    const first = fakeUpdate("9.9.9", async () => {});
    const second = fakeUpdate("9.9.10", async () => {});
    check.mockResolvedValue(first);
    mount();
    await settled("available");

    let answer!: (update: typeof second) => void;
    check.mockReturnValue(new Promise((resolve) => (answer = resolve)));
    fireEvent.click(screen.getByTestId("checkNow"));
    await waitFor(() => expect(screen.getByTestId("checking").textContent).toBe("true"));
    expect(phase()).toBe("available");

    answer(second);
    await waitFor(() => expect(screen.getByTestId("detail").textContent).toBe("9.9.10"));
    expect(screen.getByTestId("manual").textContent).toBe("found");
    expect(first.close).toHaveBeenCalled();

    fireEvent.click(screen.getByTestId("install"));
    await settled("ready");
    expect(second.downloadAndInstall).toHaveBeenCalledTimes(1);
    expect(first.downloadAndInstall).not.toHaveBeenCalled();
  });

  it("(S6, E17) 失敗の状態のまま確認し、更新が無ければ失敗を残す", async () => {
    check.mockResolvedValue(
      fakeUpdate("9.9.9", async () => {
        throw new Error("落ちた");
      }),
    );
    mount();
    await settled("available");
    fireEvent.click(screen.getByTestId("install"));
    await settled("error");

    check.mockResolvedValue(null);
    fireEvent.click(screen.getByTestId("checkNow"));
    await waitFor(() => expect(screen.getByTestId("manual").textContent).toBe("upToDate"));
    expect(phase()).toBe("error");
  });

  it("(S6, E2) 失敗の後に確認して版が見つかれば、告知へ進み取得し直せる", async () => {
    check.mockResolvedValue(
      fakeUpdate("9.9.9", async () => {
        throw new Error("落ちた");
      }),
    );
    mount();
    await settled("available");
    fireEvent.click(screen.getByTestId("install"));
    await settled("error");

    check.mockResolvedValue(fakeUpdate("9.9.9", async () => {}));
    fireEvent.click(screen.getByTestId("checkNow"));
    await settled("available");
    fireEvent.click(screen.getByTestId("install"));
    await settled("ready");
  });

  /**
   * 走っているプロセスは古いままなので、確認すると同じ版が見つかる。告知へ戻すと、
   * 「いま再起動」が消え、入れ替え済みの版をもう一度取得することになる
   */
  it("(S5, E17) 入替が終わった後は確認しない", async () => {
    const update = fakeUpdate("9.9.9", async () => {});
    check.mockResolvedValue(update);
    mount();
    await settled("available");

    fireEvent.click(screen.getByTestId("install"));
    await settled("ready");

    const before = check.mock.calls.length;
    fireEvent.click(screen.getByTestId("checkNow"));
    await waitFor(() => expect(screen.getByTestId("checking").textContent).toBe("false"));
    expect(check.mock.calls.length).toBe(before);
    expect(phase()).toBe("ready");
  });
});

/** `取得と適用` の `pending` と同じもの。describe をまたぐので別に置く */
function pendingInstall(version: string) {
  const update = fakeUpdate(version, async (emit) => {
    emit({ event: "Started", data: { contentLength: 100 } });
    emit({ event: "Finished" });
    await new Promise<void>(() => {});
  });
  return { update };
}

/**
 * Windows では適用がアプリを終わらせる（plugin がインストーラを起こした直後に `std::process::exit(0)`）。
 * 閉じる前の確認を通らないので、取得と適用を分け、保存していない入力があれば適用しない
 */
describe("Windows の適用", () => {
  const finishing = async (emit: (e: DownloadEvent) => void) => {
    emit({ event: "Started", data: { contentLength: 10 } });
    emit({ event: "Finished" });
  };

  beforeEach(() => {
    platform.mockReturnValue("windows");
  });

  it("保存していない入力があれば、取得の後に適用せず待たせる", async () => {
    const update = fakeUpdate("9.9.9", finishing);
    check.mockResolvedValue(update);
    work.mockReturnValue({ writes: [], unsavedInputs: ["課題局面のメモ"] });
    mount();
    await settled("available");

    fireEvent.click(screen.getByTestId("install"));

    await settled("awaitingExit");
    expect(screen.getByTestId("detail").textContent).toBe("課題局面のメモ:false");
    expect(update.download).toHaveBeenCalledTimes(1);
    expect(update.install).not.toHaveBeenCalled();
    expect(update.downloadAndInstall).not.toHaveBeenCalled();
  });

  it("何も残っていなければ、取得の後にそのまま適用する", async () => {
    const update = fakeUpdate("9.9.9", finishing);
    check.mockResolvedValue(update);
    mount();
    await settled("available");

    fireEvent.click(screen.getByTestId("install"));

    await waitFor(() => expect(update.install).toHaveBeenCalledTimes(1));
    expect(update.downloadAndInstall).not.toHaveBeenCalled();
  });

  it("待たせた後に始まった書き込みがあれば、押しても適用せず待たせ直す", async () => {
    const update = fakeUpdate("9.9.9", finishing);
    check.mockResolvedValue(update);
    work.mockReturnValue({ writes: [], unsavedInputs: ["課題局面のメモ"] });
    mount();
    await settled("available");
    fireEvent.click(screen.getByTestId("install"));
    await settled("awaitingExit");

    work.mockReturnValue({ writes: [3], unsavedInputs: ["課題局面のメモ"] });
    fireEvent.click(screen.getByTestId("exitAndInstall"));
    await waitFor(() =>
      expect(screen.getByTestId("detail").textContent).toBe("課題局面のメモ:true"),
    );
    expect(update.install).not.toHaveBeenCalled();
  });

  /** 閉じる前の確認と同じく、返ってこない書き込みが1本あるだけで帯から抜けられなくならない */
  it("待つよう伝えた時に走っていた書き込みがまだ終わらなくても、もう一度押せば適用する", async () => {
    const update = fakeUpdate("9.9.9", finishing);
    check.mockResolvedValue(update);
    work.mockReturnValue({ writes: [3], unsavedInputs: [] });
    mount();
    await settled("available");
    fireEvent.click(screen.getByTestId("install"));
    await settled("awaitingExit");

    fireEvent.click(screen.getByTestId("exitAndInstall"));

    await waitFor(() => expect(update.install).toHaveBeenCalledTimes(1));
  });

  it("「終了して適用」を続けて2回押しても、適用は1回", async () => {
    const update = fakeUpdate("9.9.9", finishing);
    update.install.mockReturnValue(new Promise(() => {}));
    check.mockResolvedValue(update);
    work.mockReturnValue({ writes: [], unsavedInputs: ["課題局面のメモ"] });
    mount();
    await settled("available");
    fireEvent.click(screen.getByTestId("install"));
    await settled("awaitingExit");

    const button = screen.getByTestId("exitAndInstall");
    act(() => {
      button.click();
      button.click();
    });

    await settled("installing");
    expect(update.install).toHaveBeenCalledTimes(1);
  });

  it("取得の完了の合図で「適用中」を出さず、待たせる帯へ直接進む", async () => {
    const seen: string[] = [];
    const update = fakeUpdate("9.9.9", async (emit) => {
      emit({ event: "Started", data: { contentLength: 10 } });
      emit({ event: "Finished" });
      await Promise.resolve();
      seen.push(phase() ?? "");
    });
    check.mockResolvedValue(update);
    work.mockReturnValue({ writes: [], unsavedInputs: ["課題局面のメモ"] });
    mount();
    await settled("available");

    fireEvent.click(screen.getByTestId("install"));

    await settled("awaitingExit");
    expect(seen).not.toContain("installing");
  });

  it("macOS と Linux は今までどおり取得と適用を1回で呼ぶ", async () => {
    platform.mockReturnValue("linux");
    const update = fakeUpdate("9.9.9", finishing);
    check.mockResolvedValue(update);
    work.mockReturnValue({ writes: [], unsavedInputs: ["課題局面のメモ"] });
    mount();
    await settled("available");

    fireEvent.click(screen.getByTestId("install"));

    await settled("ready");
    expect(update.downloadAndInstall).toHaveBeenCalledTimes(1);
    expect(update.download).not.toHaveBeenCalled();
  });
});
