import { useEffect, useRef, type PointerEvent } from "react";
import { stemLength } from "@/shared/lib/path";
import {
  hideNameTooltipFor,
  hideNameTooltipSoon,
  showNameTooltip,
} from "@/widgets/file-tree/ui/nameTooltipControl";

type Props = {
  name: string;
  /** ファイルの名前か。拡張子を省かずに残し、薄くする */
  isFile?: boolean;
  className?: string;
  /** 行を掴んで動かしている。吹き出しを出さない */
  isDragging?: boolean;
};

/**
 * ツリーの行の名前。入りきらないときは拡張子の手前を省き、指すか行にフォーカスすると全文を吹き出しで出す。
 *
 * 拡張子まで省くと、同じ局面の `.kif` と `.csa` が同じ表示になる。
 */
function NodeName({ name, isFile = false, className = "", isDragging = false }: Props) {
  const nameRef = useRef<HTMLSpanElement | null>(null);
  const stemRef = useRef<HTMLSpanElement | null>(null);
  const cut = isFile ? stemLength(name) : name.length;

  // 入りきるかは拡張子の手前で見る。吹き出しの基準は拡張子まで含めた名前（拡張子の上も名前の上）
  const showTooltip = (by: "pointer" | "focus", at?: PointerEvent) => {
    const stem = stemRef.current;
    const anchor = nameRef.current;
    if (!stem || !anchor || isDragging) return;
    if (stem.scrollWidth <= stem.clientWidth + 1) return;
    showNameTooltip(anchor, name, by, at && { x: at.clientX, y: at.clientY });
  };

  // フォーカスを取るのは名前でなく行。行のフォーカスを、名前のポインタと同じく吹き出しの合図にする。
  // キーで来たときだけ出す。押して入ったフォーカスで出すと、ポインタが離れても出たまま残る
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
