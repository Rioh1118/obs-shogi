// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, test, vi } from "vitest";
import { CHART_PADDING, type ChartFrame } from "@/widgets/eval-trend/lib/chartGeometry";
import type { EvalSeries } from "@/widgets/eval-trend/lib/evalSeries";
import TrendChart from "@/widgets/eval-trend/ui/TrendChart";

const FRAME: ChartFrame = {
  width: CHART_PADDING.left + 1000 + CHART_PADDING.right,
  height: 150,
  xMax: 100,
};

const SERIES: EvalSeries = {
  lastPly: 6,
  points: [
    { ply: 1, side: "sente", value: { kind: "centipawn", value: 30 } },
    { ply: 2, side: "gote", value: { kind: "centipawn", value: 20 } },
    { ply: 3, side: "sente", value: { kind: "centipawn", value: 800 } },
    { ply: 4, side: "gote", value: { kind: "centipawn", value: -400 } },
    { ply: 6, side: "gote", value: { kind: "mate", mater: "gote", moves: 3 } },
  ],
  moveTexts: ["", "☗７六歩", "☖３四歩", "☗２六歩", "☖８四歩", "☗２五歩", "☖８五歩"],
};

function plotOf(container: HTMLElement): SVGSVGElement {
  const svg = container.querySelector("svg");
  if (!svg) throw new Error("グラフが描かれていない");
  svg.getBoundingClientRect = () => ({ left: 0, top: 0 }) as DOMRect;
  return svg;
}

const xOf = (ply: number) => CHART_PADDING.left + ply * 10;

afterEach(() => cleanup());

describe("評価値のグラフ", () => {
  test("AC-V19: 値のある手には全部点を描き、同じ側の点を直線で結ぶ。値の無い手は飛ばす", () => {
    const { container } = render(
      <TrendChart series={SERIES} frame={FRAME} boardPly={0} onSelectPly={vi.fn()} />,
    );

    const sente = container.querySelector('[data-side="sente"]');
    const gote = container.querySelector('[data-side="gote"]');
    expect(container.querySelectorAll("path")).toHaveLength(0);
    expect(sente?.querySelector("polyline")?.getAttribute("points")?.split(" ")).toHaveLength(2);
    expect(gote?.querySelector("polyline")?.getAttribute("points")?.split(" ")).toHaveLength(3);
    expect([...(sente?.querySelectorAll("[data-ply]") ?? [])].map((e) => e.tagName)).toEqual([
      "circle",
      "circle",
    ]);
    expect([...(gote?.querySelectorAll("[data-ply]") ?? [])].map((e) => e.tagName)).toEqual([
      "rect",
      "rect",
      "rect",
    ]);
    expect(container.querySelector('[data-ply="5"]')).toBeNull();
  });

  test("値のある手が1つも無い側は線を描かない", () => {
    const { container } = render(
      <TrendChart
        series={{ ...SERIES, points: SERIES.points.filter((p) => p.side === "gote") }}
        frame={FRAME}
        boardPly={0}
        onSelectPly={vi.fn()}
      />,
    );

    expect(container.querySelector('[data-side="sente"]')).toBeNull();
  });

  test("AC-V9: 盤の手数に縦の線を引き、その手の点を大きくする", () => {
    const { container } = render(
      <TrendChart series={SERIES} frame={FRAME} boardPly={3} onSelectPly={vi.fn()} />,
    );

    expect(screen.getByTestId("trend-chart-now").getAttribute("x1")).toBe(String(xOf(3)));
    expect(container.querySelector('[data-ply="3"]')?.getAttribute("r")).toBe("4");
    expect(container.querySelector('[data-ply="1"]')?.getAttribute("r")).toBe("2.5");
  });

  test("AC-V17: 押すと、押した位置にいちばん近い手数を渡す。0手目も選べる", () => {
    const onSelectPly = vi.fn();
    const { container } = render(
      <TrendChart series={SERIES} frame={FRAME} boardPly={0} onSelectPly={onSelectPly} />,
    );
    const svg = plotOf(container);

    fireEvent.click(svg, { clientX: xOf(4) - 3 });
    fireEvent.click(svg, { clientX: xOf(0) + 2 });

    expect(onSelectPly.mock.calls).toEqual([[4], [0]]);
  });

  test("対局中の右の余白を押しても、最後の手より先へは移らない", () => {
    const onSelectPly = vi.fn();
    const { container } = render(
      <TrendChart series={SERIES} frame={FRAME} boardPly={0} onSelectPly={onSelectPly} />,
    );

    fireEvent.click(plotOf(container), { clientX: xOf(50) });

    expect(onSelectPly).toHaveBeenCalledWith(6);
  });

  test("AC-V18: 指を置くと、いちばん近い手の手数・手・値を出し、離すと消す。盤は動かない", () => {
    const onSelectPly = vi.fn();
    const { container } = render(
      <TrendChart series={SERIES} frame={FRAME} boardPly={0} onSelectPly={onSelectPly} />,
    );
    const svg = plotOf(container);

    const sideOf = (ply: number) =>
      Number(container.querySelector(`[data-ply="${ply}"]`)?.getAttribute("width"));
    const resting = sideOf(6);

    fireEvent.pointerMove(svg, { clientX: xOf(6) + 1 });
    expect(screen.getByText("6手目 ☖８五歩 評価値 -詰3")).toBeTruthy();
    expect(screen.getByTestId("trend-chart-hover").getAttribute("x1")).toBe(String(xOf(6)));
    expect(sideOf(6)).toBeGreaterThan(resting);
    expect(container.querySelector('[data-ply="6"]')?.classList).not.toContain(
      "trend-chart__point--on",
    );

    fireEvent.pointerMove(svg, { clientX: xOf(5) });
    expect(screen.getByText("5手目 ☗２五歩 評価値なし")).toBeTruthy();

    fireEvent.pointerMove(svg, { clientX: xOf(0) });
    expect(screen.getByText("開始局面")).toBeTruthy();

    fireEvent.pointerLeave(svg);
    expect(screen.queryByText("開始局面")).toBeNull();
    expect(screen.queryByTestId("trend-chart-hover")).toBeNull();
    expect(onSelectPly).not.toHaveBeenCalled();
  });

  test("AC-V8: 範囲を超える値と詰みは端に描く", () => {
    const { container } = render(
      <TrendChart
        series={{
          ...SERIES,
          points: [
            { ply: 1, side: "sente", value: { kind: "centipawn", value: 5000 } },
            { ply: 2, side: "gote", value: { kind: "mate", mater: "gote", moves: null } },
          ],
        }}
        frame={FRAME}
        boardPly={0}
        onSelectPly={vi.fn()}
      />,
    );

    expect(container.querySelector('[data-ply="1"]')?.getAttribute("cy")).toBe(
      String(CHART_PADDING.top),
    );
    const bottom = FRAME.height - CHART_PADDING.bottom;
    const square = container.querySelector('[data-ply="2"]');
    const center = Number(square?.getAttribute("y")) + Number(square?.getAttribute("height")) / 2;
    expect(center).toBeCloseTo(bottom);
  });
});

describe("軸の文字", () => {
  test("縦は上端・0・下端だけ、横は 0 から右端まで等間隔に出す", () => {
    const { container } = render(
      <TrendChart series={SERIES} frame={FRAME} boardPly={0} onSelectPly={vi.fn()} />,
    );

    const texts = [...container.querySelectorAll("text")].map((el) => el.textContent);
    expect(texts.slice(0, 3)).toEqual(["+2000", "0", "-2000"]);
    expect(texts.slice(3)).toEqual(Array.from({ length: 21 }, (_, i) => String(i * 5)));
    expect(container.querySelectorAll("line.trend-chart__grid")).toHaveLength(4);
  });
});

test("指を置いた手の文は、左半分では右側に、右半分では左側に出す", () => {
  const { container } = render(
    <TrendChart
      series={{ ...SERIES, lastPly: 100 }}
      frame={FRAME}
      boardPly={0}
      onSelectPly={vi.fn()}
    />,
  );
  const tipStyle = () => container.querySelector<HTMLElement>(".trend-chart__tip")!.style;

  fireEvent.pointerMove(plotOf(container), { clientX: xOf(10) });
  expect([tipStyle().left, tipStyle().right]).toEqual([`${xOf(10) + 10}px`, ""]);

  fireEvent.pointerMove(plotOf(container), { clientX: xOf(90) });
  expect([tipStyle().left, tipStyle().right]).toEqual(["", `${FRAME.width - xOf(90) + 10}px`]);
});
