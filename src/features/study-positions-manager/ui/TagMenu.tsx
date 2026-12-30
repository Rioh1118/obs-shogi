import { Check, ChevronDown } from "lucide-react";
import { useState } from "react";
import type { TagCount } from "@/features/study-positions-manager/lib/positionFilters";
import { FilterMenu } from "@/features/study-positions-manager/ui/FilterMenu";
import { FilterMenuItem } from "@/features/study-positions-manager/ui/FilterMenuItem";
import SearchField from "@/features/study-positions-manager/ui/SearchField";

const SHOWN_TAGS = 8;

type Props = {
  /** 件数が多い順の、全部のタグ */
  tagCounts: TagCount[];
  selectedTags: string[];
  onToggleTag: (tag: string) => void;
};

/** タグで絞り込むメニュー。件数が多いタグだけを表示して、他のタグは、語を入力すると表示する。 */
export function TagMenu({ tagCounts, selectedTags, onToggleTag }: Props) {
  const [query, setQuery] = useState("");
  const lower = query.toLowerCase();
  const shown =
    query === ""
      ? tagCounts.slice(0, SHOWN_TAGS)
      : tagCounts.filter(({ tag }) => tag.toLowerCase().includes(lower));

  const hasMore = tagCounts.length > SHOWN_TAGS;

  return (
    <FilterMenu
      name="タグ"
      label={selectedTags.length > 0 ? `タグ（${selectedTags.length}）` : "タグ"}
      icon={ChevronDown}
      look="button"
      isActive={selectedTags.length > 0}
      itemRole="menuitemcheckbox"
      head={
        <div className="filter-menu__head">
          {hasMore && (
            <SearchField
              value={query}
              onChange={setQuery}
              placeholder="タグを検索"
              label="タグを検索"
            />
          )}
          {query === "" && shown.length > 0 && <p>多く使うタグ</p>}
          {shown.length === 0 && (
            <p>{query === "" ? "タグがまだありません" : "一致するタグがありません"}</p>
          )}
        </div>
      }
    >
      {() =>
        shown.map(({ tag, count }) => {
          const isOn = selectedTags.includes(tag);
          return (
            <FilterMenuItem
              key={tag}
              role="menuitemcheckbox"
              isOn={isOn}
              onSelect={() => onToggleTag(tag)}
              icon={isOn && <Check size={14} aria-hidden="true" />}
              count={count}
            >
              {tag}
            </FilterMenuItem>
          );
        })
      }
    </FilterMenu>
  );
}
