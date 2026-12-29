import type { MateSearchState } from "@/entities/mate-search";
import { formatElapsed } from "@/widgets/analysis-pane/lib/elapsed";
import { useElapsedSeconds } from "@/widgets/analysis-pane/model/useElapsedSeconds";

const WORD = {
  starting: "詰み探索を起動中…",
  searching: "詰み探索中",
  finished: "詰み探索完了",
} as const;

function SearchingTimer({ startedAt }: { startedAt: number }) {
  return <TimerText seconds={useElapsedSeconds(true, startedAt)} />;
}

function TimerText({ seconds }: { seconds: number }) {
  return <span className="analysis-controls__timer">{formatElapsed(seconds)}</span>;
}

export function MateStatusLabel({ state }: { state: MateSearchState }) {
  if (state.phase === "closed" || state.phase === "preparing") return null;

  const mark = state.phase === "searching" ? "analyzing" : "idle";
  return (
    <div className="analysis-controls__status">
      <span className={`analysis-controls__dot analysis-controls__dot--${mark}`}></span>
      <span className="analysis-controls__status-text">{WORD[state.phase]}</span>
      {state.phase === "searching" && (
        <SearchingTimer key={state.startedAt} startedAt={state.startedAt} />
      )}
      {state.phase === "finished" && state.elapsedMs !== null && (
        <TimerText seconds={Math.floor(state.elapsedMs / 1000)} />
      )}
    </div>
  );
}
