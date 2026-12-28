import type { GameInfo } from "@/entities/kifu-headers";
import { fuzzyMatch, fuzzyScore } from "@/features/file-search/lib/fuzzy";
import {
  normalizeForSearch,
  sourceRangeOf,
  type Normalized,
} from "@/features/file-search/lib/normalize";

type FieldKey = "date" | "sente" | "gote" | "event" | "opening" | "tag" | "path";

type SearchField = { id: string; key: FieldKey; raw: string; norm: Normalized };

/** 棋譜検索で照合する1つの棋譜 */
export type CatalogEntry = {
  path: string;
  relPath: string;
  /** 棋譜の情報。読み込んでいない場合と、読み込めなかった場合は `null` */
  info: GameInfo | null;
  /** 照合する項目。評価が同じ場合は、先の項目に一致したと扱う */
  fields: SearchField[];
};

/** 検索の結果の1件 */
export type SearchHit = {
  entry: CatalogEntry;
  score: number;
  /** `SearchField` の `id` ごとの、一致した文字の位置。正規化する前の文字列の、UTF-16 の位置である */
  marks: ReadonlyMap<string, ReadonlySet<number>>;
};

export type SearchOutcome = {
  hits: SearchHit[];
  /** 一致した棋譜の全部の件数。`hits` の件数は `limit` 以下である */
  total: number;
};

function field(id: string, key: FieldKey, raw: string): SearchField {
  return { id, key, raw, norm: normalizeForSearch(raw) };
}

/** 照合に使用するデータを作成する。`info` が `null` の場合は、相対パスだけを照合する。 */
export function catalogEntryOf(path: string, relPath: string, info: GameInfo | null): CatalogEntry {
  const fields: SearchField[] = [];
  if (info) {
    if (info.date) fields.push(field("date", "date", info.date));
    if (info.sente) fields.push(field("sente", "sente", info.sente));
    if (info.gote) fields.push(field("gote", "gote", info.gote));
    if (info.event) fields.push(field("event", "event", info.event));
    info.openings.forEach((o, i) => fields.push(field(`opening:${i}`, "opening", o)));
  }
  fields.push(field("path", "path", relPath));
  info?.tags.forEach((t, i) => fields.push(field(`tag:${i}`, "tag", t)));
  return { path, relPath, info, fields };
}

const TERM_SEPARATOR = /\s+/;

export function termsOf(query: string): string[] {
  return query
    .split(TERM_SEPARATOR)
    .filter((t) => t !== "")
    .map((t) => normalizeForSearch(t).text);
}

function bestFieldScore(entry: CatalogEntry, term: string): number | null {
  let best: number | null = null;
  for (const f of entry.fields) {
    const score = fuzzyScore(term, f.norm.text);
    if (score !== null && (best === null || score > best)) best = score;
  }
  return best;
}

function scoreEntry(entry: CatalogEntry, order: string[]): number | null {
  let total = 0;
  for (let i = 0; i < order.length; i++) {
    const score = bestFieldScore(entry, order[i]);
    if (score === null) {
      if (i > 0) order.unshift(...order.splice(i, 1));
      return null;
    }
    total += score;
  }
  return total;
}

function hitOf(entry: CatalogEntry, terms: readonly string[], score: number): SearchHit {
  const marks = new Map<string, Set<number>>();
  for (const term of terms) {
    let best: { field: SearchField; positions: number[]; score: number } | null = null;
    for (const f of entry.fields) {
      const hit = fuzzyMatch(term, f.norm.text);
      if (hit && (!best || hit.score > best.score)) best = { field: f, ...hit };
    }
    if (!best) continue;
    const set = marks.get(best.field.id) ?? new Set<number>();
    for (const p of best.positions) {
      const { start, end } = sourceRangeOf(best.field.norm, p, best.field.raw.length);
      const raw = best.field.raw;
      for (let at = start; at < end; at += (raw.codePointAt(at) ?? 0) > 0xffff ? 2 : 1) set.add(at);
    }
    marks.set(best.field.id, set);
  }
  return { entry, score, marks };
}

function tieBreak(a: CatalogEntry, b: CatalogEntry): number {
  const da = a.info?.date ?? "";
  const db = b.info?.date ?? "";
  if (da !== db) return da < db ? 1 : -1;
  return a.relPath < b.relPath ? -1 : a.relPath > b.relPath ? 1 : 0;
}

type Ranked = { entry: CatalogEntry; score: number };

function ranksAbove(a: Ranked, b: Ranked): boolean {
  return a.score !== b.score ? a.score > b.score : tieBreak(a.entry, b.entry) < 0;
}

function insertTop(top: Ranked[], item: Ranked, limit: number): void {
  if (top.length === limit && !ranksAbove(item, top[limit - 1])) return;
  let lo = 0;
  let hi = top.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (ranksAbove(item, top[mid])) hi = mid;
    else lo = mid + 1;
  }
  top.splice(lo, 0, item);
  if (top.length > limit) top.pop();
}

/**
 * 空白で区切った全部の語に一致する棋譜を、評価が高い順に最大 `limit` 件返す。
 *
 * 評価が同じ場合は、対局日が新しい順、パスの順に並べる。語がない場合は0件を返す。
 */
export function searchCatalog(
  entries: readonly CatalogEntry[],
  query: string,
  limit: number,
): SearchOutcome {
  const terms = termsOf(query);
  if (terms.length === 0) return { hits: [], total: 0 };

  const order = [...terms];
  const top: Ranked[] = [];
  let total = 0;
  for (const entry of entries) {
    const score = scoreEntry(entry, order);
    if (score === null) continue;
    total += 1;
    if (limit > 0) insertTop(top, { entry, score }, limit);
  }
  return { hits: top.map((r) => hitOf(r.entry, terms, r.score)), total };
}
