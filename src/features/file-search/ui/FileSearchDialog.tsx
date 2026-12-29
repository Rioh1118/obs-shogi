import { useCallback, useRef, useState, type KeyboardEvent } from "react";
import { useFileTree } from "@/entities/file-tree";
import { useLoadedKifuPath } from "@/entities/game";
import { useCommandHandlers, useCommandKey } from "@/entities/keybinding";
import { isImeComposing, isUnmodified } from "@/shared/lib/keyEvent";
import ModalHead from "@/shared/ui/ModalHead";
import Spinner from "@/shared/ui/Spinner";
import InlineNotice from "@/shared/ui/notification/InlineNotice";
import { hitCountText, loadFailureText, noHitText } from "@/features/file-search/lib/catalogWords";
import { optionId } from "@/features/file-search/lib/listboxIds";
import { selectHint } from "@/features/file-search/lib/selectHint";
import { useFileSearch } from "@/features/file-search/model/useFileSearch";
import type { CatalogState } from "@/features/file-search/model/useKifuCatalog";
import FileSearchDetail from "@/features/file-search/ui/FileSearchDetail";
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
        return () => changeQuery("");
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

  const isRefused = refusedPath !== null && activeHit?.entry.path === refusedPath;
  const failureText = loadFailureText(catalog);
  const countText = searchedQuery.trim() === "" ? null : hitCountText(search.total, hits.length);

  return (
    <div className="file-search" ref={rootRef}>
      <ModalHead title="棋譜検索" closable />
      <FileSearchField
        query={query}
        onChange={changeQuery}
        onKeyDown={handleKeyDown}
        activeOptionId={activeHit && optionId(activeIndex)}
        countText={countText}
      />

      {hits.length > 0 ? (
        <FileSearchResults hits={hits} activeIndex={activeIndex} onSelect={select} onOpen={open} />
      ) : (
        <p className="file-search__empty">
          {catalog.treeMissing
            ? "ワークスペースの棋譜をまだ読み込めていません。読み込めたあと、もう一度開いてください。"
            : noHitText(searchedQuery, catalog)}
        </p>
      )}

      {isRefused && (
        <InlineNotice
          tier="danger"
          title="この棋譜を開けません"
          body="ワークスペースの一覧にこの棋譜がありません。移動・削除された可能性があります。棋譜検索を開き直すと、いまの一覧で検索し直します。"
        />
      )}

      {activeHit && <FileSearchDetail entry={activeHit.entry} />}

      {catalog.pending > 0 && !catalog.loadError && (
        <div className="file-search__status">
          <Spinner
            placement="inline"
            label="棋譜の情報を読み込み中…"
            count={`${catalog.pending.toLocaleString()}局`}
          />
        </div>
      )}
      {failureText && <p className="file-search__status">{failureText}</p>}

      <p className="file-search__keys">
        <span>{selectHint(nextKey, previousKey)}</span>
        <span>Enter 開く</span>
        <span>Esc 閉じる</span>
      </p>
    </div>
  );
}
