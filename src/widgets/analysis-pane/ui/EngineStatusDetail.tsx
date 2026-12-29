import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from "react";
import type { EngineFailureNotice } from "@/entities/engine";
import {
  placeDropDown,
  unclampedHeightOf,
  type DropDownPlacement,
} from "@/shared/lib/popoverPlacement";
import Button from "@/shared/ui/Button/Button";
import { useDismiss } from "@/shared/ui/popover/useDismiss";
import "@/widgets/analysis-pane/ui/EngineStatusDetail.scss";

type Props = {
  notice: EngineFailureNotice;
  lastOutput: string | null;
  /** 状態の語の位置。この上に表示する。 */
  anchor: DOMRect;
  onOpenSettings: () => void;
  onClose: () => void;
};

export function EngineStatusDetail({ notice, lastOutput, anchor, onOpenSettings, onClose }: Props) {
  const ref = useRef<HTMLDivElement>(null);
  const [placement, setPlacement] = useState<DropDownPlacement | null>(null);

  useLayoutEffect(() => {
    const box = ref.current;
    if (!box) return;
    setPlacement(
      placeDropDown(
        anchor,
        { width: box.offsetWidth, height: unclampedHeightOf(box) },
        { width: window.innerWidth, height: window.innerHeight },
        { top: 0, bottom: anchor.bottom },
      ),
    );
  }, [anchor, notice, lastOutput]);

  useDismiss({
    onEscape: onClose,
    onPressOutside: onClose,
    inside: () => [ref.current?.parentElement ?? null],
  });

  const closeOnResize = useEffectEvent(onClose);
  useEffect(() => {
    const onResize = () => closeOnResize();
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  return (
    <div
      ref={ref}
      className="engine-status-detail"
      role="dialog"
      aria-label={notice.title}
      style={placement ?? { visibility: "hidden" }}
    >
      <p className="engine-status-detail__title">{notice.title}</p>
      <p className="engine-status-detail__body">{notice.body}</p>
      {lastOutput && <pre className="engine-status-detail__output">{lastOutput}</pre>}
      <Button size="sm" motion={false} onClick={onOpenSettings}>
        設定を開く
      </Button>
    </div>
  );
}
