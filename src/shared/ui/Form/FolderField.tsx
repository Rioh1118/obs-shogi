import { ChevronDown, FolderOpen } from "lucide-react";
import { useLayoutEffect, useRef, type PointerEvent } from "react";
import { folderLabel } from "@/shared/lib/folderMatch";
import Button from "@/shared/ui/Button/Button";
import { folderListId, folderOptionId } from "@/shared/ui/Form/folderListIds";
import { FolderMenu } from "@/shared/ui/Form/FolderMenu";
import type { FolderChoice, FolderSection, Separator } from "@/shared/ui/Form/folderRows";
import { useFolderList } from "@/shared/ui/Form/useFolderList";
import { useFolderPick, type FolderPickOutcome } from "@/shared/ui/Form/useFolderPick";
import { usePressOutside } from "@/shared/ui/popover/usePressOutside";
import "@/shared/ui/Form/FolderField.scss";

type FolderFieldProps = {
  label: string;
  id: string;
  value: string;
  folders: readonly FolderChoice[];
  /** 最近使った場所。新しい順である。`folders` にない値は表示しない */
  recent?: readonly string[];
  separator: Separator;
  onChange: (value: string) => void;
  loading?: boolean;
  disabled?: boolean;
  /** 現在の値についての問題のメッセージ */
  problem?: string | null;
  /**
   * 「選択…」のボタンの処理。現在の値を受け取る。省略した場合は、ボタンを表示しない。
   *
   * 結果を返す前に値が変わった場合と、入力欄が無効になった場合は、結果を破棄する。
   */
  onPick?: (value: string) => Promise<FolderPickOutcome>;
};

const NO_RECENT: readonly string[] = [];
const CANCELLED: FolderPickOutcome = { kind: "cancelled" };
const LOADING_SECTIONS: readonly FolderSection[] = [
  { key: "loading", heading: "フォルダを読み込んでいます", rows: [] },
];

function FolderField({
  label,
  id,
  value,
  folders,
  separator,
  onChange,
  recent = NO_RECENT,
  loading = false,
  disabled = false,
  problem = null,
  onPick,
}: FolderFieldProps) {
  const fieldRef = useRef<HTMLDivElement>(null);
  const boxRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const pickRef = useRef<HTMLButtonElement>(null);
  const unusable = disabled || (!loading && folders.length === 0);

  const { isPicking, refusal, pick, discard } = useFolderPick({
    label,
    value,
    disabled,
    onPick: onPick ?? (async () => CANCELLED),
    onChange,
    onSettled: () => pickRef.current?.focus(),
  });

  const choose = (next: string) => {
    discard();
    onChange(next);
    list.close();
  };

  const list = useFolderList({
    boxRef,
    value,
    folders,
    recent,
    separator,
    unusable,
    onChoose: choose,
  });
  const { opened } = list;

  usePressOutside(() => [fieldRef.current], list.close);

  const handlePick = () => {
    if (isPicking || unusable) return;
    list.close();
    void pick();
  };

  const handleBoxPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    if (unusable || e.target === inputRef.current) return;
    e.preventDefault();
    inputRef.current?.focus();
    if (opened) list.close();
    else list.open();
  };

  useLayoutEffect(() => {
    const input = inputRef.current;
    if (!opened && input) input.scrollLeft = input.scrollWidth;
  }, [opened, value, separator]);

  const refusalId = `${id}-pick-refusal`;

  return (
    <div className="form__field folder-field" ref={fieldRef}>
      <label htmlFor={id} className="form__label">
        {label}
      </label>
      <div className="folder-field__row">
        <div
          ref={boxRef}
          className={`folder-field__box${problem ? " is-problem" : ""}${unusable ? " is-disabled" : ""}`}
          onPointerDown={handleBoxPointerDown}
        >
          <input
            ref={inputRef}
            id={id}
            className="folder-field__input"
            type="text"
            role="combobox"
            aria-expanded={opened !== null}
            aria-controls={folderListId(id)}
            aria-autocomplete="list"
            aria-activedescendant={
              opened && list.activeRow ? folderOptionId(id, opened.active) : undefined
            }
            autoComplete="off"
            spellCheck={false}
            disabled={unusable}
            value={opened ? opened.query : folderLabel(value, separator)}
            placeholder={opened ? "フォルダ名で絞り込む" : undefined}
            onClick={list.open}
            onKeyDown={list.handleKeyDown}
            onChange={(e) => list.search(e.target.value)}
          />
          <ChevronDown className="folder-field__icon" size={18} aria-hidden="true" />
        </div>
        {onPick && (
          <Button
            ref={pickRef}
            size="md"
            busy={isPicking}
            disabled={unusable}
            aria-describedby={refusal ? refusalId : undefined}
            onClick={handlePick}
          >
            <FolderOpen size={13} aria-hidden="true" />
            選択…
          </Button>
        )}
      </div>
      {opened && (
        <FolderMenu
          fieldId={id}
          label={label}
          boxRef={boxRef}
          minWidth={opened.minWidth}
          sections={loading && folders.length === 0 ? LOADING_SECTIONS : list.sections}
          value={value}
          active={opened.active}
          separator={separator}
          onPoint={list.point}
          onChoose={choose}
          onClose={list.close}
        />
      )}
      {problem && (
        <p className="folder-field__problem" role="alert">
          {problem}
        </p>
      )}
      {refusal && (
        <p id={refusalId} className="folder-field__problem" role="alert">
          {refusal}
        </p>
      )}
    </div>
  );
}

export default FolderField;
