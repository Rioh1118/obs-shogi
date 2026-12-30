import { useCallback, useEffect, useRef } from "react";
import { useScrollMore } from "@/shared/lib/useScrollMore";
import { LISTBOX_ID, optionId } from "@/features/file-search/lib/listboxIds";
import type { SearchHit } from "@/features/file-search/lib/searchCatalog";
import FileSearchRow from "@/features/file-search/ui/FileSearchRow";

type Props = {
  hits: SearchHit[];
  activeIndex: number;
  onSelect: (path: string) => void;
  /** 選択している棋譜を開く */
  onOpenSelected: () => void;
};

export default function FileSearchResults({ hits, activeIndex, onSelect, onOpenSelected }: Props) {
  const listRef = useRef<HTMLUListElement | null>(null);
  const markMore = useScrollMore<HTMLUListElement>();
  const setList = useCallback(
    (el: HTMLUListElement | null) => {
      listRef.current = el;
      markMore(el);
    },
    [markMore],
  );

  useEffect(() => {
    listRef.current
      ?.querySelector(`#${optionId(activeIndex)}`)
      ?.scrollIntoView?.({ block: "nearest" });
  }, [activeIndex, hits]);

  return (
    <ul
      id={LISTBOX_ID}
      ref={setList}
      role="listbox"
      aria-label="検索の結果"
      className="file-search__list"
    >
      {hits.map((hit, i) => (
        <FileSearchRow
          key={hit.entry.path}
          hit={hit}
          id={optionId(i)}
          active={i === activeIndex}
          onSelect={onSelect}
          onOpenSelected={onOpenSelected}
        />
      ))}
    </ul>
  );
}
