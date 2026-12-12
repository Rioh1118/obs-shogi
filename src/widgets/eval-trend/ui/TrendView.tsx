import { useCallback, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useGame, useLoadedKifuPath } from "@/entities/game";
import { useGameSession } from "@/entities/game-session";
import { readableCurrentMove } from "@/entities/kifu/lib/readableMove";
import { searchCommentValue, useGameRecord } from "@/features/game-record";
import { CHART_PADDING, chartXMax } from "../lib/chartGeometry";
import { evalSeriesFromJkf, plyLabel } from "../lib/evalSeries";
import TrendChart from "./TrendChart";
import "./TrendView.scss";

export const NO_VALUES_TEXT =
  "この棋譜の手には評価値がありません。エンジンとの対局の棋譜では、エンジンの手に評価値が入ります。";

/**
 * 盤に出ている棋譜が対局の記録先か。
 * `growing` は対局が続いていて手が増える間（押してから終局まで）、`settled` は終局した後。
 */
function useRecordKifuState(): "none" | "growing" | "settled" {
  const { record } = useGameRecord();
  const loadedAbsPath = useLoadedKifuPath();
  const { view: session } = useGameSession();

  const absPath = record?.absPath ?? null;
  if (absPath === null || absPath !== loadedAbsPath) return "none";
  if (record?.creating === true || session.kind === "starting" || session.kind === "live") {
    return "growing";
  }
  return session.kind === "over" ? "settled" : "none";
}

/** 置き場の大きさを測ってグラフを描く。測れるまでは描かない */
function MeasuredChart({
  xMax,
  ...chart
}: Omit<Parameters<typeof TrendChart>[0], "frame"> & { xMax: number }) {
  const boxRef = useRef<HTMLDivElement | null>(null);
  const [size, setSize] = useState<{ width: number; height: number } | null>(null);

  useLayoutEffect(() => {
    const box = boxRef.current;
    if (!box) return;
    const measure = () => setSize({ width: box.clientWidth, height: box.clientHeight });
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(box);
    return () => observer.disconnect();
  }, []);

  return (
    <div className="trend-view__chart" ref={boxRef}>
      {size !== null && size.width > 0 && size.height > 0 && (
        <TrendChart {...chart} frame={{ ...size, xMax }} />
      )}
    </div>
  );
}

/**
 * 推移のタブの本体。盤に出ている棋譜の本譜の評価値をグラフにし、その下に盤の手数の値を1行出す
 * （`docs/spec/features/eval-view.md` の「評価値のグラフ」）。
 *
 * 対局の記録先が盤に出ている間は、値が無くても軸だけのグラフを出す。それ以外で値が1つも無ければ、
 * グラフの代わりに文を出す。
 */
export default function TrendView() {
  const { state, view, applyCursor } = useGame();
  const record = useRecordKifuState();

  const series = useMemo(
    () => (view.player ? evalSeriesFromJkf(view.player.kifu) : null),
    [view.player],
  );

  const selectPly = useCallback(
    (ply: number) => applyCursor({ tesuu: ply, forkPointers: [] }),
    [applyCursor],
  );

  if (!series || !view.player) return null;

  if (series.points.length === 0 && record === "none") {
    return (
      <div className="trend-view trend-view--slate">
        <p className="trend-view__empty">{NO_VALUES_TEXT}</p>
      </div>
    );
  }

  const boardPly = state.cursor?.tesuu ?? 0;
  const value = searchCommentValue(view.currentComments);
  return (
    <div className="trend-view">
      <MeasuredChart
        series={series}
        xMax={chartXMax(Math.max(series.lastPly, boardPly), record === "growing")}
        boardPly={boardPly}
        onSelectPly={selectPly}
      />
      <p className="trend-view__value" style={{ paddingLeft: CHART_PADDING.left }}>
        {plyLabel(boardPly, readableCurrentMove(view.player), value)}
      </p>
    </div>
  );
}
