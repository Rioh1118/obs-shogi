import type { Ref } from "react";
import type { StudyPosition } from "@/entities/study-positions/model/types";
import Button from "@/shared/ui/Button/Button";
import PositionListItem from "@/features/study-positions-manager/ui/PositionListItem";

type Props = {
  listRef: Ref<HTMLDivElement>;
  positions: StudyPosition[];
  selectedId: string | null;
  onSelect: (id: string) => void;
  /** 課題局面を1つも保存していないかどうか */
  isNothingSaved: boolean;
  onClearFilters: () => void;
};

export default function PositionList({
  listRef,
  positions,
  selectedId,
  onSelect,
  isNothingSaved,
  onClearFilters,
}: Props) {
  return (
    <div className="sp-manager__list" ref={listRef} role="listbox" aria-label="課題局面一覧">
      {isNothingSaved && (
        <div className="sp-manager__empty">
          <p>{"課題局面がまだ保存されていません"}</p>
          <p>{"盤の下の「局面を保存」で保存できます"}</p>
        </div>
      )}
      {!isNothingSaved && positions.length === 0 && (
        <div className="sp-manager__empty">
          <p>{"この条件に一致する局面はありません"}</p>
          <Button size="sm" onClick={onClearFilters}>
            {"条件をクリア"}
          </Button>
        </div>
      )}
      {positions.map((position) => (
        <PositionListItem
          key={position.id}
          position={position}
          selected={position.id === selectedId}
          onSelect={onSelect}
        />
      ))}
    </div>
  );
}
