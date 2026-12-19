import { describe, expect, test } from "vitest";
import {
  CHART_PADDING,
  chartXMax,
  nearestPly,
  plyToX,
  pointRadius,
  tickStep,
  valueToY,
  type ChartFrame,
} from "@/widgets/eval-trend/lib/chartGeometry";

/** 線と点を描く範囲が横 1000px・縦 100px になる大きさ */
const frame = (xMax: number): ChartFrame => ({
  width: CHART_PADDING.left + 1000 + CHART_PADDING.right,
  height: CHART_PADDING.top + 100 + CHART_PADDING.bottom,
  xMax,
});

describe("chartXMax", () => {
  test("終わった棋譜は最後の手数が右端", () => {
    expect(chartXMax(112, false)).toBe(112);
  });

  test("対局が続いている間は、次の手の余白として 10 を足す", () => {
    expect(chartXMax(34, true)).toBe(44);
  });

  test("10 より小さくしない", () => {
    expect(chartXMax(0, false)).toBe(10);
    expect(chartXMax(0, true)).toBe(10);
    expect(chartXMax(3, false)).toBe(10);
  });
});

describe("plyToX と valueToY", () => {
  test("左端が 0 手、右端が xMax", () => {
    expect(plyToX(frame(100), 0)).toBe(CHART_PADDING.left);
    expect(plyToX(frame(100), 100)).toBe(CHART_PADDING.left + 1000);
  });

  test("上が先手有利。+2000 が上端、0 が中央、-2000 が下端", () => {
    expect(valueToY(frame(100), 2000)).toBe(CHART_PADDING.top);
    expect(valueToY(frame(100), 0)).toBe(CHART_PADDING.top + 50);
    expect(valueToY(frame(100), -2000)).toBe(CHART_PADDING.top + 100);
  });
});

describe("nearestPly", () => {
  test("いちばん近い手数を選ぶ。点の真上でなくてよい", () => {
    // 1手 10px。34手目は 340px、35手目は 350px の位置
    expect(nearestPly(frame(100), CHART_PADDING.left + 344, 100)).toBe(34);
    expect(nearestPly(frame(100), CHART_PADDING.left + 346, 100)).toBe(35);
  });

  test("左の外は 0 手目、右の余白は最後の手に収める", () => {
    expect(nearestPly(frame(44), 0, 34)).toBe(0);
    expect(nearestPly(frame(44), CHART_PADDING.left + 1000, 34)).toBe(34);
  });
});

describe("tickStep", () => {
  test("目盛りの文字の間が 44px 以上になる最小の刻み", () => {
    // 1手 10px なら 5 手で 50px
    expect(tickStep(frame(100))).toBe(5);
    // 1手 3.8px（260手）なら 20 手で 76px、10 手では 38px で足りない
    expect(tickStep(frame(260))).toBe(20);
  });
});

describe("pointRadius", () => {
  test("手と手の間が 4px 以上なら大きい点、詰まれば小さい点", () => {
    expect(pointRadius(frame(250))).toBe(2.5);
    expect(pointRadius(frame(260))).toBe(2);
  });
});
