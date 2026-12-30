import { ArrowDownUp, ChevronDown } from "lucide-react";
import {
  STUDY_POSITION_STATES,
  studyPositionStateLabel,
} from "@/entities/study-positions/model/types";
import { SORT_OPTIONS } from "@/features/study-positions-manager/lib/positionFilters";
import type { PositionFilters } from "@/features/study-positions-manager/model/usePositionFilters";
import ActiveFilterChips from "@/features/study-positions-manager/ui/ActiveFilterChips";
import { FilterMenu } from "@/features/study-positions-manager/ui/FilterMenu";
import { FilterMenuItem } from "@/features/study-positions-manager/ui/FilterMenuItem";
import SearchField from "@/features/study-positions-manager/ui/SearchField";
import { TagMenu } from "@/features/study-positions-manager/ui/TagMenu";

const ALL_STATES = "すべての状態";

function StateMenu({ filters }: { filters: PositionFilters }) {
  const { state, stateCounts, totalCount } = filters;
  const options = [{ value: null, label: ALL_STATES }, ...STUDY_POSITION_STATES];

  return (
    <FilterMenu
      name="状態"
      label={
        state === null
          ? ALL_STATES
          : `${studyPositionStateLabel(state)}（${stateCounts[state] ?? 0}）`
      }
      icon={ChevronDown}
      look="field"
      itemRole="menuitemradio"
    >
      {(close) =>
        options.map(({ value, label }) => {
          const select = () => {
            filters.setState(value);
            close();
          };
          return (
            <FilterMenuItem
              key={label}
              role="menuitemradio"
              isOn={value === state}
              onSelect={select}
              count={value === null ? totalCount : (stateCounts[value] ?? 0)}
            >
              {label}
            </FilterMenuItem>
          );
        })
      }
    </FilterMenu>
  );
}

function SortMenu({ filters }: { filters: PositionFilters }) {
  return (
    <FilterMenu
      name="並べ替え"
      label={SORT_OPTIONS.find((o) => o.value === filters.sort)?.label ?? ""}
      icon={ArrowDownUp}
      look="plain"
      itemRole="menuitemradio"
    >
      {(close) =>
        SORT_OPTIONS.map(({ value, label }) => {
          const select = () => {
            filters.setSort(value);
            close();
          };
          return (
            <FilterMenuItem
              key={value}
              role="menuitemradio"
              isOn={value === filters.sort}
              onSelect={select}
            >
              {label}
            </FilterMenuItem>
          );
        })
      }
    </FilterMenu>
  );
}

type Props = {
  filters: PositionFilters;
  /** 件数を表示するかどうか。一覧を読み込むまでは偽にする */
  showsCount: boolean;
};

export default function PositionListTools({ filters, showsCount }: Props) {
  const { visible, totalCount, isNarrowed } = filters;

  return (
    <div className="sp-manager__tools">
      <SearchField
        value={filters.query}
        onChange={filters.setQuery}
        label="課題局面を検索"
        placeholder="タイトル、メモ、タグで検索"
      />
      <div className="sp-manager__filters">
        <StateMenu filters={filters} />
        <TagMenu
          tagCounts={filters.tagCounts}
          selectedTags={filters.tags}
          onToggleTag={filters.toggleTag}
        />
      </div>
      <ActiveFilterChips tags={filters.tags} onRemoveTag={filters.toggleTag} />
      <div className="sp-manager__sortRow">
        <span className="sp-manager__count" role="status">
          {showsCount && `${visible.length}件${isNarrowed ? ` / ${totalCount}件` : ""}`}
        </span>
        <SortMenu filters={filters} />
      </div>
    </div>
  );
}
