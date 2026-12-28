import { useEffect, useRef, type PointerEvent } from "react";
import { stemLength } from "@/shared/lib/path";
import {
  hideNameTooltipFor,
  hideNameTooltipSoon,
  showNameTooltip,
} from "@/widgets/file-tree/ui/nameTooltipControl";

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

  useEffect(() => {
    const anchor = nameRef.current;
    const row = anchor?.closest<HTMLElement>("[tabindex]");
    if (!anchor || !row) return;
    const show = () => {
      if (row.matches(":focus-visible")) showTooltip("focus");
    };
    const hide = () => hideNameTooltipFor(anchor);
    row.addEventListener("focus", show);
    row.addEventListener("blur", hide);
    return () => {
      row.removeEventListener("focus", show);
      row.removeEventListener("blur", hide);
    };
  });

  useEffect(() => {
    const anchor = nameRef.current;
    return () => {
      if (anchor) hideNameTooltipFor(anchor);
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
