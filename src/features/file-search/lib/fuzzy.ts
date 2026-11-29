/** 当たり方。`positions` は照合した文字列（揃えた後）の上の位置で、昇順 */
export type FuzzyHit = { score: number; positions: number[] };

const SCORE_MATCH = 16;
/** 語の頭（区切りの直後か文字列の先頭）に当たった字への加点 */
const BONUS_BOUNDARY = 10;
/** 前の字のすぐ後に当たった字への加点。続けて当たるほど上に来る */
const BONUS_CONSECUTIVE = 8;
const PENALTY_GAP_START = 3;
const PENALTY_GAP_EXTENSION = 1;

/** 名前とフォルダの中で語を区切る字。棋譜の名前は欄を `_`、欄の中の語を `-` で区切る */
const BOUNDARY = new Set(["_", "-", "/", "\\", " ", "　", ".", "(", ")", "[", "]", "・"]);

function isBoundaryAt(hay: string, pos: number): boolean {
  return pos === 0 || BOUNDARY.has(hay[pos - 1]);
}

function scoreOf(hay: string, positions: readonly number[]): number {
  let score = 0;
  let prev = -1;
  for (const pos of positions) {
    score += SCORE_MATCH;
    if (isBoundaryAt(hay, pos)) score += BONUS_BOUNDARY;
    if (prev >= 0) {
      const gap = pos - prev - 1;
      if (gap === 0) score += BONUS_CONSECUTIVE;
      else score -= PENALTY_GAP_START + (gap - 1) * PENALTY_GAP_EXTENSION;
    }
    prev = pos;
  }
  return score;
}

/** `from` から前へ、`needle` の字を順に拾う。拾い切れなければ `null` */
function forward(needle: string, hay: string, from: number): number[] | null {
  const positions: number[] = [];
  let at = from;
  // 字は UTF-16 の単位で数える。`start` を決める `lastIndexOf` と単位を揃えるため
  for (let i = 0; i < needle.length; i++) {
    const found = hay.indexOf(needle[i], at);
    if (found < 0) return null;
    positions.push(found);
    at = found + 1;
  }
  return positions;
}

/**
 * `needle` の字が `hay` に順に現れるか（あいまい一致）。現れなければ `null`。
 *
 * 位置の選び方は fzf の v1 と同じ形。前から拾って終わりを決め、そこから後ろへ拾い直して
 * いちばん短い範囲に詰める。前から拾うだけだと、`藤井` が `藤森…井上` の飛び飛びに当たり、
 * 後ろにある `藤井` の続きを取り逃がす。部分一致の場所が在るなら、そちらとも比べて高いほうを採る。
 *
 * 両方とも揃えた後の文字列を受ける（`normalizeForSearch`）。
 */
export function fuzzyMatch(needle: string, hay: string): FuzzyHit | null {
  if (needle === "") return { score: 0, positions: [] };
  const first = forward(needle, hay, 0);
  if (!first) return null;

  // 終わりから後ろへ拾い直し、範囲の頭を決める
  let start = first[first.length - 1];
  for (let i = needle.length - 2; i >= 0; i--) {
    start = hay.lastIndexOf(needle[i], start - 1);
  }
  const tight = forward(needle, hay, start) ?? first;

  let best: FuzzyHit = { score: scoreOf(hay, tight), positions: tight };
  for (let at = hay.indexOf(needle); at >= 0; at = hay.indexOf(needle, at + 1)) {
    const run = Array.from({ length: needle.length }, (_, i) => at + i);
    const score = scoreOf(hay, run);
    if (score > best.score) best = { score, positions: run };
  }
  return best;
}
