import { useState, type MouseEvent } from "react";
import {
  CHART_PADDING,
  nearestPly,
  plyToX,
  type ChartFrame,
} from "@/widgets/eval-trend/lib/chartGeometry";
import { plyLabel, type EvalSeries } from "@/widgets/eval-trend/lib/evalSeries";
import { ChartAxes } from "@/widgets/eval-trend/ui/ChartAxes";
import { SideSeries } from "@/widgets/eval-trend/ui/SideSeries";
import "@/widgets/eval-trend/ui/TrendChart.scss";

const TIP_GAP = 10;

type PlyLineProps = { className: string; testId: string; frame: ChartFrame; ply: number };

function PlyLine({ className, testId, frame, ply }: PlyLineProps) {
  const x = plyToX(frame, ply);
  return (
    <line
      className={className}
      data-testid={testId}
      x1={x}
      x2={x}
      y1={CHART_PADDING.top}
      y2={frame.height - CHART_PADDING.bottom}
    />
  );
}

function PlyTip({ series, frame, ply }: { series: EvalSeries; frame: ChartFrame; ply: number }) {
  const x = plyToX(frame, ply);
  const isLeftHalf = x <= frame.width / 2;
  const value = series.points.find((p) => p.ply === ply)?.value ?? null;
  return (
    <div
      className="trend-chart__tip"
      style={isLeftHalf ? { left: x + TIP_GAP } : { right: frame.width - x + TIP_GAP }}
    >
      {plyLabel(ply, series.moveTexts[ply] ?? "", value)}
    </div>
  );
}

type Props = {
  series: EvalSeries;
  frame: ChartFrame;
  boardPly: number;
  onSelectPly: (ply: number) => void;
};

/** 評価値の推移のグラフ。押した位置に最も近い手数を `onSelectPly` に渡す。 */
export default function TrendChart({ series, frame, boardPly, onSelectPly }: Props) {
  const [hoverPly, setHoverPly] = useState<number | null>(null);

  const plyAt = ({ clientX, currentTarget }: MouseEvent<SVGSVGElement>) =>
    nearestPly(frame, clientX - currentTarget.getBoundingClientRect().left, series.lastPly);

  const seriesProps = { points: series.points, frame, boardPly, hoverPly };

  return (
    <div className="trend-chart">
      <svg
        className="trend-chart__plot"
        width={frame.width}
        height={frame.height}
        role="img"
        aria-label="評価値の推移"
        onPointerMove={(event) => setHoverPly(plyAt(event))}
        onPointerLeave={() => setHoverPly(null)}
        onClick={(event) => onSelectPly(plyAt(event))}
      >
        <ChartAxes frame={frame} />
        {hoverPly !== null && (
          <PlyLine
            className="trend-chart__hover"
            testId="trend-chart-hover"
            frame={frame}
            ply={hoverPly}
          />
        )}
        <PlyLine
          className="trend-chart__now"
          testId="trend-chart-now"
          frame={frame}
          ply={boardPly}
        />
        <SideSeries side="gote" {...seriesProps} />
        <SideSeries side="sente" {...seriesProps} />
      </svg>

      {hoverPly !== null && <PlyTip series={series} frame={frame} ply={hoverPly} />}
    </div>
  );
}
