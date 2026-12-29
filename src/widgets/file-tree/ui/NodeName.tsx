import { useEffect, useEffectEvent, useRef, type PointerEvent } from "react";
import { stemLength } from "@/shared/lib/path";
import {
  hideNameTooltipFor,
  hideNameTooltipSoon,
  showNameTooltip,
} from "@/widgets/file-tree/model/nameTooltip";

type Props = {
  name: string;
  isFile?: boolean;
  className?: string;
  isDragging?: boolean;
};

function NodeName({ name, isFile = false, className = "", isDragging = false }: Props) {
  const nameRef = useRef<HTMLSpanElement | null>(null);
  const stemRef = useRef<HTMLSpanElement | null>(null);
  const cut = isFile ? stemLength(name) : name.length;

  const showTooltip = (by: "pointer" | "focus", at?: PointerEvent) => {
    const stem = stemRef.current;
    const anchor = nameRef.current;
    if (!stem || !anchor || isDragging) return;
    if (stem.scrollWidth <= stem.clientWidth + 1) return;
    showNameTooltip(anchor, name, by, at && { x: at.clientX, y: at.clientY });
  };

  const onRowFocus = useEffectEvent((row: HTMLElement) => {
    if (row.matches(":focus-visible")) showTooltip("focus");
  });
  useEffect(() => {
    const anchor = nameRef.current;
    if (!anchor) return;
    const row = anchor.closest<HTMLElement>("[tabindex]");
    const show = () => row && onRowFocus(row);
    const hide = () => hideNameTooltipFor(anchor);
    row?.addEventListener("focus", show);
    row?.addEventListener("blur", hide);
    return () => {
      row?.removeEventListener("focus", show);
      row?.removeEventListener("blur", hide);
      hide();
    };
  }, []);

  return (
    <span
      ref={nameRef}
      className={`node-name ${className}`}
      onPointerEnter={(e) => showTooltip("pointer", e)}
      onPointerLeave={hideNameTooltipSoon}
    >
      <span ref={stemRef} className="node-name__stem">
        {name.slice(0, cut)}
      </span>
      {cut < name.length && <span className="node-name__ext">{name.slice(cut)}</span>}
    </span>
  );
}

export default NodeName;
