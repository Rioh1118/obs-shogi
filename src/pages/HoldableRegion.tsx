import type { ReactNode, RefObject } from "react";
import { useURLParams } from "@/shared/lib/router/useURLParams";

type Props = {
  as?: "div" | "aside";
  className: string;
  ref?: RefObject<HTMLElement | null>;
  children: ReactNode;
};

/** 右のパネルに入力している間、操作できなくする領域。パネルを開閉しても、`children` を描画し直さない。 */
export function HoldableRegion({ as: Tag = "div", className, ref, children }: Props) {
  const { params } = useURLParams();

  return (
    <Tag
      className={className}
      ref={ref as RefObject<HTMLDivElement | null>}
      inert={params.modal === "study-position-save"}
    >
      {children}
    </Tag>
  );
}
