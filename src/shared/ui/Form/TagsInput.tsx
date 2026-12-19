import {
  useRef,
  useState,
  type ChangeEvent,
  type CompositionEvent,
  type KeyboardEvent,
  type MouseEvent,
} from "react";
import { X, Plus, Tag } from "lucide-react";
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
  /**
   * 打ちかけの文字（Enter を押していない）。親が持つ。
   * 保存のときにタグとして足すのも、閉じる前の確認で「変えた」と数えるのも親なので
   */
  draft: string;
  onDraftChange: (draft: string) => void;
  placeholder?: string;
  maxTags?: number;
  disabled?: boolean;
  /**
   * 名前の置き方。`stacked` は欄の上の1行に記号・名前・数を出す。
   * `side` はほかの欄と並ぶ左の列に名前を出し、数をその下に出す（記号は出さない）
   */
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

  /** 打った文字に区切りがあれば、区切りで割った全部をタグにする */
  const takeTyped = (value: string) => {
    if (!hasTagSeparator(value)) {
      onDraftChange(value);
      return;
    }
    // 足した並びを1回で渡す。タグごとに渡すと、どれも同じ古い並びに1つ足しただけになる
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
    // 変換を確定する Enter は日本語入力のもの。タグを足さない
    if (isImeComposing(e.nativeEvent) || !isUnmodified(e)) return;
    if (e.key === "Enter") {
      e.preventDefault();
      addDraft();
    } else if (e.key === "Backspace" && !draft && tags.length > 0) {
      removeTag(tags.length - 1);
    } else if (e.key === "Escape" && draft) {
      // 打ちかけの文字を消すのが先。消すものが無いときは止めないので、
      // そのまま上のモーダルまで届いて閉じる。
      //
      // **blur しない。** ここで抜けると `Modal` の閉じ込めが外へ出た焦点を
      // カード内の先頭の要素へ引き戻すので、キャレットが別の入力欄へ飛ぶ
      e.preventDefault();
      onDraftChange("");
    }
  };

  // 変換中は割らない。「けんきゅう、」の変換中に「けんきゅう」をタグにしない。
  // 確定した文字は、確定したときに割る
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

  return (
    <div className={`tags-input-wrapper tags-input-wrapper--${layout}`}>
      <label htmlFor={id} className="tags-input__label">
        {layout === "stacked" && <Tag size={14} aria-hidden="true" />}
        {label}
        {tags.length > 0 && (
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
              placeholder={isFull ? "最大タグ数に達しました" : placeholder}
              disabled={disabled}
              // 上限では打てなくするが、無効にはしない。焦点を持ったまま無効にすると焦点が外れ、
              // モーダルの閉じ込めが先頭の欄へ引き戻す。Backspace で最後のタグを外すのも残す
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

      <div className="tags-input__help">Enterやカンマで区切って複数追加可能</div>
    </div>
  );
}
