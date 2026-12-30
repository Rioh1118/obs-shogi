import { useCallback, useRef, useState, type KeyboardEvent } from "react";
import { useFileTree } from "@/entities/file-tree";
import { useLoadedKifuPath } from "@/entities/game";
import { useCommandHandlers, useCommandKey } from "@/entities/keybinding";
import { isImeComposing, isUnmodified } from "@/shared/lib/keyEvent";
import { getBaseName } from "@/shared/lib/path";
import { catalogNote, countTextOf, emptyMessage } from "@/features/file-search/lib/catalogWords";
import { optionId } from "@/features/file-search/lib/listboxIds";
import { selectHint } from "@/features/file-search/lib/selectHint";
import { useFileSearch } from "@/features/file-search/model/useFileSearch";
import type { CatalogState } from "@/features/file-search/model/useKifuCatalog";
import FileSearchField from "@/features/file-search/ui/FileSearchField";
import FileSearchResults from "@/features/file-search/ui/FileSearchResults";
import "@/features/file-search/ui/FileSearchModal.scss";

const PAGE_ROWS = 8;

type Props = {
  catalog: CatalogState;
  /** 棋譜を開いた時点で呼び出す。参照が変わらない関数を渡す */
  onOpened: () => void;
};

export default function FileSearchDialog({ catalog, onOpened }: Props) {
  const { selectNodeByAbsPath } = useFileTree();
  const loadedAbsPath = useLoadedKifuPath();
  const rootRef = useRef<HTMLDivElement>(null);

  const search = useFileSearch(catalog.entries);
  const { query, searchedQuery, hits, activeIndex, activeHit, select, step, page } = search;
  const activePath = activeHit?.entry.path;
  const [refusedPath, setRefusedPath] = useState<string | null>(null);

  const open = useCallback(
    (path: string) => {
      select(path);
      if (selectNodeByAbsPath(path, { forceReopen: loadedAbsPath !== path })) onOpened();
      else setRefusedPath(path);
    },
    [select, selectNodeByAbsPath, loadedAbsPath, onOpened],
  );

  const changeQuery = (next: string) => {
    search.changeQuery(next);
    setRefusedPath(null);
  };

  useCommandHandlers(
    "fileSearch",
    {
      "fileSearch.selectNext": { run: () => step(1) },
      "fileSearch.selectPrevious": { run: () => step(-1) },
    },
    rootRef,
  );
  const nextKey = useCommandKey("fileSearch.selectNext");
  const previousKey = useCommandKey("fileSearch.selectPrevious");

  const openSelected = useCallback(() => {
    if (activePath !== undefined) open(activePath);
  }, [activePath, open]);

  const openForQuery = () => {
    const hit = search.hitForQuery();
    if (hit) open(hit.entry.path);
  };

  const actionForKey = (key: string): (() => void) | undefined => {
    switch (key) {
      case "Enter":
        return openForQuery;
      case "Escape":
        if (query === "") return undefined;
        return search.clearQuery;
      case "ArrowDown":
        return () => step(1);
      case "ArrowUp":
        return () => step(-1);
      case "PageDown":
        return () => page(PAGE_ROWS);
      case "PageUp":
        return () => page(-PAGE_ROWS);
      default:
        return undefined;
    }
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (isImeComposing(e.nativeEvent) || !isUnmodified(e)) return;
    const action = actionForKey(e.key);
    if (!action) return;
    e.preventDefault();
    action();
  };

  const refusedHit = activePath === refusedPath ? activeHit : undefined;
  const note = catalogNote(catalog);
  const empty = emptyMessage(searchedQuery, catalog);
  const countText = catalog.treeMissing
    ? null
    : countTextOf(searchedQuery, catalog.entries.length, search.total, hits.length);

  return (
    <div className="file-search" ref={rootRef}>
      <FileSearchField
        query={query}
        onChange={changeQuery}
        onKeyDown={handleKeyDown}
        activeOptionId={activeHit && optionId(activeIndex)}
        countText={countText}
      />

      {refusedHit && (
        <div className="file-search__refused" role="alert">
          <strong>「{getBaseName(refusedHit.entry.relPath)}」を開けません</strong>
          <p>移動または削除された可能性があります。</p>
        </div>
      )}

      {hits.length > 0 && (
        <FileSearchResults
          hits={hits}
          activeIndex={activeIndex}
          onSelect={select}
          onOpenSelected={openSelected}
        />
      )}
      {hits.length === 0 && (
        <div className="file-search__empty">
          <strong>{empty.title}</strong>
          <p>{empty.body}</p>
        </div>
      )}

      <div role="status">{note && <p className="file-search__note">{note}</p>}</div>

      <p className="file-search__keys">
        <span>{selectHint(nextKey, previousKey)}</span>
        <span>Enter 開く</span>
        <span>Esc {query === "" ? "閉じる" : "語を削除"}</span>
      </p>
    </div>
  );
}
