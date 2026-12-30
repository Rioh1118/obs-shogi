import {
  useRef,
  useState,
  type ChangeEvent,
  type CompositionEvent,
  type KeyboardEvent,
  type MouseEvent,
} from "react";
import { X, Plus } from "lucide-react";
import { isImeComposing, isUnmodified } from "@/shared/lib/keyEvent";
import {
  MAX_TAGS,
  appendTags,
  hasTagSeparator,
  splitTypedTags,
  tagsWithDraft,
} from "@/shared/lib/tags";
import "@/shared/ui/Form/TagsInput.scss";

type TagsInputProps = {
  label: string;
  id: string;
  tags: string[];
  onChange: (tags: string[]) => void;
  /** タグとして確定していない入力の文字列。保存する前に、呼び出し側が `tagsWithDraft` で追加する */
  draft: string;
  onDraftChange: (draft: string) => void;
  /** タグが1つもない場合に表示する */
  placeholder?: string;
  maxTags?: number;
  disabled?: boolean;
  /** `stacked` は名前だけを入力欄の上に、`side` は名前とタグの数を左の列に、入力の方法を入力欄の下に表示する */
  layout?: "stacked" | "side";
};

export function TagsInput({
  label,
  id,
  tags,
  onChange,
  draft,
  onDraftChange,
  placeholder = "戦法や戦型を入力…",
  maxTags = MAX_TAGS,
  disabled = false,
  layout = "stacked",
}: TagsInputProps) {
  const [isFocused, setIsFocused] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const composingRef = useRef(false);

  const takeTyped = (value: string) => {
    if (!hasTagSeparator(value)) {
      onDraftChange(value);
      return;
    }
    const next = appendTags(tags, splitTypedTags(value), maxTags);
    if (next.length !== tags.length) onChange(next);
    onDraftChange("");
  };

  const addDraft = () => {
    const next = tagsWithDraft(tags, draft, maxTags);
    if (next.length === tags.length) return false;
    onChange(next);
    onDraftChange("");
    return true;
  };

  const removeTag = (indexToRemove: number) => {
    onChange(tags.filter((_, index) => index !== indexToRemove));
    inputRef.current?.focus();
  };

  const handleRemoveClick = (e: MouseEvent, index: number) => {
    e.stopPropagation();
    removeTag(index);
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (isImeComposing(e.nativeEvent) || !isUnmodified(e)) return;
    if (e.key === "Enter") {
      e.preventDefault();
      addDraft();
    } else if (e.key === "Backspace" && !draft && tags.length > 0) {
      removeTag(tags.length - 1);
    } else if (e.key === "Escape" && draft) {
      e.preventDefault();
      onDraftChange("");
    }
  };

  const handleInputChange = (e: ChangeEvent<HTMLInputElement>) => {
    const native = e.nativeEvent as Partial<InputEvent>;
    if (composingRef.current || native.isComposing) {
      onDraftChange(e.target.value);
      return;
    }
    takeTyped(e.target.value);
  };

  const handleCompositionEnd = (e: CompositionEvent<HTMLInputElement>) => {
    composingRef.current = false;
    takeTyped(e.currentTarget.value);
  };

  const handleAddButtonClick = () => {
    if (addDraft()) {
      inputRef.current?.focus();
    }
  };

  const handleContainerClick = () => {
    if (!disabled) {
      inputRef.current?.focus();
    }
  };

  const isFull = tags.length >= maxTags;
  const emptyHint = tags.length === 0 ? placeholder : "";

  return (
    <div className={`tags-input-wrapper tags-input-wrapper--${layout}`}>
      <label htmlFor={id} className="tags-input__label">
        {label}
        {layout === "side" && tags.length > 0 && (
          <span className="tags-input__count">
            {tags.length}/{maxTags}
          </span>
        )}
      </label>

      <div
        className={`tags-input ${isFocused ? "tags-input--focused" : ""}`}
        onClick={handleContainerClick}
      >
        <div className="tags-input__content">
          {tags.length > 0 && (
            <div className="tags-input__tags">
              {tags.map((tag, index) => (
                <div key={`${tag}-${index}`} className="tag" data-tag={tag}>
                  <span className="tag__text">{tag}</span>
                  <button
                    type="button"
                    className="tag__remove"
                    onClick={(e) => handleRemoveClick(e, index)}
                    disabled={disabled}
                    aria-label={`${tag}を削除`}
                  >
                    <X size={12} />
                  </button>
                </div>
              ))}
            </div>
          )}

          <div className="tags-input__input-area">
            <input
              ref={inputRef}
              type="text"
              id={id}
              className="tags-input__input"
              value={draft}
              onChange={handleInputChange}
              onCompositionStart={() => {
                composingRef.current = true;
              }}
              onCompositionEnd={handleCompositionEnd}
              onKeyDown={handleKeyDown}
              onFocus={() => setIsFocused(true)}
              onBlur={() => setIsFocused(false)}
              placeholder={isFull ? "最大タグ数に達しました" : emptyHint}
              disabled={disabled}
              readOnly={isFull}
            />

            {draft && !disabled && !isFull && (
              <button
                type="button"
                className="tags-input__add-btn"
                onClick={handleAddButtonClick}
                aria-label="タグを追加"
              >
                <Plus size={16} />
              </button>
            )}
          </div>
        </div>
      </div>

      {layout === "side" && (
        <div className="tags-input__help">Enterやカンマで区切って複数追加可能</div>
      )}
    </div>
  );
}
