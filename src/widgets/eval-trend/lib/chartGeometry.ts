import { EVAL_CLAMP } from "@/widgets/eval-trend/lib/evalSeries";

/** グラフの描画の範囲の外側の余白（px）。左に縦軸の文字、下に横軸の文字を表示する。 */
export const CHART_PADDING = { left: 48, right: 14, top: 8, bottom: 16 } as const;

const MIN_TICK_GAP = 44;
const TICK_STEPS = [5, 10, 20, 50, 100, 200, 500] as const;

const ROOMY_PLY_GAP = 4;

/** グラフの大きさ（px）と、横軸の右端の手数。 */
export type ChartFrame = { width: number; height: number; xMax: number };

/** 横軸の右端の手数を返す。`growing` は、対局が続いて指し手が増える場合に true にする。 */
export function chartXMax(lastPly: number, growing: boolean): number {
  return Math.max(10, lastPly + (growing ? 10 : 0));
}

function plotWidth(frame: ChartFrame): number {
  return Math.max(0, frame.width - CHART_PADDING.left - CHART_PADDING.right);
}

export function plyToX(frame: ChartFrame, ply: number): number {
  return CHART_PADDING.left + (plotWidth(frame) * ply) / frame.xMax;
}

/** 先手から見た評価値を縦の位置（px）に変換する。`value` は `EVAL_CLAMP` の範囲にして渡す。 */
export function valueToY(frame: ChartFrame, value: number): number {
  const plotHeight = Math.max(0, frame.height - CHART_PADDING.top - CHART_PADDING.bottom);
  return CHART_PADDING.top + (plotHeight * (EVAL_CLAMP - value)) / (2 * EVAL_CLAMP);
}

/** 横の位置（px）に最も近い手数を、0から `lastPly` の範囲で返す。 */
export function nearestPly(frame: ChartFrame, x: number, lastPly: number): number {
  const width = plotWidth(frame);
  if (width === 0) return 0;
  const ply = Math.round(((x - CHART_PADDING.left) / width) * frame.xMax);
  return Math.max(0, Math.min(lastPly, ply));
}

/** 横軸の文字が重ならない、最小の目盛りの間隔（手数）を返す。 */
export function tickStep(frame: ChartFrame): number {
  const pxPerPly = plotWidth(frame) / frame.xMax;
  return (
    TICK_STEPS.find((step) => step * pxPerPly >= MIN_TICK_GAP) ?? TICK_STEPS[TICK_STEPS.length - 1]
  );
}

/** 点の半径（px）を返す。手と手の間隔が狭い場合は小さくする。 */
export function pointRadius(frame: ChartFrame): number {
  return plotWidth(frame) / frame.xMax >= ROOMY_PLY_GAP ? 2.5 : 2;
}
