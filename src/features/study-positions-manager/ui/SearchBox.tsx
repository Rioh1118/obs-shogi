import { useRef } from "react";
import { Search, X } from "lucide-react";
import { isImeComposing, isUnmodified } from "@/shared/lib/keyEvent";

type Props = {
  query: string;
  onChange: (query: string) => void;
};

export default function SearchBox({ query, onChange }: Props) {
  const searchRef = useRef<HTMLInputElement>(null);

  const handleClearQuery = () => {
    onChange("");
    searchRef.current?.focus();
  };

  return (
    <div className="sp-manager__searchBox">
      <Search size={14} className="sp-manager__searchIcon" aria-hidden="true" />
      <input
        ref={searchRef}
        type="text"
        className="sp-manager__searchInput"
        value={query}
        onChange={(e) => onChange(e.target.value)}
        placeholder="ラベル・メモを検索"
        onKeyDown={(e) => {
          if (e.key === "Escape" && query && isUnmodified(e) && !isImeComposing(e.nativeEvent)) {
            e.preventDefault();
            onChange("");
          }
        }}
      />
      {query && (
        <button
          type="button"
          className="sp-manager__searchClear"
          onClick={handleClearQuery}
          aria-label="検索クリア"
        >
          <X size={12} />
        </button>
      )}
    </div>
  );
}
