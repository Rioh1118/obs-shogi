import { useMemo } from "react";
import { pickTopCandidate } from "@/entities/analysis";
import { useVisibleCandidates } from "@/widgets/analysis-pane/model/useVisibleCandidates";
import StatsSection from "@/widgets/analysis-pane/ui/StatsSection";

function AnalysisStats() {
  const { candidates } = useVisibleCandidates();

  const searchStats = useMemo(() => {
    const top = pickTopCandidate([...candidates]);
    if (!top || top.from_book) return null;
    return { depth: top.depth ?? null, nodes: top.nodes ?? null, time_ms: top.time_ms ?? null };
  }, [candidates]);

  return <StatsSection searchStats={searchStats} />;
}

export default AnalysisStats;
