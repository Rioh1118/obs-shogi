export type FuzzyHit = { score: number; positions: number[] };

const SCORE_MATCH = 16;
const BONUS_BOUNDARY = 10;
const BONUS_CONSECUTIVE = 8;
const PENALTY_GAP_START = 3;
const PENALTY_GAP_EXTENSION = 1;

const BOUNDARY = new Set(["_", "-", "/", "\\", " ", "　", ".", "(", ")", "[", "]", "・"]);

function isBoundaryAt(hay: string, pos: number): boolean {
  return pos === 0 || BOUNDARY.has(hay[pos - 1]);
}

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

function runScore(hay: string, at: number, length: number): number {
  let score = 0;
  for (let i = 0; i < length; i++) score += pointAt(hay, at + i, i === 0 ? -1 : at + i - 1);
  return score;
}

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
