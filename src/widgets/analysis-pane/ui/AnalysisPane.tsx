import { evaluationToPercentage } from "@/widgets/analysis-pane/lib/evaluation";
import { useMemo, type ReactNode } from "react";
import CandidatesSection from "@/widgets/analysis-pane/ui/CandidatesSection";
import CandidateTable from "@/widgets/analysis-pane/ui/CandidateTable";
import EvaluationBar from "@/widgets/analysis-pane/ui/EvaluationBar";
import { convertCandidateToSenteView } from "@/widgets/analysis-pane/lib/senteView";
import { formatPv } from "@/widgets/analysis-pane/lib/formattedPv";
import {
  buildCandidateRows,
  MAX_VISIBLE_CANDIDATES,
  type CandidateRow,
} from "@/widgets/analysis-pane/lib/candidateRows";
import { candidatesAreStale } from "@/widgets/analysis-pane/lib/visibleCandidates";
import { useVisibleCandidates } from "@/widgets/analysis-pane/lib/useVisibleCandidates";
import "@/widgets/analysis-pane/ui/AnalysisPane.scss";
import { useAppConfig } from "@/entities/app-config";
import { useGamePosition } from "@/entities/game";
import { useMateSearch } from "@/entities/mate-search";
import { mateOutcomeText } from "@/widgets/analysis-pane/lib/mateOutcome";
import type { AnalysisCandidate, Evaluation } from "@/entities/engine";
import { resolveAnalysisDisplayMode, type AnalysisDisplayMode } from "@/entities/analysis";

const BODY: Record<AnalysisDisplayMode, (props: { rows: readonly CandidateRow[] }) => ReactNode> = {
  table: ({ rows }) => <CandidateTable rows={rows} />,
  rows: ({ rows }) => <CandidatesSection rows={rows} />,
};

function AnalysisPane() {
  const { config } = useAppConfig();
  const gameView = useGamePosition();
  const currentSfen = gameView.currentSfen;
  const mate = useMateSearch();
  const { candidates: visibleCandidates, status } = useVisibleCandidates();

  const currentTurn = gameView.currentTurn;

  const pvBaseSfen = currentSfen;

  const rows = useMemo(() => {
    const shown = visibleCandidates.slice(0, MAX_VISIBLE_CANDIDATES);
    const canConvert = !!pvBaseSfen && shown.length > 0;

    const senteCandidates: AnalysisCandidate[] = shown.map((c) =>
      convertCandidateToSenteView(c, currentTurn),
    );

    const senteMoves = canConvert
      ? senteCandidates.map((c) =>
          formatPv(pvBaseSfen, c.pv_line?.length ? c.pv_line : c.first_move ? [c.first_move] : []),
        )
      : shown.map(() => []);

    const senteEvaluations: (Evaluation | null)[] = senteCandidates.map(
      (c) => c.evaluation ?? null,
    );

    return buildCandidateRows(shown, senteMoves, senteEvaluations);
  }, [pvBaseSfen, currentTurn, visibleCandidates]);

  const mode = resolveAnalysisDisplayMode(config?.analysis_display_mode);

  const bestEvaluation = rows.find((r) => r.isBest)?.evaluation ?? null;

  const staleClass = !mate.ownsTable && candidatesAreStale(status) ? " analysis-pane--stale" : "";

  const mateOutcome =
    mate.ownsTable && mate.state.phase === "finished"
      ? mateOutcomeText(mate.state.outcome, mate.state.sfen)
      : null;

  return (
    <section className="analysis-pane">
      {config?.show_evaluation_bar === true && (
        <div className={`analysis-pane__gauge${staleClass}`}>
          <EvaluationBar percentage={evaluationToPercentage(bestEvaluation)} />
        </div>
      )}

      {mateOutcome !== null && (
        <p className="analysis-pane__outcome" role="status">
          {mateOutcome}
        </p>
      )}

      <main className={`analysis-pane__body${staleClass}`}>{BODY[mode]({ rows })}</main>
    </section>
  );
}

export default AnalysisPane;
