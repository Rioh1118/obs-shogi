import { useLayoutEffect, type KeyboardEvent, type ReactNode, type RefObject } from "react";
import ModalFoot from "@/shared/ui/ModalFoot";
import { useEscapeLayer } from "@/shared/ui/popover/useEscapeLayer";
import { sidePanelMarker } from "@/shared/ui/side-panel/focusInPanel";
import "@/shared/ui/side-panel/SidePanel.scss";

type Props = {
  title: string;
  /** 題の右に、薄い色で表示する補足 */
  subtitle?: ReactNode;
  /** 見出しの行の右端に表示する値 */
  aside?: ReactNode;
  children: ReactNode;
  /** 下端の左に表示する文 */
  footStart?: ReactNode;
  /** 下端の右に表示するボタン */
  actions: ReactNode;
  onClose: () => void;
  onKeyDown?: (e: KeyboardEvent) => void;
  panelRef: RefObject<HTMLElement | null>;
};

/** 開いた時点で、パネルにフォーカスを移動する。閉じた時点で、フォーカスがパネルの中にある場合だけ、元の要素に戻す。 */
function usePanelFocus(panelRef: RefObject<HTMLElement | null>) {
  useLayoutEffect(() => {
    const opener = document.activeElement;
    const panel = panelRef.current;
    if (!panel) return;
    if (!panel.contains(opener)) panel.focus({ preventScroll: true });

    return () => {
      if (!panel.contains(document.activeElement)) return;
      if (opener instanceof HTMLElement && opener.isConnected) opener.focus();
    };
  }, [panelRef]);
}

/**
 * 作業画面の右の列に表示するパネル。`app-layout__main` の子として、作業画面の隣に配置する。
 *
 * モーダルではないので、開いている間も盤を操作できる。Escape では、フォーカスの位置に関係なく閉じる。
 */
export function SidePanel({
  title,
  subtitle,
  aside,
  children,
  footStart,
  actions,
  onClose,
  onKeyDown,
  panelRef,
}: Props) {
  useEscapeLayer(onClose);
  usePanelFocus(panelRef);

  return (
    <section
      ref={panelRef}
      className="side-panel"
      aria-label={title}
      tabIndex={-1}
      onKeyDown={onKeyDown}
      {...sidePanelMarker}
    >
      <header className="side-panel__head">
        <h2 className="side-panel__title">{title}</h2>
        {subtitle && <span className="side-panel__subtitle">{subtitle}</span>}
        {aside && <span className="side-panel__aside">{aside}</span>}
      </header>
      <div className="side-panel__body">{children}</div>
      <ModalFoot start={footStart}>{actions}</ModalFoot>
    </section>
  );
}
