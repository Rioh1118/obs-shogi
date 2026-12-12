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

/** `pos` に当たった1字の点。`prev` は前の字が当たった位置で、先頭の字なら -1 */
function pointAt(hay: string, pos: number, prev: number): number {
  let score = SCORE_MATCH;
  if (isBoundaryAt(hay, pos)) score += BONUS_BOUNDARY;
  if (prev >= 0) {
    const gap = pos - prev - 1;
    if (gap === 0) score += BONUS_CONSECUTIVE;
    else score -= PENALTY_GAP_START + (gap - 1) * PENALTY_GAP_EXTENSION;
  }
  return score;
}

/**
 * いちばん短い範囲の頭。前から拾って終わりを決め、そこから後ろへ拾い直す。当たらなければ -1。
 *
 * 字は UTF-16 の単位で数える。`indexOf` と `lastIndexOf` の単位に揃えるため。
 */
function tightStart(needle: string, hay: string): number {
  let at = 0;
  let end = -1;
  for (let i = 0; i < needle.length; i++) {
    end = hay.indexOf(needle[i], at);
    if (end < 0) return -1;
    at = end + 1;
  }
  let start = end;
  for (let i = needle.length - 2; i >= 0; i--) {
    start = hay.lastIndexOf(needle[i], start - 1);
  }
  return start;
}

/** `start` から前へ `needle` の字を順に拾ったときの点。拾えることは `tightStart` が保証する */
function forwardScore(needle: string, hay: string, start: number): number {
  let score = 0;
  let prev = -1;
  let at = start;
  for (let i = 0; i < needle.length; i++) {
    const pos = hay.indexOf(needle[i], at);
    score += pointAt(hay, pos, prev);
    prev = pos;
    at = pos + 1;
  }
  return score;
}

/** `hay` の `at` から `needle` がそのまま続いて当たったときの点 */
function runScore(hay: string, at: number, length: number): number {
  let score = 0;
  for (let i = 0; i < length; i++) score += pointAt(hay, at + i, i === 0 ? -1 : at + i - 1);
  return score;
}

/** `fuzzyMatch` と同じ点を、位置の配列を作らずに出す。当たらなければ `null` */
export function fuzzyScore(needle: string, hay: string): number | null {
  if (needle === "") return 0;
  const start = tightStart(needle, hay);
  if (start < 0) return null;
  let best = forwardScore(needle, hay, start);
  for (let at = hay.indexOf(needle); at >= 0; at = hay.indexOf(needle, at + 1)) {
    best = Math.max(best, runScore(hay, at, needle.length));
  }
  return best;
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
  const start = tightStart(needle, hay);
  if (start < 0) return null;

  let score = forwardScore(needle, hay, start);
  let runAt = -1;
  for (let at = hay.indexOf(needle); at >= 0; at = hay.indexOf(needle, at + 1)) {
    const run = runScore(hay, at, needle.length);
    if (run > score) {
      score = run;
      runAt = at;
    }
  }
  if (runAt >= 0)
    return { score, positions: Array.from({ length: needle.length }, (_, i) => runAt + i) };

  const positions: number[] = [];
  let at = start;
  for (let i = 0; i < needle.length; i++) {
    at = hay.indexOf(needle[i], at);
    positions.push(at);
    at += 1;
  }
  return { score, positions };
}
