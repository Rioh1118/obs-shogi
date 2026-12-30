import { useEffect, useLayoutEffect, useRef, type MouseEvent } from "react";
import type { RowComponentProps } from "react-window";
import type { PositionHit } from "@/entities/search";
import type { Continuation } from "@/features/position-search/model/useContinuation";
import PositionSearchContinuation from "@/features/position-search/ui/PositionSearchContinuation";
import { getBaseName, getParentPath, toRelPath } from "@/shared/lib/path";
import { mayTakeFocus } from "@/shared/ui/side-panel/focusInPanel";
import SoftBreakText from "@/shared/ui/SoftBreakText";
import "@/features/position-search/ui/PositionHitItem.scss";

/** 全部の行に共通の値 */
export type HitRowProps = {
  hits: PositionHit[];
  activeIndex: number;
  /** 盤に表示している棋譜のパス */
  loadedAbsPath: string | null;
  rootDir: string | null;
  resolveAbsPath: (hit: PositionHit) => string | null;
  /** 選択しているヒットの続きの指し手 */
  continuation: Continuation;
  onSelect: (index: number) => void;
  onAccept: (hit: PositionHit) => void;
};

function folderOf(relPath: string): string {
  const folder = getParentPath(relPath);
  return folder === "." ? "ワークスペースの直下" : folder;
}

function handFocusToListbox(row: HTMLElement) {
  if (document.activeElement !== row) return;
  row.closest<HTMLElement>('[role="listbox"]')?.focus({ preventScroll: true });
}

/** 選択している行にフォーカスを移動する。パネルの外にフォーカスがある場合は、移動しない。行の選択が外れた時点と、行が DOM からなくなる時点で、一覧に移動する。 */
function useActiveRowFocus(isActive: boolean) {
  const ref = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const row = ref.current;
    if (!isActive || !row) return;
    if (document.activeElement !== row && mayTakeFocus(row)) row.focus({ preventScroll: true });

    return () => handFocusToListbox(row);
  }, [isActive]);

  useLayoutEffect(() => {
    const row = ref.current;
    return () => {
      if (row) handFocusToListbox(row);
    };
  }, []);

  return ref;
}

export function PositionHitItem({
  index,
  style,
  ariaAttributes,
  hits,
  activeIndex,
  loadedAbsPath,
  rootDir,
  resolveAbsPath,
  continuation,
  onSelect,
  onAccept,
}: RowComponentProps<HitRowProps>) {
  const hit = hits[index];
  const { tesuu, forkPointers } = hit.cursor;
  const isActive = index === activeIndex;

  const absPath = resolveAbsPath(hit);
  const relPath = absPath && toRelPath(absPath, rootDir);
  const isLoaded = !!absPath && absPath === loadedAbsPath;

  const ref = useActiveRowFocus(isActive);

  // ブラウザの `dblclick` は、2回のクリックが同じ要素であることだけを条件にする。一覧はスクロールの後に要素を別の行で再利用するので、使用しない。
  const handleClick = (e: MouseEvent) => {
    if (!isActive) onSelect(index);
    else if (e.detail >= 2) onAccept(hit);
  };

  return (
    <button
      ref={ref}
      type="button"
      // react-window の `ariaAttributes.role` は `listitem` である。`listbox` の子は `option` なので、`role` は使用しない。
      role="option"
      aria-selected={isActive}
      aria-posinset={ariaAttributes["aria-posinset"]}
      aria-setsize={ariaAttributes["aria-setsize"]}
      tabIndex={isActive ? 0 : -1}
      className={["pos-hit", isActive ? "pos-hit--active" : ""].join(" ")}
      style={style}
      onClick={handleClick}
    >
      <span className="pos-hit__file">
        {relPath ? getBaseName(relPath) : "場所が分からない棋譜"}
      </span>
      <span className="pos-hit__meta">
        {tesuu}手目{forkPointers.length > 0 && `、変化${forkPointers.length}`}
      </span>

      {relPath && (
        <span className="pos-hit__place">
          {isLoaded && <span className="pos-hit__open">開いています</span>}
          <SoftBreakText text={folderOf(relPath)} />
        </span>
      )}
      {isActive && (
        <span className="pos-hit__next">
          <PositionSearchContinuation continuation={continuation} />
        </span>
      )}
    </button>
  );
}
