import { useEffect, useRef, useState } from "react";
import { X } from "lucide-react";
import SearchField from "@/features/study-positions-manager/ui/SearchField";
import "@/features/study-positions-manager/ui/TagFilterPanel.scss";

type Props = {
  contextualTags: string[];
  frequentTags: string[];
  selectedTags: string[];
  onToggleTag: (tag: string) => void;
  onClose: () => void;
};

function tagsIncluding(tags: string[], query: string): string[] {
  const lower = query.toLowerCase();
  return tags.filter((t) => t.toLowerCase().includes(lower));
}

export default function TagFilterPanel({
  contextualTags,
  frequentTags,
  selectedTags,
  onToggleTag,
  onClose,
}: Props) {
  const [query, setQuery] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  const otherFrequentTags = frequentTags.filter((t) => !contextualTags.includes(t));
  const sections = [
    { label: "現在の結果に多いタグ", tags: tagsIncluding(contextualTags, query) },
    { label: "よく使うタグ", tags: tagsIncluding(otherFrequentTags, query) },
    { label: "選択中", tags: selectedTags },
  ].filter((section) => section.tags.length > 0);

  return (
    <div className="tag-panel">
      <div className="tag-panel__header">
        <span className="tag-panel__title">{"タグで絞り込む"}</span>
        <button type="button" className="tag-panel__close" onClick={onClose} aria-label="閉じる">
          <X size={14} />
        </button>
      </div>

      <SearchField
        ref={inputRef}
        value={query}
        onChange={setQuery}
        placeholder="タグを検索"
        onEscapeWhenEmpty={onClose}
      />

      {sections.map(({ label, tags }) => (
        <div key={label} className="tag-panel__section">
          <div className="tag-panel__sectionLabel">{label}</div>
          <div className="tag-panel__chips">
            {tags.map((tag) => (
              <button
                key={tag}
                type="button"
                className={`tag-panel__chip ${selectedTags.includes(tag) ? "tag-panel__chip--selected" : ""}`}
                onClick={() => onToggleTag(tag)}
              >
                {tag}
              </button>
            ))}
          </div>
        </div>
      ))}

      {sections.length === 0 && (
        <div className="tag-panel__empty">
          {query ? "一致するタグがありません" : "タグがまだありません"}
        </div>
      )}
    </div>
  );
}
