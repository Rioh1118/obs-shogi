import { useCallback, useMemo, useRef, type ComponentProps } from "react";
import { useGame } from "@/entities/game";
import { searchCommentValue } from "@/features/game-record";
import { CHART_PADDING, chartXMax } from "@/widgets/eval-trend/lib/chartGeometry";
import { evalSeriesFromMainLine, plyLabel } from "@/widgets/eval-trend/lib/evalSeries";
import { useElementSize } from "@/widgets/eval-trend/model/useElementSize";
import { useRecordKifuState } from "@/widgets/eval-trend/model/useRecordKifuState";
import TrendChart from "@/widgets/eval-trend/ui/TrendChart";
import "@/widgets/eval-trend/ui/TrendView.scss";

export const NO_VALUES_TEXT =
  "この棋譜の手には評価値がありません。エンジンとの対局の棋譜では、エンジンの手に評価値が入ります。";

type MeasuredChartProps = Omit<ComponentProps<typeof TrendChart>, "frame"> & { xMax: number };

function MeasuredChart({ xMax, ...chart }: MeasuredChartProps) {
  const boxRef = useRef<HTMLDivElement>(null);
  const size = useElementSize(boxRef);

  return (
    <div className="trend-view__chart" ref={boxRef}>
      {size !== null && size.width > 0 && size.height > 0 && (
        <TrendChart {...chart} frame={{ ...size, xMax }} />
      )}
    </div>
  );
}

export default function TrendView() {
  const { view, applyCursor } = useGame();
  const { kifu, currentTesuu: boardPly } = view;
  const record = useRecordKifuState();

  const series = useMemo(() => (kifu ? evalSeriesFromMainLine(kifu.mainLine()) : null), [kifu]);
  const selectPly = useCallback(
    (ply: number) => applyCursor({ tesuu: ply, forkPointers: [] }),
    [applyCursor],
  );

  if (!series) return null;

  if (series.points.length === 0 && record === "none") {
    return (
      <div className="trend-view trend-view--slate">
        <p className="trend-view__empty">{NO_VALUES_TEXT}</p>
      </div>
    );
  }

  return (
    <div className="trend-view">
      <MeasuredChart
        series={series}
        xMax={chartXMax(Math.max(series.lastPly, boardPly), record === "growing")}
        boardPly={boardPly}
        onSelectPly={selectPly}
      />
      <p className="trend-view__value" style={{ paddingLeft: CHART_PADDING.left }}>
        {plyLabel(boardPly, view.currentMoveText, searchCommentValue(view.currentComments))}
      </p>
    </div>
  );
}
