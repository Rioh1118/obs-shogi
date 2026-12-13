/**
 * 照合のために揃えた文字列。`text` の各 UTF-16 の位置が、元の文字列のどこから来たかを `origin` に持つ。
 *
 * 揃えると長さが変わる（`㍻` は2字に、分かれた濁点は前の字と合わさって1字になる）ので、当たった位置を
 * 元の文字列の上で強調するには、位置の対応を残すしかない。
 */
export type Normalized = {
  text: string;
  /**
   * `text` の i 番目の UTF-16 単位を作った、元の文字の先頭の位置。
   * 元の2字以上が合わさった字は、その先頭の字の位置。どこまでが合わさったかは `sourceRangeOf` で引く
   */
  origin: number[];
};

/** 長音記号と波の記号。同じ棋戦が「おーいお茶」と「お～いお茶」の2つの綴りで入っている */
const LONG_VOWEL_LIKE = new Set(["ー", "~", "〜", "〰"]);

const KATAKANA_START = 0x30a1;
const KATAKANA_END = 0x30f6;
const KANA_OFFSET = 0x60;

/**
 * 前の字と合わさりうる字。結合文字、ハングルの中声と終声、半角の濁点と半濁点。
 *
 * 合わさるかを決めるのは `joins` で、ここは NFKC を余分に回す字を絞るだけ。
 */
const MAY_JOIN_PREVIOUS = /[\p{M}\u1160-\u11FF\uFF9E\uFF9F]/u;

/** `next` が、NFKC で `head`（まとめてきた字の並び）と合わさって別の字になるか */
function joins(head: string, next: string): boolean {
  return (head + next).normalize("NFKC") !== head.normalize("NFKC") + next.normalize("NFKC");
}

function fold(cluster: string): string {
  // NFKC が全角と半角を揃える（`Ｃ級２組` → `C級2組`、`～` → `~`、半角カナ → 全角カナ）
  let out = "";
  for (const c of cluster.normalize("NFKC").toLowerCase()) {
    if (LONG_VOWEL_LIKE.has(c)) {
      out += "ー";
      continue;
    }
    const code = c.codePointAt(0) ?? 0;
    out +=
      code >= KATAKANA_START && code <= KATAKANA_END ? String.fromCodePoint(code - KANA_OFFSET) : c;
  }
  return out;
}

/**
 * 照合の前に、語と欄の両方に同じ揃えを掛ける。
 *
 * 揃えるもの: 全角と半角、大文字と小文字、ひらがなとカタカナ、長音記号と波の記号、
 * 濁点と半濁点が前の字から分かれた形（NFD）と合わさった形（NFC）。
 * 旧字体と新字体は揃えない（`docs/spec/screens/file-search.md` の「これからの要件」）。
 *
 * 文字列の全体に NFKC を掛けない。掛けると、揃えた字が元のどこから来たかを引けなくなる。
 * 合わさる字の並びごとに掛ける。
 */
export function normalizeForSearch(source: string): Normalized {
  let text = "";
  const origin: number[] = [];
  let cluster = "";
  let clusterAt = 0;
  const flush = () => {
    const folded = fold(cluster);
    text += folded;
    for (let i = 0; i < folded.length; i++) origin.push(clusterAt);
  };
  let at = 0;
  for (const ch of source) {
    if (cluster !== "" && MAY_JOIN_PREVIOUS.test(ch) && joins(cluster, ch)) {
      cluster += ch;
    } else {
      if (cluster !== "") flush();
      cluster = ch;
      clusterAt = at;
    }
    at += ch.length;
  }
  if (cluster !== "") flush();
  return { text, origin };
}

/**
 * `text` の `at` 番目を作った元の字の並びの範囲 `[start, end)`。
 *
 * 分かれた濁点は前の字と合わさって1字になるので、強調は前の字だけでなく濁点まで掛ける。
 * 前の字だけに掛けると、強調の切れ目が1字の中に入る。
 */
export function sourceRangeOf(
  norm: Normalized,
  at: number,
  sourceLength: number,
): { start: number; end: number } {
  const start = norm.origin[at];
  let next = at + 1;
  while (next < norm.origin.length && norm.origin[next] === start) next++;
  return { start, end: norm.origin[next] ?? sourceLength };
}
