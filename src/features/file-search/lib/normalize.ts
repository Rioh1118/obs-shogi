/**
 * 照合のために揃えた文字列。`text` の各 UTF-16 の位置が、元の文字列のどこから来たかを `origin` に持つ。
 *
 * 揃えると長さが変わる（`㍻` は2字に、半角の濁点は別の字になる）ので、当たった位置を
 * 元の文字列の上で強調するには、位置の対応を残すしかない。
 */
export type Normalized = {
  text: string;
  /** `text` の i 番目の UTF-16 単位を作った、元の文字の先頭の位置 */
  origin: number[];
};

/** 長音記号と波の記号。同じ棋戦が「おーいお茶」と「お～いお茶」の2つの綴りで入っている */
const LONG_VOWEL_LIKE = new Set(["ー", "~", "〜", "〰"]);

const KATAKANA_START = 0x30a1;
const KATAKANA_END = 0x30f6;
const KANA_OFFSET = 0x60;

function foldChar(ch: string): string {
  // NFKC が全角と半角を揃える（`Ｃ級２組` → `C級2組`、`～` → `~`、半角カナ → 全角カナ）
  let out = "";
  for (const c of ch.normalize("NFKC").toLowerCase()) {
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
 * 揃えるもの: 全角と半角、大文字と小文字、ひらがなとカタカナ、長音記号と波の記号。
 * 旧字体と新字体は揃えない（`docs/spec/screens/file-search.md` の「これからの要件」）。
 */
export function normalizeForSearch(source: string): Normalized {
  let text = "";
  const origin: number[] = [];
  let at = 0;
  for (const ch of source) {
    const folded = foldChar(ch);
    text += folded;
    for (let i = 0; i < folded.length; i++) origin.push(at);
    at += ch.length;
  }
  return { text, origin };
}
