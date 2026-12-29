import { useRef } from "react";
import { SlidersHorizontal, X } from "lucide-react";
import type { PositionFilters } from "@/features/study-positions-manager/model/usePositionFilters";
import type { SortKey } from "@/features/study-positions-manager/lib/positionFilters";
import ActiveFilterChips from "@/features/study-positions-manager/ui/ActiveFilterChips";
import SearchField from "@/features/study-positions-manager/ui/SearchField";
import SortMenu from "@/features/study-positions-manager/ui/SortMenu";
import TagFilterPanel from "@/features/study-positions-manager/ui/TagFilterPanel";

type Props = {
  filters: PositionFilters;
  isTagPanelOpen: boolean;
  onTagPanelOpenChange: (open: boolean) => void;
  isSortMenuOpen: boolean;
  onSortMenuOpenChange: (open: boolean) => void;
};

export default function PositionListTools({
  filters,
  isTagPanelOpen,
  onTagPanelOpenChange,
  isSortMenuOpen,
  onSortMenuOpenChange,
}: Props) {
  const searchRef = useRef<HTMLInputElement>(null);
  const { query, tags } = filters;
  const isNarrowed = query !== "" || tags.length > 0;

  const handleClearQuery = () => {
    filters.setQuery("");
    searchRef.current?.focus();
  };

  const handleSelectSort = (sort: SortKey) => {
    filters.setSort(sort);
    onSortMenuOpenChange(false);
  };

  return (
    <div className="sp-manager__tools">
      <div className="sp-manager__searchRow">
        <SearchField
          ref={searchRef}
          value={query}
          onChange={filters.setQuery}
          placeholder="ラベル・メモを検索"
        >
          {query !== "" && (
            <button
              type="button"
              className="sp-manager__searchClear"
              onClick={handleClearQuery}
              aria-label="検索クリア"
            >
              <X size={12} />
            </button>
          )}
        </SearchField>
        <button
          type="button"
          className={`sp-manager__filterBtn ${tags.length > 0 ? "sp-manager__filterBtn--active" : ""}`}
          onClick={() => onTagPanelOpenChange(!isTagPanelOpen)}
          title="タグで絞り込む"
          aria-label="タグで絞り込む"
        >
          <SlidersHorizontal size={14} aria-hidden="true" />
          {tags.length > 0 && <span className="sp-manager__filterBadge">{tags.length}</span>}
        </button>
      </div>

      <ActiveFilterChips
        tags={tags}
        onRemoveTag={filters.toggleTag}
        onClearAll={filters.clearTags}
      />

      {isTagPanelOpen && (
        <TagFilterPanel
          contextualTags={filters.contextualTags}
          frequentTags={filters.frequentTags}
          selectedTags={tags}
          onToggleTag={filters.toggleTag}
          onClose={() => onTagPanelOpenChange(false)}
        />
      )}

      <div className="sp-manager__sortRow">
        <SortMenu
          value={filters.sort}
          open={isSortMenuOpen}
          onToggle={() => onSortMenuOpenChange(!isSortMenuOpen)}
          onSelect={handleSelectSort}
        />
        <span className="sp-manager__count">
          {filters.visible.length}件{isNarrowed && ` / ${filters.inStateCount}件中`}
        </span>
      </div>
    </div>
  );
}
