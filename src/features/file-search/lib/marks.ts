/** `text.slice(start, end)` での、一致した文字の位置を返す。 */
export function sliceMarks(
  marks: ReadonlySet<number> | undefined,
  start: number,
  end: number,
): ReadonlySet<number> | undefined {
  if (!marks) return undefined;
  const out = new Set<number>();
  for (const m of marks) if (m >= start && m < end) out.add(m - start);
  return out;
}
