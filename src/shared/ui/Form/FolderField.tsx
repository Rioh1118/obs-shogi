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

/** 一覧に出すフォルダ。`value` はワークスペースからの相対パス（区切りは `/`、ワークスペース自身は空文字） */
export type FolderChoice = {
  value: string;
  /** 行の右に添える短い説明（記録先のまだ無い `対局` の「最初の対局で作成します」） */
  note?: string;
};

/** 「選択…」の流れの結末。呼び出し側が OS のフォルダ選択を開き、ツリーと照らして返す */
export type FolderPickOutcome =
  /** 取り消した、またはワークスペースが替わって結果に意味が無くなった。何も変えない */
  | { kind: "cancelled" }
  /** 一覧にあるフォルダに当たった。値はワークスペースからの相対パス */
  | { kind: "chosen"; value: string }
  /** 値を変えずに、欄の下の2段目で断る */
  | { kind: "refused"; message: string };

type FolderFieldProps = {
  label: string;
  id: string;
  /** 選んでいるフォルダ。一覧に無くても（消えた）そのまま見せる */
  value: string;
  /** ツリーのフォルダを木の並びで。ワークスペース自身を含む */
  folders: readonly FolderChoice[];
  /** 開いた直後の一覧の先頭に出す、最近使った場所の値（新しい順）。`folders` に無い値は出さない */
  recent?: readonly string[];
  /** 見せる区切りの字。ワークスペースのパスに合わせる */
  separator: "/" | "\\";
  onChange: (value: string) => void;
  /** ツリーをまだ読み終えていない */
  loading?: boolean;
  disabled?: boolean;
  /** 値の状態の断り（フォルダが消えた、ワークスペースが無い）。欄の下の1段目に出す */
  problem?: string | null;
  /**
   * 「選択…」を押した時の流れ。今の値を受け取り、結末を返す。渡さなければボタンを出さない。
   * 結末が届く前に値が変わる・欄が押せなくなる・欄が消えると、届いた結末は捨てる
   */
  onPick?: (value: string) => Promise<FolderPickOutcome>;
};

/** PageUp・PageDown で動かす行の数 */
const PAGE_ROWS = 10;

type Row = { value: string; note?: string; text: string; ranges: readonly MatchRange[] };

/** 一覧の1つの見出しと、その下の行 */
type Section = { key: string; heading: string; rows: Row[] };

/** 最近使った場所として先頭に出す本数 */
const MAX_RECENT_ROWS = 5;

/** 打った文字で残る行。打っていなければ全部 */
function rowsFor(folders: readonly FolderChoice[], query: string, separator: "/" | "\\"): Row[] {
  const rows: Row[] = [];
  for (const folder of folders) {
    const text = folderLabel(folder.value, separator);
    const ranges = matchFolder(query, text);
    if (ranges !== null) rows.push({ ...folder, text, ranges });
  }
  return rows;
}

/** 最近使った場所のうち、一覧にあるものを先頭から `MAX_RECENT_ROWS` 件。重なりは除く */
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

/**
 * 開いている一覧の見出しと行。打っていなければ「最近使った場所」と「すべてのフォルダ」、
 * 打っていれば当たったものだけを1つの見出しで
 */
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

/** 最後の名前の始まり。ワークスペース自身（区切りの字1つ）は全体を名前として描く */
function nameStartOf(text: string, separator: string): number {
  return text.length <= 1 ? 0 : text.lastIndexOf(separator) + 1;
}

/** 文字を打って欄を開くキーか。打った字をそのまま絞り込みに使う */
function typesText(e: KeyboardEvent<HTMLInputElement>): boolean {
  if (isImeComposing(e.nativeEvent)) return true;
  return e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey;
}

/**
 * ワークスペースの中のフォルダを1つ選ぶ欄（デザインシステムの `folder-field.md`）。
 *
 * 打てる欄（WAI-ARIA の Combobox）で、打った語で一覧を絞り込む。
 * **Tab と外を押すでは値を決めない。** キーで動かしただけの行へ書き先が変わると、
 * 選んだつもりの無い場所へ書くことになる（仕様 `save-folder.md` の「選び方」）。
 */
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
  // 「選択…」の結末が届いた時に、待つ間の値と押せるかを見るための最新の値
  const pickSeqRef = useRef(0);
  const latestRef = useRef({ value, disabled });
  latestRef.current = { value, disabled };
  const mountedRef = useRef(true);

  // ワークスペースが無ければ選べるものが無い。断りは呼び出し側の `problem` が出す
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
    // 選びかけの行は、最近使った場所があればその先頭、無ければ今の値の行
    const current = folders.findIndex((folder) => folder.value === value);
    setActive(fromText || recentRows.length > 0 || current < 0 ? 0 : current);
    setIsOpen(true);
  };

  const close = () => {
    setIsOpen(false);
    setQuery("");
  };

  const choose = (next: string) => {
    // 待っている「選択…」の結末は捨て、前の断りも消す（値が決まったので）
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
      // OS の画面が開けなかった（Linux のポータルの失敗など）。待ちを解かないと、閉じ直すまで押せなくなる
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
        // 見せている値を全部選んでおけば、打った字（変換中の字も）が値と置き換わる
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
        // フォームを送らない。当たりが無ければ何も決めない
        e.preventDefault();
        if (activeRow) choose(activeRow.value);
        break;
      case "Escape":
        // モーダルへ届かせない（`Modal` は降ろされた Escape を見ない）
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

  // 欄の余白と右の矢印を押しても、欄に焦点を置いて開け閉めする。欄そのものは `onClick` が開く
  const handleBoxPointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (unusable || e.target === inputRef.current) return;
    e.preventDefault();
    inputRef.current?.focus();
    if (isOpen) close();
    else open(false);
  };

  // 待つ間に送信が始まったら（押せなくなったら）、その「選択…」の結末は捨てる。送信が失敗して押せるように戻っても拾わない
  useEffect(() => {
    if (disabled) pickSeqRef.current += 1;
  }, [disabled]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  // 外を押したら決めずに閉じる。pointerdown で聞く理由は `noDocumentMousedown.test.ts`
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

  // 一覧の置き方は `Select` と同じ（下に開き、入らなければ余地の大きい方）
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

  // キーで動かした行を一覧の見える所へ
  useEffect(() => {
    if (!isOpen) return;
    document.getElementById(`${id}-opt-${active}`)?.scrollIntoView({ block: "nearest" });
  }, [isOpen, active, id]);

  // 閉じている欄で長い場所は、最後の名前が見えるよう末尾へ送る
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
          // 欄と同じ行に並ぶので、欄と同じ高さの md。主ボタン「作成」と競わせないので neutral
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
          // 押しても欄から焦点を外さない
          onPointerDown={(e) => e.preventDefault()}
        >
          <div className="folder-field__list" role="listbox" id={listId} aria-label={label}>
            {sectionsShown.map((section, at) => {
              // 行の番号は一覧全体で通す。見出しは数えない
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

/** 一覧の1行。親の部分を薄く、最後の名前を濃く、当たった字を太く描く */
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
