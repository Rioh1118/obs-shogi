import type { StudyPosition } from "@/entities/study-positions/model/types";

/** ラベル、メモ、タグのどれかが `q` を含むかどうかを返す。大文字と小文字は区別しない。 */
export function matchesQuery(p: StudyPosition, q: string): boolean {
  const lower = q.toLowerCase();
  return (
    p.label.toLowerCase().includes(lower) ||
    p.description.toLowerCase().includes(lower) ||
    p.tags.some((t) => t.toLowerCase().includes(lower))
  );
}
