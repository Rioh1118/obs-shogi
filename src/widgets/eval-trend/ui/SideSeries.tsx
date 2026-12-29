import {
  plyToX,
  pointRadius,
  valueToY,
  type ChartFrame,
} from "@/widgets/eval-trend/lib/chartGeometry";
import { plotValue, type EvalPoint } from "@/widgets/eval-trend/lib/evalSeries";

const EMPHASIZED_RADIUS = 4;
/** 円と同じ面積の正方形の、辺の長さと半径の比。 */
const SQUARE_SIDE_PER_RADIUS = Math.sqrt(Math.PI);

type Side = EvalPoint["side"];

type Props = {
  side: Side;
  points: readonly EvalPoint[];
  frame: ChartFrame;
  boardPly: number;
  hoverPly: number | null;
};

type MarkProps = { side: Side; ply: number; x: number; y: number; r: number; isOnBoard: boolean };

function PointMark({ side, ply, x, y, r, isOnBoard }: MarkProps) {
  const className = `trend-chart__point${isOnBoard ? " trend-chart__point--on" : ""}`;
  if (side === "sente") {
    return <circle className={className} data-ply={ply} cx={x} cy={y} r={r} />;
  }
  const s = r * SQUARE_SIDE_PER_RADIUS;
  return (
    <rect className={className} data-ply={ply} x={x - s / 2} y={y - s / 2} width={s} height={s} />
  );
}

/** 1つの側の評価値の線と点。先手は円、後手は正方形で表示する。 */
export function SideSeries({ side, points, frame, boardPly, hoverPly }: Props) {
  const own = points
    .filter((p) => p.side === side)
    .map((p) => ({
      ply: p.ply,
      x: plyToX(frame, p.ply),
      y: valueToY(frame, plotValue(p.value)),
    }));
  if (own.length === 0) return null;

  const radius = pointRadius(frame);
  return (
    <g className={`trend-chart__series trend-chart__series--${side}`} data-side={side}>
      <polyline
        className="trend-chart__line"
        points={own.map(({ x, y }) => `${x.toFixed(1)},${y.toFixed(1)}`).join(" ")}
      />
      {own.map(({ ply, x, y }) => (
        <PointMark
          key={ply}
          side={side}
          ply={ply}
          x={x}
          y={y}
          r={ply === boardPly || ply === hoverPly ? EMPHASIZED_RADIUS : radius}
          isOnBoard={ply === boardPly}
        />
      ))}
    </g>
  );
}
