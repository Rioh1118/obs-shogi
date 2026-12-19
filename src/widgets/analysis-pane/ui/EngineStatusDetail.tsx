import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { EngineFailureNotice } from "@/entities/engine";
import Button from "@/shared/ui/Button/Button";
import { isImeComposing, isUnmodified } from "@/shared/lib/keyEvent";
import { useOverlayLayer } from "@/shared/lib/overlayStack";
import { placeDropDown, type DropDownPlacement } from "@/shared/lib/popoverPlacement";
import "@/widgets/analysis-pane/ui/EngineStatusDetail.scss";

type Props = {
  notice: EngineFailureNotice;
  /** エンジンが最後に出した行の要約。無ければ欄を出さない */
  lastOutput: string | null;
  /** 語の位置。ドックは `overflow: hidden` なので、画面に対して置く */
  anchor: DOMRect;
  onOpenSettings: () => void;
  onClose: () => void;
};

function placeInsideWindow(box: HTMLElement, anchor: DOMRect): DropDownPlacement {
  const borders = box.offsetHeight - box.clientHeight;
  return placeDropDown(
    anchor,
    { width: box.offsetWidth, height: box.scrollHeight + borders },
    { width: window.innerWidth, height: window.innerHeight },
    { top: 0, bottom: anchor.bottom },
  );
}

/**
 * 操作列の語を押すと出る小さなサーフェス。**帯を閉じた後に理由へ戻る経路はここだけ**で、普段は画面を使わない
 * （`docs/spec/features/engine-standardization.md` の「エンジンの状態」）。
 */
export function EngineStatusDetail({ notice, lastOutput, anchor, onOpenSettings, onClose }: Props) {
  const ref = useRef<HTMLDivElement>(null);
  const isTop = useOverlayLayer(true);
  const [placement, setPlacement] = useState<DropDownPlacement | null>(null);

  useLayoutEffect(() => {
    if (ref.current) setPlacement(placeInsideWindow(ref.current, anchor));
  }, [anchor, notice, lastOutput]);

  useEffect(() => {
    // 語はこのサーフェスの親に居る。**語の押下は語の側が開閉する**ので、ここで閉じると開き直す。
    // 押下は pointerdown で聞く。上の帯を押すと Tauri が document の mousedown を止める
    // （`noDocumentMousedown.test.ts`）
    const closeOutside = (event: PointerEvent) => {
      if (!ref.current?.parentElement?.contains(event.target as Node)) onClose();
    };
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.key !== "Escape" || isImeComposing(event)) return;
      if (!isUnmodified(event)) return;
      if (!isTop()) return;
      event.preventDefault();
      onClose();
    };
    document.addEventListener("pointerdown", closeOutside);
    document.addEventListener("keydown", closeOnEscape);
    window.addEventListener("resize", onClose);
    return () => {
      document.removeEventListener("pointerdown", closeOutside);
      document.removeEventListener("keydown", closeOnEscape);
      window.removeEventListener("resize", onClose);
    };
  }, [onClose, isTop]);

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
