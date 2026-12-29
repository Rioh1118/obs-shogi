import { useMemo } from "react";
import {
  lookupCachedCandidates,
  useAnalysis,
  type CandidateCacheKeyParts,
  type EngineStatus,
} from "@/entities/analysis";
import { runtimeKeyOf, type AnalysisCandidate } from "@/entities/engine";
import { useEnginePresets } from "@/entities/engine-presets";
import { useGamePosition } from "@/entities/game";
import { useMateSearch, type MateSearchState } from "@/entities/mate-search";
import { useEngineStatus } from "@/widgets/analysis-pane/model/useEngineStatus";
import { visibleCandidatesOf } from "@/widgets/analysis-pane/lib/visibleCandidates";

const NO_CANDIDATES: readonly AnalysisCandidate[] = [];

function mateCandidatesOf(state: MateSearchState): readonly AnalysisCandidate[] {
  return "candidates" in state ? state.candidates : NO_CANDIDATES;
}

type VisibleCandidates = {
  candidates: readonly AnalysisCandidate[];
  status: EngineStatus;
};

/**
 * 検討のビューに表示する候補手と、エンジンの状態を返す。
 *
 * 詰み探索が候補手の表を使用している間は、詰み探索の候補手だけを返す。
 */
export function useVisibleCandidates(): VisibleCandidates {
  const { state, candidateCache } = useAnalysis();
  const gameView = useGamePosition();
  const currentSfen = gameView.currentSfen;
  const { runtimeConfig } = useEnginePresets();
  const status = useEngineStatus(currentSfen);
  const mate = useMateSearch();

  const engineKey = runtimeConfig ? runtimeKeyOf(runtimeConfig) : null;
  const keyParts: CandidateCacheKeyParts = useMemo(
    () => ({ engineKey, sfen: currentSfen }),
    [engineKey, currentSfen],
  );

  const candidates = useMemo(
    () =>
      mate.ownsTable
        ? mateCandidatesOf(mate.state)
        : visibleCandidatesOf({
            status,
            analysis: state,
            currentSfen,
            lookupCached: () => lookupCachedCandidates(candidateCache, keyParts, state),
          }),
    [candidateCache, status, state, currentSfen, keyParts, mate.ownsTable, mate.state],
  );

  return { candidates, status };
}
