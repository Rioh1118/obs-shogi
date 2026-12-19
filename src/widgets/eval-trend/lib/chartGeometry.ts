import { EVAL_CLAMP } from "@/widgets/eval-trend/lib/evalSeries";

/**
 * グラフの線と点を描く範囲の外の余白（px）。左は縦軸の文字（`+2000`）、下は横軸の文字が入る幅。
 * 値は見本（`design-system/explorations/2026-12-12-eval-graph/`）のまま
 */
export const CHART_PADDING = { left: 48, right: 14, top: 8, bottom: 16 } as const;

/** 横軸の目盛りの文字どうしの最小の間（px）。DS の `eval-chart.md` の「組み立て」 */
const MIN_TICK_GAP = 44;
const TICK_STEPS = [5, 10, 20, 50, 100, 200, 500] as const;

/** 隣の手との間がこれ以上なら、点を大きい方で描く（DS の `eval-chart.md`） */
const ROOMY_PLY_GAP = 4;

/** グラフの大きさと横軸の右端の手数（`xMax`） */
export type ChartFrame = { width: number; height: number; xMax: number };

/**
 * 横軸の右端の手数。`lastPly` は本譜の最後の手数か、盤がそれより先の分岐にいればその手数。
 * 対局が続いている記録先なら、次の手が入る余白として 10 を足す。
 * 10 より小さくしない（手が0の棋譜でも 0〜10）
 */
export function chartXMax(lastPly: number, growing: boolean): number {
  return Math.max(10, lastPly + (growing ? 10 : 0));
}

function plotWidth(frame: ChartFrame): number {
  return Math.max(0, frame.width - CHART_PADDING.left - CHART_PADDING.right);
}

export function plyToX(frame: ChartFrame, ply: number): number {
  return CHART_PADDING.left + (plotWidth(frame) * ply) / frame.xMax;
}

/** 先手から見た値を縦の位置へ。上が先手有利。範囲の外は呼び出し側が丸めて渡す */
export function valueToY(frame: ChartFrame, value: number): number {
  const plotHeight = Math.max(0, frame.height - CHART_PADDING.top - CHART_PADDING.bottom);
  return CHART_PADDING.top + (plotHeight * (EVAL_CLAMP - value)) / (2 * EVAL_CLAMP);
}

/**
 * 横の位置から、いちばん近い手数。0 から `lastPly` に収める。
 * 対局中の右の余白（`lastPly` より右）を押しても、まだ無い手には移らない
 */
export function nearestPly(frame: ChartFrame, x: number, lastPly: number): number {
  const width = plotWidth(frame);
  if (width === 0) return 0;
  const ply = Math.round(((x - CHART_PADDING.left) / width) * frame.xMax);
  return Math.max(0, Math.min(lastPly, ply));
}

/** 横軸の目盛りの刻み。文字どうしの間が {@link MIN_TICK_GAP} 以上になる最小の刻み */
export function tickStep(frame: ChartFrame): number {
  const pxPerPly = plotWidth(frame) / frame.xMax;
  return (
    TICK_STEPS.find((step) => step * pxPerPly >= MIN_TICK_GAP) ?? TICK_STEPS[TICK_STEPS.length - 1]
  );
}

/** 点の半径。手と手の間が詰まったら小さくする */
export function pointRadius(frame: ChartFrame): number {
  return plotWidth(frame) / frame.xMax >= ROOMY_PLY_GAP ? 2.5 : 2;
}
