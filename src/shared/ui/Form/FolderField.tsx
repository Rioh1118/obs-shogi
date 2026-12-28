import { ChevronDown, FolderOpen } from "lucide-react";
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ChangeEvent,
  type CSSProperties,
  type KeyboardEvent,
  type PointerEvent as ReactPointerEvent,
} from "react";
import { folderLabel, labelParts, matchFolder, type MatchRange } from "@/shared/lib/folderMatch";
import { isImeComposing, isUnmodified } from "@/shared/lib/keyEvent";
import {
  placeDropDown,
  unclampedHeightOf,
  verticalBoundsOfFixedAncestor,
  type DropDownPlacement,
} from "@/shared/lib/popoverPlacement";
import Button from "@/shared/ui/Button/Button";
import { pickFailedMessage } from "@/shared/ui/Form/folderFieldText";
import "@/shared/ui/Form/FolderField.scss";

/** 一覧に表示するフォルダ。`value` は、ワークスペースからの、`/` で区切った相対パスで、ワークスペースのフォルダは空文字列 */
export type FolderChoice = {
  value: string;
  /** 行の右に表示する説明 */
  note?: string;
};

/** OS のダイアログで選択した結果。`cancelled` は値を変更しない。`refused` は値を変更しないで、`message` を表示する */
export type FolderPickOutcome =
  { kind: "cancelled" } | { kind: "chosen"; value: string } | { kind: "refused"; message: string };

type FolderFieldProps = {
  label: string;
  id: string;
  value: string;
  folders: readonly FolderChoice[];
  /** 最近使った場所。新しい順である。`folders` にない値は表示しない */
  recent?: readonly string[];
  separator: "/" | "\\";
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

const PAGE_ROWS = 10;

type Row = { value: string; note?: string; text: string; ranges: readonly MatchRange[] };

type Section = { key: string; heading: string; rows: Row[] };

const MAX_RECENT_ROWS = 5;

function rowsFor(folders: readonly FolderChoice[], query: string, separator: "/" | "\\"): Row[] {
  const rows: Row[] = [];
  for (const folder of folders) {
    const text = folderLabel(folder.value, separator);
    const ranges = matchFolder(query, text);
    if (ranges !== null) rows.push({ ...folder, text, ranges });
  }
  return rows;
}

function recentFolders(
  folders: readonly FolderChoice[],
  recent: readonly string[],
): FolderChoice[] {
  const byValue = new Map(folders.map((folder) => [folder.value, folder]));
  const shown = new Set<string>();
  const picked: FolderChoice[] = [];
  for (const value of recent) {
    const folder = byValue.get(value);
    if (!folder || shown.has(value)) continue;
    shown.add(value);
    picked.push(folder);
    if (picked.length === MAX_RECENT_ROWS) break;
  }
  return picked;
}

function sectionsFor(
  folders: readonly FolderChoice[],
  recent: readonly FolderChoice[],
  query: string,
  separator: "/" | "\\",
): Section[] {
  if (query.trim().length > 0) {
    const rows = rowsFor(folders, query, separator);
    const heading = rows.length === 0 ? "当たるフォルダはありません" : `${rows.length} 件`;
    return [{ key: "hits", heading, rows }];
  }
  const all = {
    key: "all",
    heading: `すべてのフォルダ（${folders.length}）`,
    rows: rowsFor(folders, "", separator),
  };
  if (recent.length === 0) return [all];
  return [{ key: "recent", heading: "最近使った場所", rows: rowsFor(recent, "", separator) }, all];
}

function nameStartOf(text: string, separator: string): number {
  return text.length <= 1 ? 0 : text.lastIndexOf(separator) + 1;
}

function typesText(e: KeyboardEvent<HTMLInputElement>): boolean {
  if (isImeComposing(e.nativeEvent)) return true;
  return e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey;
}

function FolderField({
  label,
  id,
  value,
  folders,
  separator,
  onChange,
  recent = [],
  loading = false,
  disabled = false,
  problem = null,
  onPick,
}: FolderFieldProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const [menuAt, setMenuAt] = useState<DropDownPlacement | null>(null);
  const [widthAtOpen, setWidthAtOpen] = useState(0);
  const wrapRef = useRef<HTMLDivElement>(null);
  const boxRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const pickRef = useRef<HTMLButtonElement>(null);
  const [picking, setPicking] = useState(false);
  const [pickRefusal, setPickRefusal] = useState<string | null>(null);
  const pickSeqRef = useRef(0);
  const latestRef = useRef({ value, disabled });
  latestRef.current = { value, disabled };
  const mountedRef = useRef(true);

  const unusable = disabled || (!loading && folders.length === 0);
  const listId = `${id}-list`;
  const recentRows = recentFolders(folders, recent);
  const sections = isOpen ? sectionsFor(folders, recentRows, query, separator) : [];
  const rows = sections.flatMap((section) => section.rows);
  const activeRow = rows[active];

  const open = (fromText: boolean) => {
    if (isOpen || unusable) return;
    setWidthAtOpen(boxRef.current?.offsetWidth ?? 0);
    setQuery("");
    const current = folders.findIndex((folder) => folder.value === value);
    setActive(fromText || recentRows.length > 0 || current < 0 ? 0 : current);
    setIsOpen(true);
  };

  const close = () => {
    setIsOpen(false);
    setQuery("");
  };

  const choose = (next: string) => {
    pickSeqRef.current += 1;
    setPickRefusal(null);
    onChange(next);
    close();
  };

  const handlePick = async () => {
    if (!onPick || picking || unusable) return;
    close();
    setPickRefusal(null);
    const seq = ++pickSeqRef.current;
    const startValue = value;
    setPicking(true);
    let outcome: FolderPickOutcome;
    try {
      outcome = await onPick(startValue);
    } catch (error) {
      outcome = { kind: "refused", message: pickFailedMessage(label, String(error)) };
    }
    if (!mountedRef.current) return;
    const latest = latestRef.current;
    setPicking(false);
    if (seq !== pickSeqRef.current || latest.value !== startValue || latest.disabled) return;
    if (outcome.kind === "chosen") onChange(outcome.value);
    if (outcome.kind === "refused") setPickRefusal(outcome.message);
    pickRef.current?.focus();
  };

  const moveTo = (next: number) => {
    if (rows.length === 0) return;
    setActive(Math.min(Math.max(next, 0), rows.length - 1));
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (!isOpen) {
      if (
        !isImeComposing(e.nativeEvent) &&
        isUnmodified(e) &&
        (e.key === "Enter" || e.key === " " || e.key === "ArrowDown")
      ) {
        e.preventDefault();
        open(false);
        return;
      }
      if (typesText(e)) {
        e.currentTarget.select();
        open(true);
      }
      return;
    }

    if (isImeComposing(e.nativeEvent)) return;
    if (e.key === "Tab") {
      close();
      return;
    }
    if (!isUnmodified(e)) return;
    switch (e.key) {
      case "ArrowDown":
        e.preventDefault();
        moveTo(active + 1);
        break;
      case "ArrowUp":
        e.preventDefault();
        moveTo(active - 1);
        break;
      case "PageDown":
        e.preventDefault();
        moveTo(active + PAGE_ROWS);
        break;
      case "PageUp":
        e.preventDefault();
        moveTo(active - PAGE_ROWS);
        break;
      case "Enter":
        e.preventDefault();
        if (activeRow) choose(activeRow.value);
        break;
      case "Escape":
        e.preventDefault();
        close();
        break;
    }
  };

  const handleChange = (e: ChangeEvent<HTMLInputElement>) => {
    if (!isOpen) open(true);
    setQuery(e.target.value);
    setActive(0);
  };

  const handleBoxPointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (unusable || e.target === inputRef.current) return;
    e.preventDefault();
    inputRef.current?.focus();
    if (isOpen) close();
    else open(false);
  };

  useEffect(() => {
    if (disabled) pickSeqRef.current += 1;
  }, [disabled]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    if (!isOpen) return;
    const closeOutside = (event: PointerEvent) => {
      const target = event.target as Node;
      if (wrapRef.current?.contains(target) || menuRef.current?.contains(target)) return;
      close();
    };
    document.addEventListener("pointerdown", closeOutside);
    return () => document.removeEventListener("pointerdown", closeOutside);
  }, [isOpen]);

  useLayoutEffect(() => {
    if (!isOpen) return;
    const place = () => {
      const box = boxRef.current;
      const menu = menuRef.current;
      if (!box || !menu) return;
      setMenuAt(
        placeDropDown(
          box.getBoundingClientRect(),
          { width: menu.offsetWidth, height: unclampedHeightOf(menu) },
          { width: window.innerWidth, height: window.innerHeight },
          verticalBoundsOfFixedAncestor(box),
        ),
      );
    };
    const placeOnOuterScroll = (event: Event) => {
      if (menuRef.current?.contains(event.target as Node)) return;
      place();
    };
    const blockOuterWheel = (event: WheelEvent) => {
      if (menuRef.current?.contains(event.target as Node)) return;
      event.preventDefault();
    };
    const closeOnResize = () => close();

    place();
    window.addEventListener("resize", closeOnResize);
    window.addEventListener("scroll", placeOnOuterScroll, true);
    window.addEventListener("wheel", blockOuterWheel, { capture: true, passive: false });
    return () => {
      window.removeEventListener("resize", closeOnResize);
      window.removeEventListener("scroll", placeOnOuterScroll, true);
      window.removeEventListener("wheel", blockOuterWheel, { capture: true });
    };
  }, [isOpen, rows.length]);

  useEffect(() => {
    if (!isOpen) return;
    document.getElementById(`${id}-opt-${active}`)?.scrollIntoView({ block: "nearest" });
  }, [isOpen, active, id]);

  useLayoutEffect(() => {
    const input = inputRef.current;
    if (!isOpen && input) input.scrollLeft = input.scrollWidth;
  }, [isOpen, value, separator]);

  const menuStyle: CSSProperties = menuAt
    ? { top: menuAt.top, left: menuAt.left, maxHeight: menuAt.maxHeight, minWidth: widthAtOpen }
    : { top: 0, left: 0, minWidth: widthAtOpen, visibility: "hidden" };

  const sectionsShown: Section[] =
    loading && folders.length === 0
      ? [{ key: "loading", heading: "フォルダを読み込んでいます", rows: [] }]
      : sections;

  return (
    <div className="form__field folder-field" ref={wrapRef}>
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
            aria-expanded={isOpen}
            aria-controls={listId}
            aria-autocomplete="list"
            aria-activedescendant={isOpen && activeRow ? `${id}-opt-${active}` : undefined}
            autoComplete="off"
            spellCheck={false}
            disabled={unusable}
            value={isOpen ? query : folderLabel(value, separator)}
            placeholder={isOpen ? "フォルダ名で絞り込む" : undefined}
            onClick={() => open(false)}
            onKeyDown={handleKeyDown}
            onChange={handleChange}
          />
          <ChevronDown className="folder-field__icon" size={18} aria-hidden="true" />
        </div>
        {onPick && (
          <Button
            ref={pickRef}
            size="md"
            busy={picking}
            disabled={unusable}
            aria-describedby={pickRefusal ? `${id}-pick-refusal` : undefined}
            onClick={() => void handlePick()}
          >
            <FolderOpen size={13} aria-hidden="true" />
            選択…
          </Button>
        )}
      </div>
      {isOpen && (
        <div
          ref={menuRef}
          className="folder-field__menu"
          style={menuStyle}
          onPointerDown={(e) => e.preventDefault()}
        >
          <div className="folder-field__list" role="listbox" id={listId} aria-label={label}>
            {sectionsShown.map((section, at) => {
              const first = sectionsShown
                .slice(0, at)
                .reduce((count, before) => count + before.rows.length, 0);
              return (
                <div
                  key={section.key}
                  role="group"
                  aria-labelledby={`${id}-${section.key}`}
                  className="folder-field__group"
                >
                  <p
                    id={`${id}-${section.key}`}
                    className="folder-field__heading"
                    role="presentation"
                  >
                    {section.heading}
                  </p>
                  {section.rows.map((row, offset) => (
                    <FolderOption
                      key={row.value}
                      id={`${id}-opt-${first + offset}`}
                      row={row}
                      selected={row.value === value}
                      active={first + offset === active}
                      separator={separator}
                      onPoint={() => setActive(first + offset)}
                      onChoose={() => choose(row.value)}
                    />
                  ))}
                </div>
              );
            })}
          </div>
          <p className="folder-field__hint">打つと絞り込む。↑↓ で動き、Enter で決める</p>
        </div>
      )}
      {problem && (
        <p className="folder-field__problem" role="alert">
          {problem}
        </p>
      )}
      {pickRefusal && (
        <p id={`${id}-pick-refusal`} className="folder-field__problem" role="alert">
          {pickRefusal}
        </p>
      )}
    </div>
  );
}

type FolderOptionProps = {
  id: string;
  row: Row;
  selected: boolean;
  active: boolean;
  separator: "/" | "\\";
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

export default FolderField;
