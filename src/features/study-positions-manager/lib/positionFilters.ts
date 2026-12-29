import type { StudyPosition, StudyPositionState } from "@/entities/study-positions/model/types";

export type SortKey = "updatedAt_desc" | "updatedAt_asc" | "createdAt_desc" | "label_asc";

export const SORT_OPTIONS: { value: SortKey; label: string }[] = [
  { value: "updatedAt_desc", label: "更新日↓" },
  { value: "updatedAt_asc", label: "更新日↑" },
  { value: "createdAt_desc", label: "作成日↓" },
  { value: "label_asc", label: "ラベル順" },
];

/** ラベル、メモ、タグのどれかが `q` を含むかどうかを返す。大文字と小文字は区別しない。 */
export function matchesQuery(p: StudyPosition, q: string): boolean {
  const lower = q.toLowerCase();
  return (
    p.label.toLowerCase().includes(lower) ||
    p.description.toLowerCase().includes(lower) ||
    p.tags.some((t) => t.toLowerCase().includes(lower))
  );
}

export function hasEveryTag(p: StudyPosition, tags: readonly string[]): boolean {
  return tags.every((t) => p.tags.includes(t));
}

/** 並べ替えた新しい配列を返す。 */
export function sortPositions(list: StudyPosition[], key: SortKey): StudyPosition[] {
  const sorted = [...list];
  switch (key) {
    case "updatedAt_desc":
      return sorted.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    case "updatedAt_asc":
      return sorted.sort((a, b) => a.updatedAt.localeCompare(b.updatedAt));
    case "createdAt_desc":
      return sorted.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    case "label_asc":
      return sorted.sort((a, b) => a.label.localeCompare(b.label, "ja"));
  }
}

export function countByState(
  positions: StudyPosition[],
): Partial<Record<StudyPositionState, number>> {
  const counts: Partial<Record<StudyPositionState, number>> = {};
  for (const p of positions) counts[p.state] = (counts[p.state] ?? 0) + 1;
  return counts;
}

export function computeTagCounts(positions: StudyPosition[]): Map<string, number> {
  const map = new Map<string, number>();
  for (const p of positions) {
    for (const t of p.tags) {
      map.set(t, (map.get(t) ?? 0) + 1);
    }
  }
  return map;
}

/** 件数が多い順に、最大 `limit` 件のタグを返す。件数が同じ場合は、`tagCounts` の順序である。 */
export function topTags(tagCounts: Map<string, number>, limit: number): string[] {
  return [...tagCounts.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, limit)
    .map(([tag]) => tag);
}
