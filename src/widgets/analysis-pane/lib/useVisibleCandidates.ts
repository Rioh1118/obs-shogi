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
import { useEngineStatus } from "./useEngineStatus";
import { visibleCandidatesOf } from "./visibleCandidates";

const NO_CANDIDATES: readonly AnalysisCandidate[] = [];

/** 詰み探索が表を持つ間の候補手。生の結果だけを出し、検討のキャッシュには入れない */
function mateCandidatesOf(state: MateSearchState): readonly AnalysisCandidate[] {
  return "candidates" in state ? state.candidates : NO_CANDIDATES;
}

type VisibleCandidates = {
  candidates: readonly AnalysisCandidate[];
  status: EngineStatus;
};

/**
 * いま出す候補手。表と読みの量が同じものを見るために、ここで1つに組む。
 *
 * **キャッシュの持ち主は `entities/analysis`。** ここは鍵の元を渡して読むだけで、書くのは `AnalysisPane`。
 *
 * 停止中に出すのはキャッシュ。**キャッシュを書くのはコミット後の effect なので、読むこのレンダは
 * 書かれる前のキャッシュを見る。** キャッシュの先は ref で、書いても再レンダは起きないので、
 * ある鍵に初めてキャッシュしたときはその鍵が空のまま描かれ、次に deps が動くまで直らない。
 * TODO(#569): 書いた直後の描画でもキャッシュが見えるようにする。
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
            lookupCached: () => lookupCachedCandidates(candidateCache, keyParts),
          }),
    [candidateCache, status, state, currentSfen, keyParts, mate.ownsTable, mate.state],
  );

  return { candidates, status };
}
