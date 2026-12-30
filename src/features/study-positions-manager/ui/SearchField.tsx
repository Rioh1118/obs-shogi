import { X } from "lucide-react";
import { useRef, type KeyboardEvent } from "react";
import { isImeComposing, isUnmodified } from "@/shared/lib/keyEvent";
import "@/features/study-positions-manager/ui/SearchField.scss";

type Props = {
  value: string;
  onChange: (value: string) => void;
  label: string;
  placeholder: string;
};

/** 絞り込む語の入力欄。Escape キーは、語がある場合は語を削除して、ない場合は上の要素に渡す。 */
export default function SearchField({ value, onChange, label, placeholder }: Props) {
  const inputRef = useRef<HTMLInputElement>(null);

  const handleKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key !== "Escape" || !isUnmodified(e) || isImeComposing(e.nativeEvent)) return;
    if (value === "") return;
    e.preventDefault();
    onChange("");
  };

  const handleClear = () => {
    onChange("");
    inputRef.current?.focus();
  };

  return (
    <div className="sp-search">
      <input
        ref={inputRef}
        type="text"
        className="sp-search__input"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        aria-label={label}
        placeholder={placeholder}
        onKeyDown={handleKeyDown}
      />
      {value !== "" && (
        <button
          type="button"
          className="sp-search__clear"
          onClick={handleClear}
          aria-label="語を削除"
        >
          <X size={14} aria-hidden="true" />
        </button>
      )}
    </div>
  );
}
