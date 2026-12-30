import { useCallback, useMemo, useState } from "react";
import { matchesQuery } from "@/entities/study-positions/lib/matchesQuery";
import type { StudyPosition, StudyPositionState } from "@/entities/study-positions/model/types";
import {
  countByState,
  countTags,
  hasEveryTag,
  sortPositions,
  type SortKey,
} from "@/features/study-positions-manager/lib/positionFilters";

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
  const tagCounts = useMemo(() => countTags(positions), [positions]);

  const toggleTag = useCallback((tag: string) => {
    setTags((prev) => (prev.includes(tag) ? prev.filter((t) => t !== tag) : [...prev, tag]));
  }, []);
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
    sort,
    setSort,
    clearAll,
    /** 絞り込みと並べ替えを適用した課題局面 */
    visible,
    /** 絞り込む前の件数 */
    totalCount: positions.length,
    isNarrowed: state !== null || query !== "" || tags.length > 0,
    stateCounts,
    /** 件数が多い順の、全部のタグ。絞り込む前の課題局面から数える */
    tagCounts,
  };
}

export type PositionFilters = ReturnType<typeof usePositionFilters>;
