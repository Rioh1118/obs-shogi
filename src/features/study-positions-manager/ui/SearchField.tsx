import type { KeyboardEvent, ReactNode, Ref } from "react";
import { Search } from "lucide-react";
import { isImeComposing, isUnmodified } from "@/shared/lib/keyEvent";

type Props = {
  value: string;
  onChange: (value: string) => void;
  placeholder: string;
  /** 語がないときの Escape キーの処理。指定しない場合は、上の要素に渡す */
  onEscapeWhenEmpty?: () => void;
  ref?: Ref<HTMLInputElement>;
  /** 入力欄の後に表示する要素 */
  children?: ReactNode;
};

/** 絞り込む語の入力欄。Escape キーは、語がある場合は語を消す。 */
export default function SearchField({
  value,
  onChange,
  placeholder,
  onEscapeWhenEmpty,
  ref,
  children,
}: Props) {
  const handleKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key !== "Escape" || !isUnmodified(e) || isImeComposing(e.nativeEvent)) return;
    const handle = value === "" ? onEscapeWhenEmpty : () => onChange("");
    if (!handle) return;
    e.preventDefault();
    handle();
  };

  return (
    <div className="sp-manager__searchBox">
      <Search size={14} className="sp-manager__searchIcon" aria-hidden="true" />
      <input
        ref={ref}
        type="text"
        className="sp-manager__searchInput"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        onKeyDown={handleKeyDown}
      />
      {children}
    </div>
  );
}
