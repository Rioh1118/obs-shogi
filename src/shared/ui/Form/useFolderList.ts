import { useState, type KeyboardEvent, type RefObject } from "react";
import { isImeComposing, isUnmodified } from "@/shared/lib/keyEvent";
import {
  folderSections,
  recentFolders,
  type FolderChoice,
  type Separator,
} from "@/shared/ui/Form/folderRows";

const PAGE_ROWS = 10;

const ROW_STEPS: Record<string, number> = {
  ArrowDown: 1,
  ArrowUp: -1,
  PageDown: PAGE_ROWS,
  PageUp: -PAGE_ROWS,
};

const OPEN_KEYS = ["Enter", " ", "ArrowDown"];

function typesText(e: KeyboardEvent<HTMLInputElement>): boolean {
  if (isImeComposing(e.nativeEvent)) return true;
  return e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey;
}

type OpenedList = {
  query: string;
  /** 候補にしている行。最初の見出しの行から数えた番号である */
  active: number;
  /** 開いた時点の、入力欄の幅（px） */
  minWidth: number;
};

type Options = {
  boxRef: RefObject<HTMLElement | null>;
  value: string;
  folders: readonly FolderChoice[];
  recent: readonly string[];
  separator: Separator;
  /** 真の場合は、開かない */
  unusable: boolean;
  onChoose: (value: string) => void;
};

/** フォルダの一覧の開閉、絞り込み、候補の行と、入力欄のキーの処理。値の決定は `onChoose` で通知する。 */
export function useFolderList({
  boxRef,
  value,
  folders,
  recent,
  separator,
  unusable,
  onChoose,
}: Options) {
  const [opened, setOpened] = useState<OpenedList | null>(null);

  const recentRows = recentFolders(folders, recent);
  const sections = opened ? folderSections(folders, recentRows, opened.query, separator) : [];
  const rows = sections.flatMap((section) => section.rows);
  const activeRow = opened ? rows[opened.active] : undefined;

  const openAt = (query: string, active: number) =>
    setOpened({ query, active, minWidth: boxRef.current?.offsetWidth ?? 0 });

  const open = () => {
    if (opened || unusable) return;
    const current = folders.findIndex((folder) => folder.value === value);
    openAt("", recentRows.length > 0 ? 0 : Math.max(current, 0));
  };
  const close = () => setOpened(null);

  const search = (query: string) => {
    if (opened) setOpened({ ...opened, query, active: 0 });
    else if (!unusable) openAt(query, 0);
  };

  const point = (active: number) =>
    setOpened((prev) => (prev && prev.active !== active ? { ...prev, active } : prev));

  const handleClosedKey = (e: KeyboardEvent<HTMLInputElement>) => {
    if (!isImeComposing(e.nativeEvent) && isUnmodified(e) && OPEN_KEYS.includes(e.key)) {
      e.preventDefault();
      open();
      return;
    }
    if (!typesText(e)) return;
    e.currentTarget.select();
    search("");
  };

  const handleOpenedKey = (e: KeyboardEvent<HTMLInputElement>, { active }: OpenedList) => {
    if (isImeComposing(e.nativeEvent)) return;
    if (e.key === "Tab") {
      close();
      return;
    }
    if (!isUnmodified(e)) return;

    const step = ROW_STEPS[e.key];
    if (step !== undefined) {
      e.preventDefault();
      if (rows.length > 0) point(Math.max(Math.min(active + step, rows.length - 1), 0));
    } else if (e.key === "Enter") {
      e.preventDefault();
      if (activeRow) onChoose(activeRow.value);
    } else if (e.key === "Escape") {
      e.preventDefault();
      close();
    }
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (opened) handleOpenedKey(e, opened);
    else handleClosedKey(e);
  };

  return { opened, sections, activeRow, open, close, search, point, handleKeyDown };
}
