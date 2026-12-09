/** タグの欄に付けられるタグの数の既定 */
export const MAX_TAGS = 10;

/** タグの欄で、打った文字をタグに割る記号。カンマ（`,`）と読点（`、`） */
const TYPED_TAG_SEPARATOR = /[,、]/;

/** 打った文字にタグの区切り（`,` か `、`）があるか */
export function hasTagSeparator(text: string): boolean {
  return TYPED_TAG_SEPARATOR.test(text);
}

/** 打った文字を、タグの区切り（`,` と `、`）で割る。前後の空白と空のものは `appendTags` が捨てる */
export function splitTypedTags(text: string): string[] {
  return text.split(TYPED_TAG_SEPARATOR);
}

/**
 * タグの並びの後ろに、候補を順に足した並びを返す。渡した並びは変えない。
 *
 * 候補は前後の空白を除く。空のもの、もうあるもの、`max` 個に達した後のものは捨てる。
 */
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

/**
 * 打ちかけの文字（Enter を押していない）をタグとして足した並び。保存のときに使う。
 * 打った値を黙って捨てないため（`docs/spec/features/kifu-metadata.md` の判断 M27）
 */
export function tagsWithDraft(tags: readonly string[], draft: string, max: number): string[] {
  return appendTags(tags, splitTypedTags(draft), max);
}

/**
 * カンマでつないだ1つの文字列（棋譜のヘッダの `tags`）を、タグの並びにする。
 * 前後の空白を除き、空のものを捨て、同じものを1つにする。並びは文字列の順
 */
export function parseCommaSeparatedTags(value: string): string[] {
  return appendTags([], value.split(","), Infinity);
}

/** 2つのタグの並びが、順まで同じか */
export function sameTags(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((tag, i) => tag === b[i]);
}
