import { useEffect, useLayoutEffect, useRef, type MouseEvent } from "react";
import type { RowComponentProps } from "react-window";
import type { PositionHit } from "@/entities/search";
import { getBaseName, toRelPath } from "@/shared/lib/path";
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
  onSelect: (index: number) => void;
  onAccept: (hit: PositionHit) => void;
};

const listboxOf = (row: HTMLElement) => row.closest<HTMLElement>('[role="listbox"]');

/** 選択している行にフォーカスを移動する。行の選択が外れた時点と、行が DOM からなくなる時点で、一覧に移動する。 */
function useActiveRowFocus(isActive: boolean) {
  const ref = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const row = ref.current;
    if (!isActive || !row) return;
    if (document.activeElement !== row) row.focus({ preventScroll: true });

    return () => {
      if (document.activeElement === row) listboxOf(row)?.focus({ preventScroll: true });
    };
  }, [isActive]);

  // `useEffect` のクリーンアップは、行が DOM からなくなった後に実行されるので、フォーカスは既に失われている。
  useLayoutEffect(() => {
    const row = ref.current;
    return () => {
      if (row && document.activeElement === row) listboxOf(row)?.focus({ preventScroll: true });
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
  onSelect,
  onAccept,
}: RowComponentProps<HitRowProps>) {
  const hit = hits[index];
  const { tesuu, forkPointers } = hit.cursor;
  const isActive = index === activeIndex;

  const absPath = resolveAbsPath(hit);
  const relPath = absPath ? toRelPath(absPath, rootDir) : "path unknown";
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
      <span className="pos-hit__file">{getBaseName(relPath)}</span>
      <span className="pos-hit__meta">
        {tesuu}手目{forkPointers.length > 0 && ` / 分岐 ${forkPointers.length}`}
      </span>

      <span className="pos-hit__path">
        <SoftBreakText text={relPath} />
      </span>
      <span className={["pos-hit__badge", isLoaded ? "is-same" : "is-switch"].join(" ")}>
        {isLoaded ? "同一" : "切替"}
      </span>
    </button>
  );
}
