import { useEffect, useRef, type RefObject } from "react";
import { labelParts } from "@/shared/lib/folderMatch";
import { folderListId, folderOptionId } from "@/shared/ui/Form/folderListIds";
import type { FolderRow, FolderSection, Separator } from "@/shared/ui/Form/folderRows";
import { useDropDownPlacement } from "@/shared/ui/popover/useDropDownPlacement";

function nameStartOf(text: string, separator: Separator): number {
  return text.length <= 1 ? 0 : text.lastIndexOf(separator) + 1;
}

type FolderOptionProps = {
  id: string;
  row: FolderRow;
  selected: boolean;
  active: boolean;
  separator: Separator;
  onPoint: () => void;
  onChoose: () => void;
};

function FolderOption({
  id,
  row,
  selected,
  active,
  separator,
  onPoint,
  onChoose,
}: FolderOptionProps) {
  return (
    <div
      id={id}
      role="option"
      aria-selected={selected}
      className={`folder-field__option${selected ? " is-selected" : ""}${active ? " is-active" : ""}`}
      onPointerMove={onPoint}
      onClick={onChoose}
    >
      <span className="folder-field__path">
        {labelParts(row.text, nameStartOf(row.text, separator), row.ranges).map((part, at) => (
          <span
            key={at}
            className={`${part.parent ? "folder-field__parent" : ""}${part.hit ? " folder-field__hit" : ""}`}
          >
            {part.text}
          </span>
        ))}
      </span>
      {row.note && <span className="folder-field__note">{row.note}</span>}
    </div>
  );
}

type Props = {
  /** 入力欄の `id`。一覧と行の `id` の先頭に使用する */
  fieldId: string;
  label: string;
  boxRef: RefObject<HTMLElement | null>;
  minWidth: number;
  sections: readonly FolderSection[];
  /** 選択している値 */
  value: string;
  /** 候補にしている行。最初の見出しの行から数えた番号である */
  active: number;
  separator: Separator;
  onPoint: (at: number) => void;
  onChoose: (value: string) => void;
  onClose: () => void;
};

/** フォルダの一覧。開いている間だけマウントする。フォーカスは入力欄に残す。 */
export function FolderMenu({
  fieldId,
  label,
  boxRef,
  minWidth,
  sections,
  value,
  active,
  separator,
  onPoint,
  onChoose,
  onClose,
}: Props) {
  const menuRef = useRef<HTMLDivElement>(null);
  const { style, isPlaced } = useDropDownPlacement(boxRef, menuRef, onClose);

  useEffect(() => {
    if (!isPlaced) return;
    document.getElementById(folderOptionId(fieldId, active))?.scrollIntoView({ block: "nearest" });
  }, [isPlaced, fieldId, active]);

  const firstRowOf = (section: FolderSection) =>
    sections
      .slice(0, sections.indexOf(section))
      .reduce((count, before) => count + before.rows.length, 0);

  return (
    <div
      ref={menuRef}
      className="folder-field__menu"
      style={{ ...style, minWidth }}
      onPointerDown={(e) => e.preventDefault()}
    >
      <div
        className="folder-field__list"
        role="listbox"
        id={folderListId(fieldId)}
        aria-label={label}
      >
        {sections.map((section) => {
          const headingId = `${fieldId}-${section.key}`;
          const first = firstRowOf(section);
          return (
            <div
              key={section.key}
              role="group"
              aria-labelledby={headingId}
              className="folder-field__group"
            >
              <p id={headingId} className="folder-field__heading" role="presentation">
                {section.heading}
              </p>
              {section.rows.map((row, offset) => (
                <FolderOption
                  key={row.value}
                  id={folderOptionId(fieldId, first + offset)}
                  row={row}
                  selected={row.value === value}
                  active={first + offset === active}
                  separator={separator}
                  onPoint={() => onPoint(first + offset)}
                  onChoose={() => onChoose(row.value)}
                />
              ))}
            </div>
          );
        })}
      </div>
      <p className="folder-field__hint">打つと絞り込む。↑↓ で動き、Enter で決める</p>
    </div>
  );
}
