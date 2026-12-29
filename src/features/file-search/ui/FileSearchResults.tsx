import { useEffect, useRef } from "react";
import { LISTBOX_ID, optionId } from "@/features/file-search/lib/listboxIds";
import type { SearchHit } from "@/features/file-search/lib/searchCatalog";
import FileSearchRow from "@/features/file-search/ui/FileSearchRow";

type Props = {
  hits: SearchHit[];
  activeIndex: number;
  onSelect: (path: string) => void;
  onOpen: (path: string) => void;
};

export default function FileSearchResults({ hits, activeIndex, onSelect, onOpen }: Props) {
  const listRef = useRef<HTMLUListElement>(null);

  useEffect(() => {
    listRef.current
      ?.querySelector(`#${optionId(activeIndex)}`)
      ?.scrollIntoView?.({ block: "nearest" });
  }, [activeIndex, hits]);

  return (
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
          active={i === activeIndex}
          onSelect={onSelect}
          onOpen={onOpen}
        />
      ))}
    </ul>
  );
}
