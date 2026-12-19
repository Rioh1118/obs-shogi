import { beforeEach, describe, expect, test, vi } from "vitest";

const formatted = vi.hoisted(() => ({ count: 0 }));
vi.mock("@/shared/lib/shogi/moveText", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/shared/lib/shogi/moveText")>();
  const mocked = {
    ...actual,
    formatMoveSequence: ((...args: Parameters<typeof actual.formatMoveSequence>) => {
      formatted.count += 1;
      return actual.formatMoveSequence(...args);
    }) as typeof actual.formatMoveSequence,
  };
  return mocked satisfies typeof import("@/shared/lib/shogi/moveText");
});

const { formatPv } = await import("@/widgets/analysis-pane/lib/formattedPv");
const { MAX_VISIBLE_CANDIDATES } = await import("@/widgets/analysis-pane/lib/candidateRows");

const HIRATE = "lnsgkgsnl/1r5b1/ppppppppp/9/9/9/PPPPPPPPP/1B5R1/LNSGKGSNL b - 1";
/** 同じ局面で手数だけ違う SFEN。鍵は別になる */
const hirateAt = (ply: number) => HIRATE.replace(/ 1$/, ` ${ply}`);

beforeEach(() => {
  formatted.count = 0;
});

describe("読み筋の表記", () => {
  test("同じ局面と手順なら、組み直さずに前の結果を返す", () => {
    const first = formatPv(HIRATE, ["7g7f", "3c3d"]);
    const again = formatPv(HIRATE, ["7g7f", "3c3d"]);

    expect(again).toBe(first);
    expect(first).toHaveLength(2);
    expect(formatted.count).toBe(1);
  });

  test("手順か局面が違えば組み直す", () => {
    formatPv(HIRATE, ["2g2f"]);
    formatPv(HIRATE, ["2g2f", "8c8d"]);
    formatPv(hirateAt(3), ["2g2f"]);

    expect(formatted.count).toBe(3);
  });

  test("表に並ぶ本数の数回分を超えたら、いちばん長く使っていない読み筋から忘れる", () => {
    const capacity = MAX_VISIBLE_CANDIDATES * 4;
    for (let ply = 1; ply <= capacity; ply++) formatPv(hirateAt(ply), ["7g7f"]);
    // 最初の1本を使い直す。忘れるのは2本目からになる
    formatPv(hirateAt(1), ["7g7f"]);
    formatted.count = 0;

    formatPv(hirateAt(capacity + 1), ["7g7f"]);
    formatPv(hirateAt(1), ["7g7f"]);
    formatPv(hirateAt(2), ["7g7f"]);

    expect(formatted.count).toBe(2);
  });
});
