// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { act, cleanup, render } from "@testing-library/react";

import type {
  EngineStartFailure,
  EngineStartFailureKind,
  EnginePhaseState,
} from "@/entities/engine";
import { ENGINE_START_FAILURE_NOTICES } from "@/entities/engine";
import type { NotifyRequest } from "@/shared/lib/notification/types";
import type { ModalType, URLParams } from "@/shared/lib/router/useURLParams";

const initialize = vi.fn<() => Promise<void>>();
const cancelStart = vi.fn<() => void>();
const engineIn = (state: EnginePhaseState): EnginePhaseState => state;
const engine = {
  state: engineIn({ phase: "idle" }),
  presetIncomplete: false,
  slowStart: false,
  initialize: () => initialize(),
  cancelStart: () => cancelStart(),
};

const failure = (kind: EngineStartFailureKind, message = "boom"): EngineStartFailure => ({
  kind,
  message,
  lastOutput: null,
  evalType: null,
});

const notify = vi.fn<(request: NotifyRequest) => void>();
const dismissByKey = vi.fn<(key: string) => void>();

type OpenModal = (modal: ModalType, extra?: Partial<URLParams>) => void;
let openModal = vi.fn<OpenModal>();

vi.mock("@/entities/engine", async (actual) => ({
  ...(await actual<typeof import("@/entities/engine")>()),
  useEngine: () => engine,
}));
vi.mock("@/shared/lib/notification/useNotifications", () => ({
  useNotify: () => ({ notify, dismiss: vi.fn(), dismissByKey }),
}));
vi.mock("@/shared/lib/router/useURLParams", () => ({ useURLParams: () => ({ openModal }) }));

const { EngineFailureBridge } = await import("@/app/providers/bridges/EngineFailureBridge");

const app = () => <EngineFailureBridge />;

function shown(at = 0) {
  const req = notify.mock.calls[at][0];
  if (req.tier === "silent") throw new Error("出さない tier（silent）で呼んでいる");
  if (req.presentation === "toast") throw new Error("自分から消える見せ方になっている");
  return req;
}

function action(label: string, at = 0) {
  const found = (shown(at).actions ?? []).find((a) => a.label === label);
  if (!found) throw new Error(`「${label}」が無い`);
  return found;
}

async function mountWith(state: EnginePhaseState) {
  engine.state = state;

  let view!: ReturnType<typeof render>;
  await act(async () => {
    view = render(app());
  });

  const draw = async () => {
    await act(async () => {
      view.rerender(app());
    });
  };

  return Object.assign(
    async (next: EnginePhaseState) => {
      engine.state = next;
      await draw();
    },
    {
      async redraw() {
        await draw();
      },
    },
  );
}

beforeEach(() => {
  notify.mockClear();
  dismissByKey.mockClear();
  initialize.mockReset();
  initialize.mockResolvedValue(undefined);
  cancelStart.mockReset();
  openModal = vi.fn<OpenModal>();
  vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("エンジンの起動に失敗したことを届ける橋", () => {
  test("種類が分からない失敗は danger の帯を出す", async () => {
    await mountWith({
      phase: "error",
      error: failure("unknown", "Engine initialization failed: no such file"),
    });

    expect(notify).toHaveBeenCalledTimes(1);
    expect(shown().tier).toBe("danger");
    expect(shown().presentation).toBe("banner");
  });

  test("設定へ送る動作を必ず持たせる", async () => {
    await mountWith({ phase: "error", error: failure("unknown") });

    await act(async () => {
      await action("設定を開く").run();
    });
    expect(openModal).toHaveBeenCalledWith("settings", { tab: "engine" });
  });

  test("種類が分からない失敗は、直した場所ごとの起動し直し方を書く", async () => {
    await mountWith({ phase: "error", error: failure("unknown") });

    expect(shown().body).toContain("設定を直したときは自動で");
    expect(shown().body).toContain("「もう一度起動」");
  });

  test("種類が分からない失敗は、最後の一手も書く", async () => {
    await mountWith({ phase: "error", error: failure("unknown") });

    expect(shown().body).toContain("アプリを再起動");
  });

  test("Rust から来た文言を画面に出さない", async () => {
    await mountWith({
      phase: "error",
      error: failure(
        "exitedEarly",
        "Communication failed: engine exited (last output: Error! : failed to read nn.bin)",
      ),
    });

    expect(`${shown().title}${shown().body}`).not.toContain("Communication failed");
    expect(`${shown().title}${shown().body}`).not.toContain("nn.bin");
  });

  test("起動できていれば何も出さない", async () => {
    await mountWith({ phase: "ready" });

    expect(notify).not.toHaveBeenCalled();
  });

  test("起動中から失敗へ落ちたときに出す", async () => {
    const move = await mountWith({ phase: "initializing" });
    expect(notify).not.toHaveBeenCalled();

    await move({ phase: "error", error: failure("unknown") });

    expect(notify).toHaveBeenCalledTimes(1);
  });

  test("起動し直せたら帯を引っ込める", async () => {
    const move = await mountWith({ phase: "error", error: failure("unknown") });
    expect(dismissByKey).not.toHaveBeenCalled();

    await move({ phase: "ready" });

    expect(dismissByKey).toHaveBeenCalledTimes(1);
    expect(dismissByKey.mock.calls[0][0]).toBe(shown().dismissKey);
  });

  test("引っ込めるための `dismissKey` を持つ", async () => {
    await mountWith({ phase: "error", error: failure("unknown") });

    expect(shown().dismissKey).toEqual(expect.any(String));
  });

  test("件数の付く鍵は持たない", async () => {
    await mountWith({ phase: "error", error: failure("unknown") });

    expect(shown().dedupeKey).toBeUndefined();
  });

  test("URL が動いただけでは出し直さない", async () => {
    const move = await mountWith({ phase: "error", error: failure("unknown") });
    expect(notify).toHaveBeenCalledTimes(1);

    openModal = vi.fn<OpenModal>();
    await move.redraw();

    expect(notify).toHaveBeenCalledTimes(1);
    expect(dismissByKey).not.toHaveBeenCalled();
  });

  test("押したときに走るのは、いまの画面の処理", async () => {
    const move = await mountWith({ phase: "error", error: failure("unknown") });
    const stale = openModal;

    openModal = vi.fn<OpenModal>();
    await move.redraw();

    await act(async () => {
      await action("設定を開く").run();
    });

    expect(openModal).toHaveBeenCalledWith("settings", { tab: "engine" });
    expect(stale).not.toHaveBeenCalled();
  });

  const EXPECTED: Record<EngineStartFailureKind, ["warning" | "danger", boolean]> = {
    spawnFailed: ["danger", true],
    quarantined: ["danger", true],
    notUsi: ["danger", true],
    exitedEarly: ["danger", true],
    evalTypeMismatch: ["danger", true],
    timedOut: ["warning", true],
    invalidValue: ["danger", false],
    cancelled: ["warning", true],
    other: ["danger", true],
    unknown: ["danger", true],
  };
  test.each(
    Object.entries(EXPECTED).map(
      ([kind, [tier, retry]]) => [kind as EngineStartFailureKind, tier, retry] as const,
    ),
  )("%s は %s の帯で、「もう一度起動」を出すか: %s", async (kind, tier, retry) => {
    await mountWith({ phase: "error", error: failure(kind) });

    const labels = (shown().actions ?? []).map((a) => a.label);
    expect(shown().tier).toBe(tier);
    expect(labels.includes("もう一度起動")).toBe(retry);
    expect(labels).toContain("設定を開く");
  });

  test("「もう一度起動」を出さない種類は、設定を直せば自動で起動し直すと言う", () => {
    const withoutRetry = Object.entries(ENGINE_START_FAILURE_NOTICES).filter(
      ([, notice]) => !notice.retry,
    );

    expect(withoutRetry.map(([kind]) => kind)).toEqual(["invalidValue"]);
    for (const [, notice] of withoutRetry) {
      expect(notice.body).toContain("設定を直せば自動でもう一度起動します");
    }
  });

  test("「もう一度起動」は起動し直す", async () => {
    await mountWith({ phase: "error", error: failure("timedOut") });

    await act(async () => {
      await action("もう一度起動").run();
    });

    expect(initialize).toHaveBeenCalledTimes(1);
  });

  test("種類ごとに違う一手を案内する", async () => {
    await mountWith({ phase: "error", error: failure("quarantined") });
    const quarantined = shown().body;
    notify.mockClear();
    cleanup();
    await mountWith({ phase: "error", error: failure("exitedEarly") });
    const exited = shown().body;

    expect(quarantined).toContain("プライバシーとセキュリティ");
    expect(exited).toContain("評価関数");
    expect(quarantined).not.toBe(exited);
  });
});

describe("起動に時間が掛かっていることを届ける", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  test("起動中が長引いたら、止めるボタンを持つ帯を出す", async () => {
    engine.slowStart = true;
    await mountWith({ phase: "initializing" });
    engine.slowStart = false;

    expect(notify).toHaveBeenCalledTimes(1);
    expect(shown().tier).toBe("warning");
    await act(async () => {
      await action("起動を中止").run();
    });
    expect(cancelStart).toHaveBeenCalledTimes(1);
  });

  test("段階を抜けたら引っ込める", async () => {
    engine.slowStart = true;
    const move = await mountWith({ phase: "initializing" });
    const key = shown().dismissKey;

    engine.slowStart = false;
    await move({ phase: "ready" });

    expect(dismissByKey).toHaveBeenCalledWith(key);
  });
});

describe("エンジンが終了したことを届ける橋", () => {
  test("文と再起動のボタンを出し、段階を抜けたら引っ込める", async () => {
    const next = await mountWith({ phase: "exited", lastOutput: null });

    expect(shown().title).toBe("エンジンが終了しました");
    await action("再起動").run();
    expect(initialize).toHaveBeenCalledTimes(1);

    await next({ phase: "initializing" });
    expect(dismissByKey).toHaveBeenCalledWith("engine-failure");
  });

  test("起動の失敗の文は出さない", async () => {
    await mountWith({ phase: "exited", lastOutput: null });

    expect(notify).toHaveBeenCalledTimes(1);
    expect(shown().title).not.toBe("エンジンを起動できませんでした");
  });
});

describe("エンジンが応答しないことを届ける橋", () => {
  test.each([
    ["noAnswer", "エンジンが中断の指示に応答しません"],
    ["unwritable", "エンジンに指示を送信できません"],
  ] as const)("%s の文と再起動のボタンを出し、段階を抜けたら引っ込める", async (reason, title) => {
    const next = await mountWith({
      phase: "unresponsive",
      unresponsiveReason: reason,
      lastOutput: null,
    });

    expect(shown().title).toBe(title);
    await action("再起動").run();
    expect(initialize).toHaveBeenCalledTimes(1);

    await next({ phase: "ready" });
    expect(dismissByKey).toHaveBeenCalledWith("engine-failure");
  });
});

describe("プリセットのエンジンが未設定の回", () => {
  test("設定へ送る帯を出し、もう一度起動は出さない", async () => {
    engine.presetIncomplete = true;
    await mountWith({ phase: "idle" });
    engine.presetIncomplete = false;

    expect(shown().title).toBe("エンジンを起動できませんでした");
    expect(() => action("もう一度起動")).toThrow();
    action("設定を開く").run();
    expect(openModal).toHaveBeenCalledWith("settings", { tab: "engine" });
  });
});
