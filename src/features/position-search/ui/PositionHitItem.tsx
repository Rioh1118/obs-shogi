import { memo, useEffect, useRef, type CSSProperties } from "react";
import SoftBreakText from "@/shared/ui/SoftBreakText";
import "@/features/position-search/ui/PositionHitItem.scss";

type Props = {
  relPath: string;
  fileName: string;
  isSameFile: boolean;

  tesuu: number;
  forks: number;

  isActive: boolean;

  posInSet: number;
  setSize: number;

  style: CSSProperties;

  onSelect: () => void;
  onAccept: () => void;
};

function PositionHitItemBase({
  relPath,
  fileName,
  isSameFile,
  tesuu,
  forks,
  isActive,
  posInSet,
  setSize,
  style,
  onSelect,
  onAccept,
}: Props) {
  const ref = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    const el = ref.current;
    if (!isActive || !el) return;

    const listbox = el.closest<HTMLElement>('[role="listbox"]');
    if (document.activeElement !== el) el.focus({ preventScroll: true });

    return () => {
      if (document.activeElement !== el) return;
      listbox?.focus({ preventScroll: true });
    };
  }, [isActive]);

  return (
    <button
      ref={ref}
      type="button"
      role="option"
      aria-selected={isActive}
      aria-posinset={posInSet}
      aria-setsize={setSize}
      tabIndex={isActive ? 0 : -1}
      className={["pos-hit", isActive ? "pos-hit--active" : ""].join(" ")}
      style={style}
      // ブラウザの `dblclick` は、2回のクリックが同じ要素であることだけを条件にする。一覧はスクロールの後に要素を別の行で再利用するので、使用しない。
      onClick={(e) => (e.detail >= 2 && isActive ? onAccept() : onSelect())}
    >
      <span className="pos-hit__file">{fileName}</span>
      <span className="pos-hit__meta">
        {tesuu}手目{forks > 0 ? ` / 分岐 ${forks}` : ""}
      </span>

      <span className="pos-hit__path">
        <SoftBreakText text={relPath} />
      </span>
      <span className={["pos-hit__badge", isSameFile ? "is-same" : "is-switch"].join(" ")}>
        {isSameFile ? "同一" : "切替"}
      </span>
    </button>
  );
}

export const PositionHitItem = memo(PositionHitItemBase);
