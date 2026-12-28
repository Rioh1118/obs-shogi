/** 保存した値が配列の場合は、文字列の要素だけを返す。配列ではない場合は `null` を返す */
export function stringItems(saved: unknown): string[] | null {
  if (!Array.isArray(saved)) return null;
  return saved.filter((item): item is string => typeof item === "string");
}
