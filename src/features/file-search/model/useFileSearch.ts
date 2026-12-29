import { useDeferredValue, useMemo, useState } from "react";
import {
  searchCatalog,
  type CatalogEntry,
  type SearchHit,
} from "@/features/file-search/lib/searchCatalog";

const RESULT_LIMIT = 100;

function indexOfPath(hits: readonly SearchHit[], path: string | null): number {
  return Math.max(
    0,
    hits.findIndex((h) => h.entry.path === path),
  );
}

/**
 * 入力した語と、語に一致した棋譜と、選択している棋譜を返す。
 *
 * 結果は、入力より遅れて更新する（`useDeferredValue`）。`searchedQuery` は、`hits` を検索した語である。
 * 選択していない場合と、選択した棋譜が結果にない場合は、先頭の棋譜を選択する。
 */
export function useFileSearch(entries: readonly CatalogEntry[]) {
  const [query, setQuery] = useState("");
  const [selectedPath, select] = useState<string | null>(null);

  const searchedQuery = useDeferredValue(query);
  const { hits, total } = useMemo(
    () => searchCatalog(entries, searchedQuery, RESULT_LIMIT),
    [entries, searchedQuery],
  );
  const activeIndex = indexOfPath(hits, selectedPath);
  const activeHit: SearchHit | undefined = hits[activeIndex];

  const changeQuery = (next: string) => {
    setQuery(next);
    select(null);
  };

  /** 選択は、結果が空になるまで変更しない */
  const clearQuery = () => setQuery("");

  const selectIndex = (index: number) => select(hits[index]?.entry.path ?? null);

  /** 端では、反対の端に移動する */
  const step = (delta: number) => {
    if (hits.length > 0) selectIndex((activeIndex + delta + hits.length) % hits.length);
  };

  /** 端では停止する */
  const page = (delta: number) => {
    selectIndex(Math.max(0, Math.min(hits.length - 1, activeIndex + delta)));
  };

  /** 入力した語で選択している棋譜を返す。結果がまだ前の語のものである場合は、検索し直す。 */
  const hitForQuery = (): SearchHit | undefined => {
    if (searchedQuery === query) return activeHit;
    const current = searchCatalog(entries, query, RESULT_LIMIT).hits;
    return current[indexOfPath(current, selectedPath)];
  };

  return {
    query,
    changeQuery,
    clearQuery,
    searchedQuery,
    hits,
    total,
    activeIndex,
    activeHit,
    select,
    step,
    page,
    hitForQuery,
  };
}
