import { useMemo, useState } from "react";
import { stateFromSfen } from "@/entities/position/lib/positionDraft";
import { matchesQuery } from "@/entities/study-positions/lib/matchesQuery";
import type { StudyPosition, StudyPositionState } from "@/entities/study-positions/model/types";

/** 一覧の1行。`isBroken` は、SFEN を読み取れないので、盤に配置できないことを示す */
export type StudyChoice = { position: StudyPosition; isBroken: boolean };

/**
 * 課題局面の一覧の絞り込みと選択を返す。
 *
 * 選択していない場合と、選択した課題局面が絞り込みの結果にない場合は、先頭を選択する。
 */
export function useStudyPicker(positions: StudyPosition[]) {
  const [query, setQuery] = useState("");
  const [stateFilter, setStateFilter] = useState<StudyPositionState | "">("");
  const [selectedId, select] = useState<string | null>(null);

  const all = useMemo<StudyChoice[]>(
    () => positions.map((position) => ({ position, isBroken: !stateFromSfen(position.sfen) })),
    [positions],
  );
  const choices = useMemo(
    () =>
      all.filter(
        ({ position }) =>
          (stateFilter === "" || position.state === stateFilter) &&
          matchesQuery(position, query.trim()),
      ),
    [all, query, stateFilter],
  );

  const index = Math.max(
    0,
    choices.findIndex(({ position }) => position.id === selectedId),
  );

  return {
    query,
    setQuery,
    stateFilter,
    setStateFilter,
    choices,
    selected: choices.length > 0 ? choices[index] : null,
    select,
    /** 端では停止する */
    step: (delta: 1 | -1) => {
      const next = Math.max(0, Math.min(choices.length - 1, index + delta));
      select(choices[next]?.position.id ?? null);
    },
  };
}
