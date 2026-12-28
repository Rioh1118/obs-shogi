/** 一致した範囲。元の文字列の UTF-16 の位置で、`end` の位置の文字を含まない */
export type MatchRange = readonly [start: number, end: number];

type FoldedChar = { folded: string; at: number; length: number };

const CHAR_WITH_MARKS = /[^\p{M}\uFF9E\uFF9F][\p{M}\uFF9E\uFF9F]*|[\p{M}\uFF9E\uFF9F]+/gu;

function fold(text: string): string {
  return text.normalize("NFKC").toLowerCase().replace(/\\/g, "/");
}

function foldChars(text: string): FoldedChar[] {
  return Array.from(text.matchAll(CHAR_WITH_MARKS), (match) => ({
    folded: fold(match[0]),
    at: match.index ?? 0,
    length: match[0].length,
  }));
}

function termsOf(query: string): string[] {
  return fold(query)
    .split(/\s+/u)
    .filter((term) => term.length > 0);
}

/**
 * `query` を空白で分割した語の全部を、`label` が含む場合に、語ごとの最初の範囲を返す。含まない語がある場合は `null` を返す。
 *
 * 全角と半角、大文字と小文字、`\` と `/` を区別しない。ひらがなとカタカナは区別する。`query` が空の場合は、空の配列を返す。
 */
export function matchFolder(query: string, label: string): MatchRange[] | null {
  const terms = termsOf(query);
  if (terms.length === 0) return [];

  const chars = foldChars(label);
  const folded = chars.map((c) => c.folded).join("");
  const owner: number[] = [];
  chars.forEach((c, i) => {
    for (let k = 0; k < c.folded.length; k += 1) owner.push(i);
  });

  const ranges: MatchRange[] = [];
  for (const term of terms) {
    const found = folded.indexOf(term);
    if (found < 0) return null;
    const first = chars[owner[found]];
    const last = chars[owner[found + term.length - 1]];
    ranges.push([first.at, last.at + last.length]);
  }
  return ranges;
}

export type LabelPart = { text: string; parent: boolean; hit: boolean };

/**
 * 文字列を、`nameStart` と、一致した範囲の境界で分割する。
 *
 * @param nameStart パスの最後の名前が開始する位置。それより前の部分は `parent` が真になる
 */
export function labelParts(
  label: string,
  nameStart: number,
  ranges: readonly MatchRange[],
): LabelPart[] {
  const cuts = new Set<number>([0, label.length, nameStart]);
  for (const [start, end] of ranges) {
    cuts.add(start);
    cuts.add(end);
  }
  const points = [...cuts].filter((p) => p >= 0 && p <= label.length).sort((a, b) => a - b);

  const parts: LabelPart[] = [];
  for (let i = 0; i + 1 < points.length; i += 1) {
    const [from, to] = [points[i], points[i + 1]];
    if (from === to) continue;
    parts.push({
      text: label.slice(from, to),
      parent: from < nameStart,
      hit: ranges.some(([start, end]) => start <= from && to <= end),
    });
  }
  return parts;
}

/**
 * 画面に表示するフォルダのパスを返す。先頭に `separator` を付ける。
 *
 * @param dir `/` で区切った、ワークスペースからの相対パス。ワークスペースのフォルダは空文字列
 */
export function folderLabel(dir: string, separator: "/" | "\\"): string {
  return dir === "" ? separator : `${separator}${dir.split("/").join(separator)}`;
}
