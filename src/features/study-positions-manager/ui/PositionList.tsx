import type { Ref } from "react";
import type { StudyPosition } from "@/entities/study-positions/model/types";
import PositionListItem from "@/features/study-positions-manager/ui/PositionListItem";
import { useScrollMore } from "@/shared/lib/useScrollMore";
import Button from "@/shared/ui/Button/Button";

type Props = {
  listRef: Ref<HTMLDivElement>;
  positions: StudyPosition[];
  selectedId: string | null;
  onSelect: (id: string) => void;
  isLoading: boolean;
  /** 課題局面はあるが、条件に合うものがないかどうか */
  isFilteredOut: boolean;
  onClearFilters: () => void;
};

export default function PositionList({
  listRef,
  positions,
  selectedId,
  onSelect,
  isLoading,
  isFilteredOut,
  onClearFilters,
}: Props) {
  const scrollMoreRef = useScrollMore<HTMLDivElement>();
  const setList = (el: HTMLDivElement | null) => {
    scrollMoreRef(el);
    if (typeof listRef === "function") listRef(el);
    else if (listRef) listRef.current = el;
  };

  return (
    <>
      {isLoading && (
        <p className="sp-manager__note sp-manager__note--wait" role="status">
          課題局面を読み込んでいます
        </p>
      )}
      {isFilteredOut && (
        <div className="sp-manager__note">
          <p>条件に合う課題局面はありません</p>
          <Button onClick={onClearFilters}>条件をクリア</Button>
        </div>
      )}
      <div className="sp-manager__list" ref={setList} role="listbox" aria-label="課題局面一覧">
        {positions.map((position) => (
          <PositionListItem
            key={position.id}
            position={position}
            selected={position.id === selectedId}
            onSelect={onSelect}
          />
        ))}
      </div>
    </>
  );
}
