import type { Color, Kind } from "@/shared/lib/shogi/values";
import { useEffect, useRef, useState, type RefObject } from "react";
import PieceImage from "@/entities/position/ui/PieceImage";

type EditorGhostProps = {
  kind: Kind;
  color: Color;
};

// 祖先の要素に `filter`、`backdrop-filter`、`transform` があると、ブラウザは `position: fixed` の基準をその要素に変更する。`offsetParent` は固定配置の要素では `null` なので、実際の位置から基準を計算する。
function originOf(
  el: HTMLElement,
  cache: RefObject<{ x: number; y: number } | null>,
): { x: number; y: number } {
  if (cache.current) return cache.current;

  el.style.left = "0px";
  el.style.top = "0px";
  const rect = el.getBoundingClientRect();
  cache.current = { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
  return cache.current;
}

function EditorGhost({ kind, color }: EditorGhostProps) {
  const ref = useRef<HTMLDivElement>(null);
  const originRef = useRef<{ x: number; y: number } | null>(null);
  const [placed, setPlaced] = useState(false);

  useEffect(() => {
    const onMove = (event: MouseEvent) => {
      const el = ref.current;
      if (!el) return;

      const { x, y } = originOf(el, originRef);
      el.style.left = `${event.clientX - x}px`;
      el.style.top = `${event.clientY - y}px`;
      setPlaced(true);
    };

    window.addEventListener("mousemove", onMove);
    return () => window.removeEventListener("mousemove", onMove);
  }, []);

  return (
    <div
      ref={ref}
      className={`pos-editor__ghost${placed ? " pos-editor__ghost--placed" : ""}`}
      aria-hidden="true"
    >
      <PieceImage kind={kind} color={color} />
    </div>
  );
}

export default EditorGhost;
