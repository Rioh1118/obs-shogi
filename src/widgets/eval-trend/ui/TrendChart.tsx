import { useState, type MouseEvent } from "react";
import {
  CHART_PADDING,
  nearestPly,
  plyToX,
  pointRadius,
  tickStep,
  valueToY,
  type ChartFrame,
} from "@/widgets/eval-trend/lib/chartGeometry";
import {
  EVAL_CLAMP,
  plotValue,
  plyLabel,
  type EvalPoint,
  type EvalSeries,
} from "@/widgets/eval-trend/lib/evalSeries";
import "@/widgets/eval-trend/ui/TrendChart.scss";

type Props = {
  series: EvalSeries;
  frame: ChartFrame;
  boardPly: number;
  onSelectPly: (ply: number) => void;
};

const GRID_VALUES = [EVAL_CLAMP, EVAL_CLAMP / 2, 0, -EVAL_CLAMP / 2, -EVAL_CLAMP] as const;
const LABELED_VALUES: ReadonlySet<number> = new Set([EVAL_CLAMP, 0, -EVAL_CLAMP]);

const EMPHASIZED_RADIUS = 4;
const SQUARE_SIDE_PER_RADIUS = Math.sqrt(Math.PI);

const TIP_GAP = 10;

function tipPlacement(x: number, width: number): { left: number } | { right: number } {
  return x <= width / 2 ? { left: x + TIP_GAP } : { right: width - x + TIP_GAP };
}

function SideSeries({
  side,
  points,
  frame,
  radius,
  isBoardPly,
  isEmphasized,
}: {
  side: "sente" | "gote";
  points: readonly EvalPoint[];
  frame: ChartFrame;
  radius: number;
  isBoardPly: (ply: number) => boolean;
  isEmphasized: (ply: number) => boolean;
}) {
  if (points.length === 0) return null;
  const at = (p: EvalPoint) => ({
    x: plyToX(frame, p.ply),
    y: valueToY(frame, plotValue(p.value)),
  });
  return (
    <g className={`trend-chart__series trend-chart__series--${side}`} data-side={side}>
      <polyline
        className="trend-chart__line"
        points={points
          .map(at)
          .map(({ x, y }) => `${x.toFixed(1)},${y.toFixed(1)}`)
          .join(" ")}
      />
      {points.map((p) => {
        const { x, y } = at(p);
        const r = isEmphasized(p.ply) ? EMPHASIZED_RADIUS : radius;
        const className = `trend-chart__point${isBoardPly(p.ply) ? " trend-chart__point--on" : ""}`;
        if (side === "sente") {
          return <circle key={p.ply} className={className} data-ply={p.ply} cx={x} cy={y} r={r} />;
        }
        const s = r * SQUARE_SIDE_PER_RADIUS;
        return (
          <rect
            key={p.ply}
            className={className}
            data-ply={p.ply}
            x={x - s / 2}
            y={y - s / 2}
            width={s}
            height={s}
          />
        );
      })}
    </g>
  );
}

export default function TrendChart({ series, frame, boardPly, onSelectPly }: Props) {
  const [hoverPly, setHoverPly] = useState<number | null>(null);
  const { width, height } = frame;
  const bottom = height - CHART_PADDING.bottom;
  const right = width - CHART_PADDING.right;
  const radius = pointRadius(frame);
  const step = tickStep(frame);

  const plyAt = (event: MouseEvent<SVGSVGElement>) =>
    nearestPly(
      frame,
      event.clientX - event.currentTarget.getBoundingClientRect().left,
      series.lastPly,
    );

  const pointAt = (ply: number) => series.points.find((p) => p.ply === ply) ?? null;
  const hoverPoint = hoverPly === null ? null : pointAt(hoverPly);

  const ticks: number[] = [];
  for (let ply = 0; ply <= frame.xMax; ply += step) ticks.push(ply);

  return (
    <div className="trend-chart">
      <svg
        className="trend-chart__plot"
        width={width}
        height={height}
        role="img"
        aria-label="評価値の推移"
        onPointerMove={(event) => setHoverPly(plyAt(event))}
        onPointerLeave={() => setHoverPly(null)}
        onClick={(event) => onSelectPly(plyAt(event))}
      >
        {GRID_VALUES.map((value) => (
          <line
            key={value}
            className={value === 0 ? "trend-chart__zero" : "trend-chart__grid"}
            x1={CHART_PADDING.left}
            x2={right}
            y1={valueToY(frame, value)}
            y2={valueToY(frame, value)}
          />
        ))}
        {GRID_VALUES.filter((value) => LABELED_VALUES.has(value)).map((value) => (
          <text
            key={value}
            className="trend-chart__axis"
            x={CHART_PADDING.left - 6}
            y={valueToY(frame, value) + 4}
            textAnchor="end"
          >
            {value > 0 ? `+${value}` : value}
          </text>
        ))}
        {ticks.map((ply) => (
          <text
            key={ply}
            className="trend-chart__axis"
            x={plyToX(frame, ply)}
            y={height - 3}
            textAnchor="middle"
          >
            {ply}
          </text>
        ))}

        {hoverPly !== null && (
          <line
            className="trend-chart__hover"
            data-testid="trend-chart-hover"
            x1={plyToX(frame, hoverPly)}
            x2={plyToX(frame, hoverPly)}
            y1={CHART_PADDING.top}
            y2={bottom}
          />
        )}
        <line
          className="trend-chart__now"
          data-testid="trend-chart-now"
          x1={plyToX(frame, boardPly)}
          x2={plyToX(frame, boardPly)}
          y1={CHART_PADDING.top}
          y2={bottom}
        />

        {(["gote", "sente"] as const).map((side) => (
          <SideSeries
            key={side}
            side={side}
            points={series.points.filter((p) => p.side === side)}
            frame={frame}
            radius={radius}
            isBoardPly={(ply) => ply === boardPly}
            isEmphasized={(ply) => ply === boardPly || ply === hoverPly}
          />
        ))}
      </svg>

      {hoverPly !== null && (
        <div className="trend-chart__tip" style={tipPlacement(plyToX(frame, hoverPly), width)}>
          {plyLabel(hoverPly, series.moveTexts[hoverPly] ?? "", hoverPoint?.value ?? null)}
        </div>
      )}
    </div>
  );
}
