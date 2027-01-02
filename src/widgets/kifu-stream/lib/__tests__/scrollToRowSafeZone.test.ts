import { describe, expect, test, vi } from "vitest";
import { scrollToRowSafeZone } from "@/widgets/kifu-stream/lib/scrollToRowSafeZone";

function scroller(scrollTop: number, scrollHeight = 2000) {
  return {
    clientHeight: 400,
    scrollTop,
    scrollHeight,
    scrollTo: vi.fn<(opts: ScrollToOptions) => void>(),
  };
}

const row = (offsetTop: number) => ({ offsetTop, offsetHeight: 20 }) as HTMLElement;

function scrolledTo(s: ReturnType<typeof scroller>, rowTop: number) {
  scrollToRowSafeZone(s as unknown as HTMLElement, row(rowTop), "auto");
  return s.scrollTo.mock.calls.length === 0 ? null : s.scrollTo.mock.calls[0][0].top;
}

describe("scrollToRowSafeZone", () => {
  test("中央の帯に収まる行では流さない", () => {
    expect(scrolledTo(scroller(1000), 1100)).toBeNull();
    expect(scrolledTo(scroller(1000), 1280)).toBeNull();
  });

  test("上の帯にかかる行は、帯の境目の少し手前まで戻す", () => {
    expect(scrolledTo(scroller(1000), 1099)).toBe(1007);
  });

  test("下の帯にかかる行は、帯の境目の少し手前まで進める", () => {
    expect(scrolledTo(scroller(1000), 1281)).toBe(993);
  });

  test("流す先は一覧の端を越えない", () => {
    expect(scrolledTo(scroller(100), 20)).toBe(0);
    expect(scrolledTo(scroller(1500, 1800), 1790)).toBe(1400);
  });

  test("刻みを渡すと、その倍数に揃える", () => {
    const s = scroller(1000);
    scrollToRowSafeZone(s as unknown as HTMLElement, row(1099), "auto", 20);
    expect(s.scrollTo).toHaveBeenCalledWith({ top: 1000, behavior: "auto" });
  });

  test.each([500, 505, 513, 520])(
    "一覧が低い場合は、刻みに揃えるより、行の全体（%i から）を見せる方を優先する",
    (rowTop) => {
      const s = { ...scroller(1000), clientHeight: 71 };
      const tallRow = { offsetTop: rowTop, offsetHeight: 50 } as HTMLElement;
      scrollToRowSafeZone(s as unknown as HTMLElement, tallRow, "auto", 26);

      const top = s.scrollTo.mock.calls[0][0].top!;
      expect(top).toBeLessThanOrEqual(rowTop);
      expect(top + 71).toBeGreaterThanOrEqual(rowTop + 50);
    },
  );

  test("刻みに揃えても、一覧の端を越えない", () => {
    const s = scroller(1500, 1810);
    scrollToRowSafeZone(s as unknown as HTMLElement, row(1800), "auto", 20);
    expect(s.scrollTo).toHaveBeenCalledWith({ top: 1410, behavior: "auto" });
  });

  test("渡された流し方をそのまま使う", () => {
    const s = scroller(1000);
    scrollToRowSafeZone(s as unknown as HTMLElement, row(1500), "smooth");
    expect(s.scrollTo).toHaveBeenCalledWith({ top: 1212, behavior: "smooth" });
  });
});
