export type Normalized = {
  text: string;
  origin: number[];
};

const LONG_VOWEL_LIKE = new Set(["ー", "~", "〜", "〰"]);

const KATAKANA_START = 0x30a1;
const KATAKANA_END = 0x30f6;
const KANA_OFFSET = 0x60;

const MAY_JOIN_PREVIOUS = /[\p{M}\u1160-\u11FF\uFF9E\uFF9F]/u;

function joins(head: string, next: string): boolean {
  return (head + next).normalize("NFKC") !== head.normalize("NFKC") + next.normalize("NFKC");
}

function fold(cluster: string): string {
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
