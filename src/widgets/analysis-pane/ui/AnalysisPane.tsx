import { useMemo, useRef, type ComponentType, type CSSProperties, type ReactNode } from "react";
import { resolveAnalysisDisplayMode, type AnalysisDisplayMode } from "@/entities/analysis";
import { useAppConfig, useWorkspaceLayout } from "@/entities/app-config";
import { useEnginePresets } from "@/entities/engine-presets";
import { useGamePosition } from "@/entities/game";
import { useMateSearch } from "@/entities/mate-search";
import { candidateCountOf } from "@/features/settings/lib/presetOptionValues";
import { useEngineSfen } from "@/features/trial-board";
import { Color } from "@/shared/lib/shogi/values";
import { candidateRowsOf, type CandidateRow } from "@/widgets/analysis-pane/lib/candidateRows";
import { evaluationToPercentage } from "@/widgets/analysis-pane/lib/evaluation";
import { mateOutcomeText } from "@/widgets/analysis-pane/lib/mateOutcome";
import { candidatesAreStale } from "@/widgets/analysis-pane/lib/visibleCandidates";
import { bestPvLinesFor } from "@/widgets/analysis-pane/lib/pvLines";
import { usePvLines } from "@/widgets/analysis-pane/model/usePvLines";
import { useVisibleCandidates } from "@/widgets/analysis-pane/model/useVisibleCandidates";
import { AnalysisMeta } from "@/widgets/analysis-pane/ui/AnalysisMeta";
import CandidatesSection from "@/widgets/analysis-pane/ui/CandidatesSection";
import CandidateTable from "@/widgets/analysis-pane/ui/CandidateTable";
import EvaluationBar from "@/widgets/analysis-pane/ui/EvaluationBar";
import { MateSearchButton } from "@/widgets/analysis-pane/ui/MateSearchButton";
import "@/widgets/analysis-pane/ui/AnalysisPane.scss";

const CANDIDATES_VIEW: Record<
  AnalysisDisplayMode,
  ComponentType<{ rows: readonly CandidateRow[]; meta?: ReactNode }>
> = { table: CandidateTable, rows: CandidatesSection };

const CANDIDATE_COUNT_IF_UNKNOWN = 5;

function AnalysisPane() {
  const { config } = useAppConfig();
  const { currentSfen, currentTurn } = useGamePosition();
  const { sfen: engineSfen } = useEngineSfen();
  const isWideBoard = useWorkspaceLayout() === "wide-board";
  const mate = useMateSearch();
  const { candidates, status } = useVisibleCandidates();
  const { selectedPreset } = useEnginePresets();

  const rows = useMemo(
    () =>
      candidateRowsOf(candidates, { sfen: currentSfen, isBlackTurn: currentTurn === Color.Black }),
    [candidates, currentSfen, currentTurn],
  );

  const bodyRef = useRef<HTMLElement>(null);
  const expectedCount = mate.ownsTable
    ? 0
    : ((selectedPreset && candidateCountOf(selectedPreset)) ?? CANDIDATE_COUNT_IF_UNKNOWN);
  const pvLines = usePvLines(bodyRef, Math.max(rows.length, expectedCount));
  const wrapsPv = isWideBoard && rows.length > 0 && pvLines > 1;

  const Candidates = CANDIDATES_VIEW[resolveAnalysisDisplayMode(config?.analysis_display_mode)];
  const meta = <AnalysisMeta candidates={candidates} />;
  const staleClass = !mate.ownsTable && candidatesAreStale(status) ? " analysis-pane--stale" : "";

  return (
    <section className={`analysis-pane${isWideBoard ? " analysis-pane--wide-board" : ""}`}>
      {config?.show_evaluation_bar === true && (
        <div className={`analysis-pane__gauge${staleClass}`}>
          <EvaluationBar
            percentage={evaluationToPercentage(rows.find((r) => r.isBest)?.evaluation ?? null)}
          />
        </div>
      )}

      {mate.ownsTable && mate.state.phase === "finished" && (
        <p className="analysis-pane__outcome" role="status">
          {mateOutcomeText(mate.state.outcome, mate.state.sfen)}
        </p>
      )}

      <main
        className={`analysis-pane__body${wrapsPv ? " analysis-pane__body--pv-wrapped" : ""}${staleClass}`}
        style={
          { "--pv-lines": pvLines, "--best-pv-lines": bestPvLinesFor(pvLines) } as CSSProperties
        }
        ref={bodyRef}
      >
        <Candidates rows={rows} meta={isWideBoard ? undefined : meta} />
      </main>

      {isWideBoard && (
        <div className="analysis-pane__foot">
          {meta}
          <MateSearchButton currentSfen={engineSfen} />
        </div>
      )}
    </section>
  );
}

export default AnalysisPane;
