import type { StudyPosition, StudyPositionState } from "@/entities/study-positions/model/types";

export type SortKey = "updatedAt_desc" | "updatedAt_asc" | "createdAt_desc" | "label_asc";

export const SORT_OPTIONS: { value: SortKey; label: string }[] = [
  { value: "updatedAt_desc", label: "新しい順" },
  { value: "updatedAt_asc", label: "古い順" },
  { value: "createdAt_desc", label: "作成日の新しい順" },
  { value: "label_asc", label: "タイトル順" },
];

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

export type TagCount = { tag: string; count: number };

/** 全部のタグを、件数が多い順に返す。件数が同じ場合は、`positions` に現れる順序である。 */
export function countTags(positions: readonly StudyPosition[]): TagCount[] {
  const counts = new Map<string, number>();
  for (const { tags } of positions) {
    for (const tag of tags) counts.set(tag, (counts.get(tag) ?? 0) + 1);
  }
  return [...counts].map(([tag, count]) => ({ tag, count })).sort((a, b) => b.count - a.count);
}
