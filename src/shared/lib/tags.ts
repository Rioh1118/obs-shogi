export const MAX_TAGS = 10;

const TYPED_TAG_SEPARATOR = /[,、]/;

export function hasTagSeparator(text: string): boolean {
  return TYPED_TAG_SEPARATOR.test(text);
}

export function splitTypedTags(text: string): string[] {
  return text.split(TYPED_TAG_SEPARATOR);
}

/** `tags` の末尾に候補を追加した配列を返す。空の候補、重複する候補、`max` 件を超える候補は追加しない。 */
export function appendTags(
  tags: readonly string[],
  candidates: readonly string[],
  max: number,
): string[] {
  const next = [...tags];
  for (const candidate of candidates) {
    if (next.length >= max) break;
    const tag = candidate.trim();
    if (tag !== "" && !next.includes(tag)) next.push(tag);
  }
  return next;
}

/** 確定していない入力の文字列を、区切りの記号（`,` と `、`）で分割して、`appendTags` で追加する。 */
export function tagsWithDraft(tags: readonly string[], draft: string, max: number): string[] {
  return appendTags(tags, splitTypedTags(draft), max);
}

export function parseCommaSeparatedTags(value: string): string[] {
  return appendTags([], value.split(","), Infinity);
}

/** 順序も含めて一致するかどうかを返す。 */
export function sameTags(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((tag, i) => tag === b[i]);
}
