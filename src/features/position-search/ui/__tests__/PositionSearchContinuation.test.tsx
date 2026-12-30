// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { act, cleanup, render } from "@testing-library/react";

import type { PositionHit } from "@/entities/search";

const readText = vi.fn();
const buildPlayer = vi.fn();

vi.mock("@/entities/file-tree", () => ({
  readText: (abs: string) => readText(abs),
  describeFsError: (code: string) => `fs error: ${code}`,
}));

const parseKifu = vi.fn((text: string) => ({ jkf: { text } }));

vi.mock("@/entities/kifu/api/parse", () => ({
  detectAndParseKifu: (text: string) => parseKifu(text),
}));

const PLAYER_AT_FIRST_MOVE = {
  tesuu: 1,
  currentStream: [
    {},
    { move: { color: 0, from: { x: 7, y: 7 }, to: { x: 7, y: 6 }, piece: "FU" } },
  ],
};

vi.mock("@/entities/kifu/lib/buildPlayer", () => ({
  buildPlayer: (...args: unknown[]) => {
    buildPlayer(...args);
    return PLAYER_AT_FIRST_MOVE;
  },
}));

vi.mock("@/entities/kifu/lib/advanceWithPlan", () => ({
  advanceCurrentLine: () => ({ moved: true }),
}));

const { default: PositionSearchContinuation } =
  await import("@/features/position-search/ui/PositionSearchContinuation");
const { useContinuation } = await import("@/features/position-search/model/useContinuation");

function Reader({
  activeHit,
  prefetchAbsPath,
  resolveAbsPath,
}: {
  activeHit: PositionHit | null;
  prefetchAbsPath: string | null;
  resolveAbsPath: (h: PositionHit) => string | null;
}) {
  const abs = activeHit && resolveAbsPath(activeHit);
  return (
    <PositionSearchContinuation
      continuation={useContinuation(activeHit, abs, prefetchAbsPath, 5)}
    />
  );
}

const PAST_DEBOUNCE_MS = 200;

function hitAt(fileId: number): PositionHit {
  return { occ: { fileId, gen: 1, nodeId: fileId }, cursor: { tesuu: 1, forkPointers: [] } };
}

const HIT = hitAt(1);
const OTHER = hitAt(2);

const absOf = (hit: PositionHit) => `/root/${hit.occ.fileId}.kif`;

const freshResolver = () => absOf;

function view(
  activeHit: PositionHit | null,
  resolveAbsPath: (h: PositionHit) => string | null,
  prefetchHit: PositionHit | null = null,
) {
  return (
    <Reader
      activeHit={activeHit}
      prefetchAbsPath={prefetchHit ? absOf(prefetchHit) : null}
      resolveAbsPath={resolveAbsPath}
    />
  );
}

const BEFORE_PREFETCH_MS = 200;
const PAST_PREFETCH_MS = 400;

async function settle() {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(PAST_DEBOUNCE_MS);
  });
}

async function advance(ms: number) {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
}

const readPaths = () => readText.mock.calls.map(([abs]) => abs as string);

beforeEach(() => {
  vi.useFakeTimers();
  readText.mockReset();
  readText.mockResolvedValue({ success: true, data: "kif text" });
  buildPlayer.mockReset();
  parseKifu.mockReset().mockImplementation((text: string) => ({ jkf: { text } }));
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("この先の手を取り直す回数", () => {
  test("引き方だけが作り直されても、同じ行なら取り直さない", async () => {
    let v!: ReturnType<typeof render>;
    await act(async () => {
      v = render(view(HIT, freshResolver()));
    });
    await settle();
    expect(buildPlayer).toHaveBeenCalledTimes(1);
    expect(v.container.textContent).toContain("☗７六歩");

    for (let i = 0; i < 5; i++) {
      await act(async () => {
        v.rerender(view(HIT, freshResolver()));
      });
      await settle();
    }

    expect(buildPlayer).toHaveBeenCalledTimes(1);
    expect(readPaths()).toEqual(["/root/1.kif"]);
  });

  test("行が変われば取り直す", async () => {
    let v!: ReturnType<typeof render>;
    await act(async () => {
      v = render(view(HIT, freshResolver()));
    });
    await settle();

    await act(async () => {
      v.rerender(view(OTHER, freshResolver()));
    });
    await settle();

    expect(readPaths()).toEqual(["/root/1.kif", "/root/2.kif"]);
  });

  test("引けなかったパスが後から引けるようになったら読む", async () => {
    let v!: ReturnType<typeof render>;
    await act(async () => {
      v = render(view(HIT, () => null));
    });
    await settle();
    expect(readText).not.toHaveBeenCalled();

    await act(async () => {
      v.rerender(view(HIT, freshResolver()));
    });
    await settle();

    expect(readText).toHaveBeenCalledTimes(1);
  });
});

describe("矢印で駆け抜けたとき", () => {
  test("10行ぶん動いても、読むのは止まった1行だけ", async () => {
    let v!: ReturnType<typeof render>;
    await act(async () => {
      v = render(view(hitAt(0), freshResolver()));
    });

    for (let i = 1; i <= 10; i++) {
      await act(async () => {
        v.rerender(view(hitAt(i), freshResolver()));
      });
      await act(async () => {
        await vi.advanceTimersByTimeAsync(33);
      });
    }

    await settle();

    expect(readPaths()).toEqual(["/root/10.kif"]);
  });
});

describe("選択が外れたとき", () => {
  test("読みの解決前に行き先が消えたら、その結果は画面へ出さない", async () => {
    let settleRead!: (v: unknown) => void;
    readText.mockImplementation(() => new Promise((resolve) => (settleRead = resolve)));

    let v!: ReturnType<typeof render>;
    await act(async () => {
      v = render(view(HIT, freshResolver()));
    });
    await settle();
    expect(readPaths()).toEqual(["/root/1.kif"]);

    await act(async () => {
      v.rerender(view(null, freshResolver()));
    });

    await act(async () => {
      settleRead({ success: true, data: "kif text" });
    });

    expect(buildPlayer).not.toHaveBeenCalled();
    expect(v.container.textContent).toContain("続きの手はありません");
  });
});

describe("次の1行の先読み", () => {
  test("落ち着いたら、次に選ばれそうな1行を読んでおく", async () => {
    await act(async () => {
      render(view(HIT, freshResolver(), OTHER));
    });

    await settle();
    expect(readPaths()).toEqual(["/root/1.kif"]);

    await advance(PAST_PREFETCH_MS);

    expect(readPaths()).toEqual(["/root/1.kif", "/root/2.kif"]);
  });

  test("先読みしてあった行へ移ると、待たずに出る", async () => {
    let v!: ReturnType<typeof render>;
    await act(async () => {
      v = render(view(HIT, freshResolver(), OTHER));
    });
    await settle();
    await advance(PAST_PREFETCH_MS);
    buildPlayer.mockReset();

    await act(async () => {
      v.rerender(view(OTHER, freshResolver(), hitAt(3)));
    });
    await advance(1);

    expect(buildPlayer).toHaveBeenCalledTimes(1);
  });

  test("矢印で駆け抜けている間は先読みしない", async () => {
    let v!: ReturnType<typeof render>;
    await act(async () => {
      v = render(view(hitAt(0), freshResolver(), hitAt(1)));
    });

    for (let i = 1; i <= 10; i++) {
      await act(async () => {
        v.rerender(view(hitAt(i), freshResolver(), hitAt(i + 1)));
      });
      await advance(33);
    }

    expect(readPaths()).toEqual([]);

    await advance(PAST_PREFETCH_MS);
    expect(readPaths()).toEqual(["/root/10.kif", "/root/11.kif"]);
  });

  test("選んでいる行より先に先読みが走らない", async () => {
    await act(async () => {
      render(view(HIT, freshResolver(), OTHER));
    });

    await advance(BEFORE_PREFETCH_MS);

    expect(readPaths()).toEqual(["/root/1.kif"]);
  });
});

describe("同じ棋譜への読み", () => {
  test("読んでいる最中に戻ってきても、2度は読まない", async () => {
    const pending = new Map<string, (v: unknown) => void>();
    readText.mockImplementation(
      (abs: string) => new Promise((resolve) => pending.set(abs, resolve)),
    );

    let v!: ReturnType<typeof render>;
    await act(async () => {
      v = render(view(HIT, freshResolver()));
    });
    await settle();
    expect(readPaths()).toEqual(["/root/1.kif"]);

    await act(async () => {
      v.rerender(view(OTHER, freshResolver()));
    });
    await settle();

    await act(async () => {
      v.rerender(view(HIT, freshResolver()));
    });
    await settle();

    expect(readPaths()).toEqual(["/root/1.kif", "/root/2.kif"]);
  });

  test("読み終わった棋譜へ戻っても、読み直さない", async () => {
    let v!: ReturnType<typeof render>;
    await act(async () => {
      v = render(view(HIT, freshResolver()));
    });
    await settle();

    await act(async () => {
      v.rerender(view(OTHER, freshResolver()));
    });
    await settle();

    await act(async () => {
      v.rerender(view(HIT, freshResolver()));
    });
    await settle();

    expect(readPaths()).toEqual(["/root/1.kif", "/root/2.kif"]);
  });

  test("上限を超えたら古いものから落とす", async () => {
    const huge = "x".repeat(1_100_000);
    readText.mockResolvedValue({ success: true, data: huge });

    let v!: ReturnType<typeof render>;
    await act(async () => {
      v = render(view(HIT, freshResolver()));
    });
    await settle();

    await act(async () => {
      v.rerender(view(OTHER, freshResolver()));
    });
    await settle();

    await act(async () => {
      v.rerender(view(HIT, freshResolver()));
    });
    await settle();

    expect(readPaths()).toEqual(["/root/1.kif", "/root/2.kif", "/root/1.kif"]);
  });

  test("読めなかったときは、続きなしと別に、理由を出す", async () => {
    readText.mockResolvedValue({ success: false, error: { code: "permission_denied" } });

    let v!: ReturnType<typeof render>;
    await act(async () => {
      v = render(view(HIT, freshResolver()));
    });
    await settle();

    expect(v.container.textContent).not.toContain("（続きなし）");
    expect(v.container.textContent).toContain("棋譜を読み込めませんでした");
    expect(v.container.textContent).toContain("fs error: permission_denied");
  });

  test("棋譜として読めなければ、その断りを1度だけ出す", async () => {
    parseKifu.mockImplementation(() => {
      throw new Error("棋譜を読み込めませんでした。");
    });

    let v!: ReturnType<typeof render>;
    await act(async () => {
      v = render(view(HIT, freshResolver()));
    });
    await settle();

    expect(v.container.textContent?.split("棋譜を読み込めませんでした").length).toBe(2);
  });

  test("読めたのに局面から辿れなければ、読めなかったとは出さない", async () => {
    buildPlayer.mockImplementation(() => {
      throw new Error("31手目に有効な棋譜がありません");
    });

    let v!: ReturnType<typeof render>;
    await act(async () => {
      v = render(view(HIT, freshResolver()));
    });
    await settle();

    expect(v.container.textContent).not.toContain("読み込めませんでした");
    expect(v.container.textContent).not.toContain("（続きなし）");
    expect(v.container.textContent).toContain("この局面から先を辿れませんでした");
  });

  test("読みに失敗した棋譜は抱えない（選び直せばもう一度読む）", async () => {
    readText.mockImplementation((abs: string) =>
      abs === "/root/1.kif"
        ? Promise.resolve({ success: false, error: { code: "permission_denied" } })
        : Promise.resolve({ success: true, data: "kif text" }),
    );

    let v!: ReturnType<typeof render>;
    await act(async () => {
      v = render(view(HIT, freshResolver()));
    });
    await settle();

    await act(async () => {
      v.rerender(view(OTHER, freshResolver()));
    });
    await settle();

    await act(async () => {
      v.rerender(view(HIT, freshResolver()));
    });
    await settle();

    expect(readPaths()).toEqual(["/root/1.kif", "/root/2.kif", "/root/1.kif"]);
  });
});

describe("読み込みの表示", () => {
  test("別の行へ移ったら、読み終わるまで前の行の手を出さない", async () => {
    const v = render(view(HIT, absOf));
    await settle();
    expect(v.container.textContent).toContain("☗７六歩");

    v.rerender(view(OTHER, absOf));
    expect(v.container.textContent).toContain("読み込み中…");
    expect(v.container.textContent).not.toContain("☗７六歩");
  });

  test("移った後に、前の行の棋譜を読めなかったと届いても、出さない", async () => {
    let refuse!: (error: Error) => void;
    readText.mockImplementation((abs: string) =>
      abs === "/root/1.kif"
        ? new Promise((_, reject) => (refuse = reject))
        : Promise.resolve({ success: true, data: "kif text" }),
    );
    const v = render(view(HIT, absOf));
    await settle();
    v.rerender(view(OTHER, absOf));
    await settle();
    await act(async () => refuse(new Error("読めない")));

    expect(v.container.textContent).toContain("☗７六歩");
    expect(v.container.textContent).not.toContain("読めない");
  });
});
