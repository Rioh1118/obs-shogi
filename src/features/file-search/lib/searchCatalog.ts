import type { GameInfo } from "@/entities/kifu-headers";
import { fuzzyMatch } from "./fuzzy";
import { normalizeForSearch, type Normalized } from "./normalize";

/**
 * 語を当てる欄。`path` はワークスペースからの相対パスで、フォルダ名とファイル名をまとめて持つ。
 *
 * フォルダ名を欄に入れるのは、分類がフォルダ名にしか無い棋譜があるため
 * （`docs/proposals/file-search.md` の「1局は1つの分類に収まらない」）。
 */
type FieldKey = "date" | "sente" | "gote" | "event" | "opening" | "tag" | "path";

type SearchField = { id: string; key: FieldKey; raw: string; norm: Normalized };

/** 棋譜検索が引く棋譜1本 */
export type CatalogEntry = {
  path: string;
  /** ワークスペースからの相対パス。区切りは `/` */
  relPath: string;
  /** ヘッダを読めた棋譜だけが持つ。読む前と、読めなかった棋譜は `null` */
  info: GameInfo | null;
  fields: SearchField[];
};

/** 当たった1本。`marks` は欄の `id` ごとの、元の文字列の上で当たった字の位置 */
export type SearchHit = {
  entry: CatalogEntry;
  score: number;
  marks: ReadonlyMap<string, ReadonlySet<number>>;
};

export type SearchOutcome = {
  /** 上位 `limit` 件。並びは当たり方の良い順 */
  hits: SearchHit[];
  /** 当たった数。`hits` より多ければ打ち切っている */
  total: number;
};

function field(id: string, key: FieldKey, raw: string): SearchField {
  return { id, key, raw, norm: normalizeForSearch(raw) };
}

/**
 * 棋譜1本を、照合できる形にする。揃え（`normalizeForSearch`）はここで1回だけ掛ける。
 *
 * 1打ごとに揃え直すと、1万局で欄の数だけ NFKC を回すことになる。
 */
export function catalogEntryOf(path: string, relPath: string, info: GameInfo | null): CatalogEntry {
  // 同じ点で当たったら先の欄を採るので、題に出る欄の強調を、2行目の場所より優先する
  const fields: SearchField[] = [];
  if (info) {
    if (info.date) fields.push(field("date", "date", info.date));
    if (info.sente) fields.push(field("sente", "sente", info.sente));
    if (info.gote) fields.push(field("gote", "gote", info.gote));
    if (info.event) fields.push(field("event", "event", info.event));
    info.openings.forEach((o, i) => fields.push(field(`opening:${i}`, "opening", o)));
  }
  fields.push(field("path", "path", relPath));
  // タグは行に出ないので場所より後に置く。フォルダ名と同じ語のタグを付けても、場所の強調を残す。
  // タグは1つずつ別の値として当てる
  info?.tags.forEach((t, i) => fields.push(field(`tag:${i}`, "tag", t)));
  return { path, relPath, info, fields };
}

/** 語を区切る空白。日本語入力のまま打つと全角の空白が入るが、`\s` は全角の空白（U+3000）も含む */
const TERM_SEPARATOR = /\s+/;

/** 打った語を、揃えた語の並びにする。空なら空の並び */
export function termsOf(query: string): string[] {
  return query
    .split(TERM_SEPARATOR)
    .filter((t) => t !== "")
    .map((t) => normalizeForSearch(t).text);
}

function matchEntry(entry: CatalogEntry, terms: readonly string[]): SearchHit | null {
  let score = 0;
  const marks = new Map<string, Set<number>>();
  for (const term of terms) {
    // 語ごとに、いちばん良く当たった欄を1つ採る。全部の語が、どれかの欄に当たった棋譜だけを残す
    let best: { field: SearchField; score: number; positions: number[] } | null = null;
    for (const f of entry.fields) {
      const hit = fuzzyMatch(term, f.norm.text);
      if (hit && (!best || hit.score > best.score)) best = { field: f, ...hit };
    }
    if (!best) return null;
    score += best.score;
    const set = marks.get(best.field.id) ?? new Set<number>();
    for (const p of best.positions) set.add(best.field.norm.origin[p]);
    marks.set(best.field.id, set);
  }
  return { entry, score, marks };
}

/** 同じ点のときの並び。対局日の新しい順、日付の無い棋譜は後ろ、最後はパスの順 */
function tieBreak(a: SearchHit, b: SearchHit): number {
  const da = a.entry.info?.date ?? "";
  const db = b.entry.info?.date ?? "";
  if (da !== db) return da < db ? 1 : -1;
  return a.entry.relPath < b.entry.relPath ? -1 : a.entry.relPath > b.entry.relPath ? 1 : 0;
}

/**
 * 打った語で棋譜を引く。空白で区切った語は、全部に当たる棋譜だけを残す（AND）。
 *
 * 語が無ければ何も返さない。何も打っていないときに出すもの（最近開いた棋譜）は
 * まだ無い（`docs/spec/screens/file-search.md` の「これからの要件」）。
 */
export function searchCatalog(
  entries: readonly CatalogEntry[],
  query: string,
  limit: number,
): SearchOutcome {
  const terms = termsOf(query);
  if (terms.length === 0) return { hits: [], total: 0 };

  const all: SearchHit[] = [];
  for (const entry of entries) {
    const hit = matchEntry(entry, terms);
    if (hit) all.push(hit);
  }
  all.sort((a, b) => b.score - a.score || tieBreak(a, b));
  return { hits: all.slice(0, limit), total: all.length };
}
