/** 行の文字の中で当たった所。`[始まり, 終わり)` を元の文字の位置（UTF-16）で持つ */
export type MatchRange = readonly [start: number, end: number];

/** 文字の並びを、照らすための綴りへ寄せた1字ずつに分ける。`at` は元の文字での始まりの位置 */
type FoldedChar = { folded: string; at: number; length: number };

/**
 * 1字と、その後ろに続く濁点・半濁点。NFD の濁点（結合文字）と、半角カナの `ﾞ`・`ﾟ`（U+FF9E・U+FF9F）。
 * 半角の濁点は結合文字でないが、NFKC は前の字と合わせて `ガ` にする
 */
const CHAR_WITH_MARKS = /[^\p{M}\uFF9E\uFF9F][\p{M}\uFF9E\uFF9F]*|[\p{M}\uFF9E\uFF9F]+/gu;

/**
 * 照らすための綴り。NFKC にそろえ、大小を区別せず、`\` を `/` とみなす。
 *
 * NFKC は全角の英数字を半角に、NFD で書かれた名前（macOS で別の経路から作った名前）を合成済みの字に寄せる。
 * ひらがなとカタカナはそろえない（NFKC はそろえない）
 */
function fold(text: string): string {
  return text.normalize("NFKC").toLowerCase().replace(/\\/g, "/");
}

/**
 * 1字ずつ寄せる。寄せると字数が変わる（`㍿` は4字になる）ので、
 * 当たった所を元の文字へ戻せるように、元の位置を一緒に持つ。
 * 濁点は前の字と一緒に切る。前の字から離すと、寄せても合成済みの字にならない
 */
function foldChars(text: string): FoldedChar[] {
  return Array.from(text.matchAll(CHAR_WITH_MARKS), (match) => ({
    folded: fold(match[0]),
    at: match.index ?? 0,
    length: match[0].length,
  }));
}

/** 打った文字を、空白（半角・全角）で語に分ける。空なら語は無い */
function termsOf(query: string): string[] {
  return fold(query)
    .split(/\s+/u)
    .filter((term) => term.length > 0);
}

/**
 * `label` が打った文字の語を全部含むか。含めば当たった所を、含まなければ `null` を返す。
 * 語が無い（何も打っていない）ときは、当たった所の無い一致として空の並びを返す。
 *
 * 語ごとに最初に当たった所だけを返す。重なった所はまとめない（描く側は並べて太くするだけなので害が無い）
 */
export function matchFolder(query: string, label: string): MatchRange[] | null {
  const terms = termsOf(query);
  if (terms.length === 0) return [];

  const chars = foldChars(label);
  const folded = chars.map((c) => c.folded).join("");
  // 寄せた後の文字の位置 → 元の字の番号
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

/** 行の文字の切れ目。`parent` は最後の名前より前（弱い色）、`hit` は当たった所（太く下線） */
export type LabelPart = { text: string; parent: boolean; hit: boolean };

/**
 * 行の文字を、親の部分と最後の名前、当たった所の境で切る。
 *
 * `nameStart` は最後の名前の始まりの位置。それより前を親として弱く描く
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
 * 相対パス（区切りは `/`、ワークスペース自身は空文字）を、欄と一覧に見せる文字にする。
 * 区切りの字から書き、ワークスペース自身は区切りの字1つ。区切りはワークスペースのパスに合わせる
 */
export function folderLabel(dir: string, separator: "/" | "\\"): string {
  return dir === "" ? separator : `${separator}${dir.split("/").join(separator)}`;
}
