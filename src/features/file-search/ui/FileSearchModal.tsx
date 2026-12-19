import {
  useCallback,
  useDeferredValue,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type KeyboardEvent,
} from "react";
import { Search } from "lucide-react";
import { useFileTree } from "@/entities/file-tree";
import { useLoadedKifuPath } from "@/entities/game";
import { useCommandHandlers, useCommandKey } from "@/entities/keybinding";
import { selectHint } from "@/features/file-search/lib/selectHint";
import { isImeComposing, isUnmodified } from "@/shared/lib/keyEvent";
import { useURLParams } from "@/shared/lib/router/useURLParams";
import Modal from "@/shared/ui/Modal";
import Spinner from "@/shared/ui/Spinner";
import ModalHead from "@/shared/ui/ModalHead";
import InlineNotice from "@/shared/ui/notification/InlineNotice";
import { searchCatalog, type SearchHit } from "@/features/file-search/lib/searchCatalog";
import { useKifuCatalog, type CatalogState } from "@/features/file-search/model/useKifuCatalog";
import FileSearchRow from "@/features/file-search/ui/FileSearchRow";
import "@/features/file-search/ui/FileSearchModal.scss";

/** 一覧に出す上限。超えた分は件数だけを出す（`docs/spec/screens/file-search.md` の「結果」） */
const RESULT_LIMIT = 100;

/** PageDown・PageUp で動く行の数。一覧の高さに見える行の数に揃えてある */
const PAGE_ROWS = 8;

const LISTBOX_ID = "file-search-listbox";
const optionId = (i: number) => `file-search-option-${i}`;

function statusLine(catalog: CatalogState): string | null {
  if (catalog.loadError) {
    return "棋譜の情報を読み込めませんでした。名前とフォルダ名では検索できます。開き直すと、もう一度読み込みます。";
  }
  // 読み込みの途中は文でなく待ちの輪で出す
  if (catalog.pending > 0) return null;
  if (catalog.failed > 0) {
    return `情報を読み込めなかった棋譜が ${catalog.failed.toLocaleString()}局あります。名前とフォルダ名では検索できます。`;
  }
  return null;
}

function emptyText(query: string, catalog: CatalogState): string {
  if (query.trim() === "") {
    return "対局者・棋戦・対局日・戦型・タグ・フォルダ名・ファイル名を入力すると、当たる棋譜を出します。空白で区切ると、全部に当たる棋譜だけを出します。";
  }
  if (catalog.pending > 0) {
    return "当たる棋譜がありません。棋譜の情報を読み込んでいる途中なので、いまは名前とフォルダ名だけで検索しています。";
  }
  if (catalog.failed > 0 || catalog.loadError) {
    return "当たる棋譜がありません。情報を読み込めなかった棋譜は、名前とフォルダ名だけで検索しています。";
  }
  return "当たる棋譜がありません。語を減らすか、別の語で検索してください。";
}

function countText(total: number, shown: number): string {
  if (total > shown) return `上位 ${shown}件 / 全 ${total.toLocaleString()}件`;
  return `${total.toLocaleString()}件`;
}

type DialogProps = { catalog: CatalogState; onOpened: () => void };

/**
 * モーダルの中身。開くたびに作り直すので、打った語と選んだ行は閉じると消える。
 *
 * 覚えておくもの（読んだヘッダ）は外の `useKifuCatalog` が持つ。
 */
function FileSearchDialog({ catalog, onOpened }: DialogProps) {
  const { selectNodeByAbsPath } = useFileTree();
  const loadedAbsPath = useLoadedKifuPath();
  const [query, setQuery] = useState("");
  /**
   * 選んだ行の棋譜のパス。添字で持たない。
   *
   * ヘッダが読み込まれると並びが変わるので、添字で持つと、選んだ棋譜とは別の行へ選択が移る。
   * 見失ったら先頭に落ちる。
   */
  const [selectedPath, setSelectedPath] = useState<string | null>(null);
  const [refusedPath, setRefusedPath] = useState<string | null>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const rootRef = useRef<HTMLDivElement>(null);

  const searchedQuery = useDeferredValue(query);
  const outcome = useMemo(
    () => searchCatalog(catalog.entries, searchedQuery, RESULT_LIMIT),
    [catalog.entries, searchedQuery],
  );
  const { hits } = outcome;
  const found = selectedPath === null ? -1 : hits.findIndex((h) => h.entry.path === selectedPath);
  const activeIndex = found >= 0 ? found : 0;
  const activeHit: SearchHit | undefined = hits[activeIndex];

  useEffect(() => {
    listRef.current
      ?.querySelector(`#${optionId(activeIndex)}`)
      ?.scrollIntoView?.({ block: "nearest" });
  }, [activeIndex, hits]);

  const selectIndex = useCallback(
    (i: number) => setSelectedPath(hits[i]?.entry.path ?? null),
    [hits],
  );

  const openHit = useCallback(
    (hit: SearchHit | undefined) => {
      if (!hit) return;
      const path = hit.entry.path;
      setSelectedPath(path);
      // 盤に載っていないなら開き直させる。理由は `usePositionHitNavigation` の `forceReopen`
      if (!selectNodeByAbsPath(path, { forceReopen: loadedAbsPath !== path })) {
        setRefusedPath(path);
        return;
      }
      onOpened();
    },
    [selectNodeByAbsPath, loadedAbsPath, onOpened],
  );
  const openIndex = useCallback((i: number) => openHit(hits[i]), [hits, openHit]);

  /** 打った語の結果で、選んでいる行の棋譜を開く。一覧がまだ前の語の結果でも、前の語の棋譜は開かない */
  const openActive = () => {
    if (searchedQuery === query) {
      openHit(activeHit);
      return;
    }
    const current = searchCatalog(catalog.entries, query, RESULT_LIMIT).hits;
    openHit(current.find((h) => h.entry.path === selectedPath) ?? current[0]);
  };

  const step = (delta: number) => {
    if (hits.length > 0) selectIndex((activeIndex + delta + hits.length) % hits.length);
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

  /** 行を動かす固定のキーなら、動いた先の行。動かすキーでなければ `undefined` */
  const movedIndex = (e: KeyboardEvent<HTMLInputElement>): number | undefined => {
    const n = hits.length;
    if (e.key === "ArrowDown") return (activeIndex + 1) % n;
    if (e.key === "ArrowUp") return (activeIndex - 1 + n) % n;
    if (e.key === "PageDown") return Math.min(activeIndex + PAGE_ROWS, n - 1);
    if (e.key === "PageUp") return Math.max(activeIndex - PAGE_ROWS, 0);
    return undefined;
  };

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    // 固定のキーは修飾キーを押していないときだけ受ける。⌃N・⌃P はレジストリの操作（上の `useCommandHandlers`）
    if (isImeComposing(e.nativeEvent) || !isUnmodified(e)) return;

    if (e.key === "Enter") {
      e.preventDefault();
      openActive();
      return;
    }
    if (e.key === "Escape" && query !== "") {
      // 消すものがあるときだけ受ける。無いときは `Modal` が閉じる（`preventDefault` で降ろす）
      e.preventDefault();
      setQuery("");
      return;
    }
    const next = movedIndex(e);
    if (next === undefined) return;
    // 行が無くても止める。止めないと、↑ ↓ が入力欄のカーソルを頭と末尾へ動かす
    e.preventDefault();
    if (hits.length > 0) selectIndex(next);
  };

  // 語が変わったら選択と断りを捨てる。残すと、新しい結果の先頭でない行が選ばれたままになる
  const onQueryChange = (e: ChangeEvent<HTMLInputElement>) => {
    setQuery(e.target.value);
    setSelectedPath(null);
    setRefusedPath(null);
  };

  const status = statusLine(catalog);
  const refused = refusedPath !== null && activeHit?.entry.path === refusedPath;
  const info = activeHit?.entry.info ?? null;
  const activeOption = activeHit ? optionId(activeIndex) : undefined;

  return (
    <div className="file-search" ref={rootRef}>
      <ModalHead title="棋譜検索" closable />
      <div className="file-search__field">
        <Search size={16} className="file-search__icon" aria-hidden="true" />
        <input
          data-initial-focus
          type="text"
          className="file-search__input"
          role="combobox"
          aria-label="棋譜を検索"
          aria-expanded={hits.length > 0}
          aria-controls={LISTBOX_ID}
          aria-autocomplete="list"
          aria-activedescendant={activeOption}
          placeholder="対局者・棋戦・対局日・戦型・タグ・フォルダ名"
          value={query}
          onChange={onQueryChange}
          onKeyDown={onKeyDown}
          spellCheck={false}
          autoComplete="off"
        />
        {searchedQuery.trim() !== "" && (
          <span className="file-search__count" aria-live="polite">
            {countText(outcome.total, hits.length)}
          </span>
        )}
      </div>

      {catalog.treeMissing ? (
        <p className="file-search__empty">
          ワークスペースの棋譜をまだ読み込めていません。読み込めたあと、もう一度開いてください。
        </p>
      ) : hits.length === 0 ? (
        <p className="file-search__empty">{emptyText(searchedQuery, catalog)}</p>
      ) : (
        <ul
          id={LISTBOX_ID}
          ref={listRef}
          role="listbox"
          aria-label="検索の結果"
          className="file-search__list"
        >
          {hits.map((hit, i) => (
            <FileSearchRow
              key={hit.entry.path}
              hit={hit}
              id={optionId(i)}
              index={i}
              active={i === activeIndex}
              onSelect={selectIndex}
              onOpen={openIndex}
            />
          ))}
        </ul>
      )}

      {refused && (
        <InlineNotice
          tier="danger"
          title="この棋譜を開けません"
          body="ワークスペースの一覧にこの棋譜がありません。移動・削除された可能性があります。棋譜検索を開き直すと、いまの一覧で検索し直します。"
        />
      )}

      {activeHit && (
        <dl className="file-search__detail">
          <dt>棋戦</dt>
          <dd>{info?.event ?? "—"}</dd>
          <dt>戦型</dt>
          <dd>{info && info.openings.length > 0 ? info.openings.join(" / ") : "—"}</dd>
          <dt>持ち時間</dt>
          <dd>{info?.timeLimit ?? "—"}</dd>
          <dt>タグ</dt>
          <dd>{info && info.tags.length > 0 ? info.tags.join(" / ") : "—"}</dd>
          <dt>ファイル</dt>
          <dd>{activeHit.entry.relPath}</dd>
        </dl>
      )}

      {catalog.pending > 0 && !catalog.loadError && (
        <div className="file-search__status">
          <Spinner
            placement="inline"
            label="棋譜の情報を読み込み中…"
            count={`${catalog.pending.toLocaleString()}局`}
          />
        </div>
      )}
      {status && <p className="file-search__status">{status}</p>}

      <p className="file-search__keys">
        <span>{selectHint(nextKey, previousKey)}</span>
        <span>Enter 開く</span>
        <span>Esc 閉じる</span>
      </p>
    </div>
  );
}

/**
 * 棋譜検索。打った語を、ファイル名・フォルダ名・対局者・棋戦・対局日・戦型・タグにまとめて当てる。
 *
 * 仕様は `docs/spec/screens/file-search.md`。開くのはレジストリの操作 `fileSearch.open`（`useOpenFileSearchCommand`）。
 */
export default function FileSearchModal() {
  const { params, closeModal } = useURLParams();
  const isOpen = params.modal === "file-search";
  const catalog = useKifuCatalog(isOpen);

  const close = useCallback(() => closeModal(), [closeModal]);
  // 開いたら `returnTo` を辿らない。確定の操作なので、来たモーダルへ戻すと開いた棋譜が隠れる
  const opened = useCallback(() => closeModal({ skipReturn: true }), [closeModal]);

  if (!isOpen) return null;

  return (
    <Modal
      onClose={close}
      label="棋譜検索"
      variant="dialog"
      size="md"
      scroll="none"
      anchor="top"
      className="file-search-modal"
      showCloseButton
    >
      <FileSearchDialog catalog={catalog} onOpened={opened} />
    </Modal>
  );
}
