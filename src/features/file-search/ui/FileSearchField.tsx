import type { KeyboardEventHandler } from "react";
import { Search } from "lucide-react";
import { LISTBOX_ID } from "@/features/file-search/lib/listboxIds";

type Props = {
  query: string;
  onChange: (query: string) => void;
  onKeyDown: KeyboardEventHandler<HTMLInputElement>;
  /** 選択している行の `id`。結果がない場合は `undefined` */
  activeOptionId: string | undefined;
  /** 件数の文。ファイルツリーを読み込んでいない場合は `null` */
  countText: string | null;
};

export default function FileSearchField({
  query,
  onChange,
  onKeyDown,
  activeOptionId,
  countText,
}: Props) {
  return (
    <div className="file-search__field">
      <Search size={16} className="file-search__icon" aria-hidden="true" />
      <input
        data-initial-focus
        type="text"
        className="file-search__input"
        role="combobox"
        aria-label="棋譜を検索"
        aria-expanded={activeOptionId !== undefined}
        aria-controls={LISTBOX_ID}
        aria-autocomplete="list"
        aria-activedescendant={activeOptionId}
        placeholder="対局者、棋戦、戦型、タグ、ファイル名"
        value={query}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={onKeyDown}
        spellCheck={false}
        autoComplete="off"
      />
      {countText !== null && (
        <span className="file-search__count" aria-live="polite">
          {countText}
        </span>
      )}
    </div>
  );
}
