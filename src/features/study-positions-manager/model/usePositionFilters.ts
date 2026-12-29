import { useCallback, useMemo, useState } from "react";
import { matchesQuery } from "@/entities/study-positions/lib/matchesQuery";
import type { StudyPosition, StudyPositionState } from "@/entities/study-positions/model/types";
import {
  computeTagCounts,
  countByState,
  hasEveryTag,
  sortPositions,
  topTags,
  type SortKey,
} from "@/features/study-positions-manager/lib/positionFilters";

const SUGGESTED_TAGS = 8;

/** 課題局面の一覧の、絞り込みと並べ替えの条件と、適用した結果を返す。 */
export function usePositionFilters(positions: StudyPosition[]) {
  const [state, setState] = useState<StudyPositionState | null>(null);
  const [query, setQuery] = useState("");
  const [tags, setTags] = useState<string[]>([]);
  const [sort, setSort] = useState<SortKey>("updatedAt_desc");

  const inState = useMemo(
    () => (state === null ? positions : positions.filter((p) => p.state === state)),
    [positions, state],
  );
  const matched = useMemo(
    () => (query === "" ? inState : inState.filter((p) => matchesQuery(p, query))),
    [inState, query],
  );
  const visible = useMemo(
    () =>
      sortPositions(
        matched.filter((p) => hasEveryTag(p, tags)),
        sort,
      ),
    [matched, tags, sort],
  );

  const stateCounts = useMemo(() => countByState(positions), [positions]);
  const contextualTags = useMemo(
    () => topTags(computeTagCounts(matched), SUGGESTED_TAGS),
    [matched],
  );
  const frequentTags = useMemo(
    () => topTags(computeTagCounts(positions), SUGGESTED_TAGS),
    [positions],
  );

  const toggleTag = useCallback((tag: string) => {
    setTags((prev) => (prev.includes(tag) ? prev.filter((t) => t !== tag) : [...prev, tag]));
  }, []);
  const clearTags = useCallback(() => setTags([]), []);
  const clearAll = useCallback(() => {
    setQuery("");
    setTags([]);
    setState(null);
  }, []);

  return {
    state,
    setState,
    query,
    setQuery,
    tags,
    toggleTag,
    clearTags,
    sort,
    setSort,
    clearAll,
    /** 絞り込みと並べ替えを適用した課題局面 */
    visible,
    /** 状態のタブだけを適用した件数 */
    inStateCount: inState.length,
    stateCounts,
    /** タグを適用する前の結果に多いタグ */
    contextualTags,
    /** 全部の課題局面に多いタグ */
    frequentTags,
  };
}

export type PositionFilters = ReturnType<typeof usePositionFilters>;
