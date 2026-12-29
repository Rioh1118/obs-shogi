import {
  CHART_PADDING,
  plyToX,
  tickStep,
  valueToY,
  type ChartFrame,
} from "@/widgets/eval-trend/lib/chartGeometry";
import { EVAL_CLAMP } from "@/widgets/eval-trend/lib/evalSeries";

const GRID_LINES = [
  { value: EVAL_CLAMP, label: `+${EVAL_CLAMP}` },
  { value: EVAL_CLAMP / 2, label: null },
  { value: 0, label: "0" },
  { value: -EVAL_CLAMP / 2, label: null },
  { value: -EVAL_CLAMP, label: `${-EVAL_CLAMP}` },
];

function pliesOfTicks(frame: ChartFrame): number[] {
  const step = tickStep(frame);
  return Array.from({ length: Math.floor(frame.xMax / step) + 1 }, (_, i) => i * step);
}

/** グラフの目盛りの線と、縦軸と横軸の文字。 */
export function ChartAxes({ frame }: { frame: ChartFrame }) {
  return (
    <>
      {GRID_LINES.map(({ value }) => (
        <line
          key={value}
          className={value === 0 ? "trend-chart__zero" : "trend-chart__grid"}
          x1={CHART_PADDING.left}
          x2={frame.width - CHART_PADDING.right}
          y1={valueToY(frame, value)}
          y2={valueToY(frame, value)}
        />
      ))}
      {GRID_LINES.map(
        ({ value, label }) =>
          label !== null && (
            <text
              key={value}
              className="trend-chart__axis"
              x={CHART_PADDING.left - 6}
              y={valueToY(frame, value) + 4}
              textAnchor="end"
            >
              {label}
            </text>
          ),
      )}
      {pliesOfTicks(frame).map((ply) => (
        <text
          key={ply}
          className="trend-chart__axis"
          x={plyToX(frame, ply)}
          y={frame.height - 3}
          textAnchor="middle"
        >
          {ply}
        </text>
      ))}
    </>
  );
}
