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

/**
 * エンジンを起動できなかったことを利用者へ届けるのはこの橋
 * （`failure-surfacing.md` の F-9）。
 *
 * **この橋の外に、エンジンの失敗を描く UI は無い。** ここが黙ると、失敗は
 * どの画面にも出ないまま「解析が始まらない」だけになる。
 */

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

/** 失敗の値。**種類だけが文言を決める**ので、理由の文字列は何でもよい */
const failure = (kind: EngineStartFailureKind, message = "boom"): EngineStartFailure => ({
  kind,
  message,
  lastOutput: null,
  evalType: null,
});

const notify = vi.fn<(request: NotifyRequest) => void>();
const dismissByKey = vi.fn<(key: string) => void>();

/**
 * 実物は render のたびに別物を返しうる。`openModal` は `searchParams` に依存する
 * `useCallback` なので、URL が動けば同一性が変わる（`useURLParams`）。
 * 固定した1つを返す形にすると、橋が最新を掴めているかを見られない
 */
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

/** **毎回新しい要素を作る。** 同じ要素を渡し直すと React がサブツリーの描き直しを省く */
const app = () => <EngineFailureBridge />;

/**
 * 出した通知。**自分から消える通知をここで落とす**ので、各テストは動作も鍵も
 * そのまま読める（`silent` は見せ方を持たず、自動で消えるトーストは動作を持てない）
 */
function shown(at = 0) {
  const req = notify.mock.calls[at][0];
  if (req.tier === "silent") throw new Error("出さない tier（silent）で呼んでいる");
  if (req.presentation === "toast") throw new Error("自分から消える見せ方になっている");
  return req;
}

/** 帯の動作を名前で引く。並びに頼ると「もう一度起動」の有無で指す先がずれる */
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
    /** エンジンの段階（`phase`）が動いた、を実物と同じ順序で起こす */
    async (next: EnginePhaseState) => {
      engine.state = next;
      await draw();
    },
    {
      /** 段階は動かさず、画面（URL）だけが動いた回 */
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
  /**
   * 設定タブを開いていなくても、起動できなかったことが分かる。
   * 帯なのは `failure-surfacing.md` の F-9 の割り当てで、解析ペインを開いていない利用者にも届く。
   */
  test("種類が分からない失敗は danger の帯を出す", async () => {
    await mountWith({
      phase: "error",
      error: failure("unknown", "Engine initialization failed: no such file"),
    });

    expect(notify).toHaveBeenCalledTimes(1);
    expect(shown().tier).toBe("danger");
    expect(shown().presentation).toBe("banner");
  });

  /**
   * 帯は作業画面を押し下げて残るので、閉じる以外にやることが無い帯を出してはいけない
   * （`NotifyRequest` の banner）。`failure-surfacing.md` の F-9 の復帰導線は設定。
   */
  test("設定へ送る動作を必ず持たせる", async () => {
    await mountWith({ phase: "error", error: failure("unknown") });

    await act(async () => {
      await action("設定を開く").run();
    });
    // プリセットを直す場所まで開く。タブを指さないと、押した先で
    // ワークスペースの設定が出る（`SettingsPanel` の既定）
    expect(openModal).toHaveBeenCalledWith("settings", { tab: "engine" });
  });

  /**
   * 種類が分からない失敗（`unknown` / `other`）は、**直した場所ごとに起動し直す経路を書く**。
   * 設定を直した回は自動で起動し直すが、ファイルや権限を直した回は設定が変わらないので、
   * 「もう一度起動」を押す場所を書かないと行き止まりになる
   */
  test("種類が分からない失敗は、直した場所ごとの起動し直し方を書く", async () => {
    await mountWith({ phase: "error", error: failure("unknown") });

    expect(shown().body).toContain("設定を直したときは自動で");
    expect(shown().body).toContain("「もう一度起動」");
  });

  /** それでも起動しない回の最後の一手（種類が分からない失敗） */
  test("種類が分からない失敗は、最後の一手も書く", async () => {
    await mountWith({ phase: "error", error: failure("unknown") });

    expect(shown().body).toContain("アプリを再起動");
  });

  /** 内部の語とエンジンの出力を画面に出さない（`NotifyRequest` の `title` / `body`） */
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

  /**
   * 利用者が実際に踏む筋。起動中から失敗へ落ちる。
   * 段階を1つだけ与えるテストは、マウント時にしか見ない実装でも全部緑になるので、
   * **失敗へ落ちる切り替え**を踏むのはここだけ（抜ける側は下の「引っ込める」）。
   */
  test("起動中から失敗へ落ちたときに出す", async () => {
    const move = await mountWith({ phase: "initializing" });
    expect(notify).not.toHaveBeenCalled();

    await move({ phase: "error", error: failure("unknown") });

    expect(notify).toHaveBeenCalledTimes(1);
  });

  /**
   * 設定を直せば起動し直す（`engine.md` の (S3, E3)）。そのとき帯が残ると、
   * 動いているエンジンの上に「起動できませんでした」が出たまま**作業画面を押し下げ続ける**。
   */
  test("起動し直せたら帯を引っ込める", async () => {
    const move = await mountWith({ phase: "error", error: failure("unknown") });
    expect(dismissByKey).not.toHaveBeenCalled();

    await move({ phase: "ready" });

    expect(dismissByKey).toHaveBeenCalledTimes(1);
    expect(dismissByKey.mock.calls[0][0]).toBe(shown().dismissKey);
  });

  /**
   * 帯は条件と結び付いているので、**出した `dismissKey` で引っ込められること**が要る。
   * `dismissKey` が無いと `dismissByKey` の指し先が無く、出しっぱなしになる。
   */
  test("引っ込めるための `dismissKey` を持つ", async () => {
    await mountWith({ phase: "error", error: failure("unknown") });

    expect(shown().dismissKey).toEqual(expect.any(String));
  });

  /**
   * 重複をまとめる鍵は持たない。この帯は条件から出ていて2枚目が積まれようがないので、
   * まとめる鍵にすると「1件」が出たまま動かない（`Notification.count`）。
   */
  test("件数の付く鍵は持たない", async () => {
    await mountWith({ phase: "error", error: failure("unknown") });

    expect(shown().dedupeKey).toBeUndefined();
  });

  /**
   * 画面を動かしても帯を積み直さない。`openModal` は URL が変わるたびに別物になるので、
   * effect の依存に入れると cleanup → `notify` が走り、**利用者が閉じた帯が黙って戻る**。
   */
  test("URL が動いただけでは出し直さない", async () => {
    const move = await mountWith({ phase: "error", error: failure("unknown") });
    expect(notify).toHaveBeenCalledTimes(1);

    openModal = vi.fn<OpenModal>();
    await move.redraw();

    expect(notify).toHaveBeenCalledTimes(1);
    expect(dismissByKey).not.toHaveBeenCalled();
  });

  /**
   * 依存から外すぶん、**押したときに掴んでいるのは最新でなければならない**。
   * 古いほうを掴むと、押した時点の URL ではなく帯を出した時点の URL に対して
   * `navigate` することになる。
   */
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

  /**
   * 種類ごとの tier と「もう一度起動」。**2つは別の軸**（`ENGINE_START_FAILURE_NOTICES` の doc）——
   * `quarantined` は `danger` なのに「もう一度起動」を出す。tier から再試行を導く形に寄せると、
   * macOS で許可した後に押すボタンが消え、同じ設定なので自動でも起動しない。
   *
   * 表は種類を鍵にした `Record` なので、種類を足して行を書き忘れると tsc が落ちる
   */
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

  /**
   * 行き止まりの帯を作らない。「もう一度起動」を出さない種類は、設定を直すしか道が無く、
   * 直せば自動で起動し直す種類でなければならない（本文がそれを言う）。原因が設定の外にも
   * ありうる種類で出さないと、ファイルや権限を直し終えた利用者に押すボタンが残らない
   */
  test("「もう一度起動」を出さない種類は、設定を直せば自動で起動し直すと言う", () => {
    const withoutRetry = Object.entries(ENGINE_START_FAILURE_NOTICES).filter(
      ([, notice]) => !notice.retry,
    );

    expect(withoutRetry.map(([kind]) => kind)).toEqual(["invalidValue"]);
    for (const [, notice] of withoutRetry) {
      expect(notice.body).toContain("設定を直せば自動でもう一度起動します");
    }
  });

  /** 押したら、いまの設定で起動し直す（`useEngine().initialize`） */
  test("「もう一度起動」は起動し直す", async () => {
    await mountWith({ phase: "error", error: failure("timedOut") });

    await act(async () => {
      await action("もう一度起動").run();
    });

    expect(initialize).toHaveBeenCalledTimes(1);
  });

  /**
   * 種類ごとに本文が違うこと。**同じ文言に潰すと、何を直せばよいかが種類から届かない**
   * （macOS が止めたものに「エンジンの場所を確認して」と案内する）
   */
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

  /**
   * `readyok` の待ちに上限は無い。帯が無いと、答えないエンジンを選んだ回に起動中のまま
   * 何も出ず、止めるボタンもどこにも無い
   */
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
