import { useEffect, useRef, type ReactNode, type RefObject } from "react";
import { useOverlayLayer } from "@/shared/lib/overlayStack";
import { useCountAsOpenModal } from "@/shared/lib/openModals";
import { isImeComposing, isUnmodified } from "@/shared/lib/keyEvent";
import "@/shared/ui/Modal.scss";
import { X } from "lucide-react";
import { createPortal } from "react-dom";

const FOCUSABLE =
  'button:not(:disabled), [href], input:not(:disabled):not([type="hidden"]), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"])';

const GUARD = "data-focus-guard";

type ModalVariant = "dialog" | "workspace";
type ModalSize = "sm" | "md" | "lg" | "xl";
type ModalScroll = "card" | "content" | "none";
type ModalAnchor = "center" | "top";

type ModalProps = {
  children: ReactNode;
  onClose: () => void;
  /** モーダルの名前（`aria-label`） */
  label: string;
  variant?: ModalVariant;
  size?: ModalSize;
  scroll?: ModalScroll;
  /**
   * `top` は、内容の高さが変わっても、上端の位置を変えない。
   * 高さの上限のカスタムプロパティ `--modal-height-cap` を、`className` の規則で宣言する必要がある
   */
  anchor?: ModalAnchor;
  className?: string;

  closeOnEsc?: boolean;
  closeOnOverlay?: boolean;
  showCloseButton?: boolean;
};

function useFocusTrap(cardRef: RefObject<HTMLDivElement | null>, isTop: () => boolean) {
  useEffect(() => {
    const restoreTo = document.activeElement as HTMLElement | null;
    const card = cardRef.current;
    if (!card) return;

    const focusables = () =>
      [...card.querySelectorAll<HTMLElement>(FOCUSABLE)].filter(
        (el) => el.tabIndex >= 0 && el.closest("[hidden]") === null && !el.hasAttribute(GUARD),
      );
    const pullBack = () => (focusables()[0] ?? card).focus();

    const initial = card.querySelector<HTMLElement>("[data-initial-focus]");
    if (initial) initial.focus();
    else pullBack();

    const onFocusOut = (event: FocusEvent) => {
      if (!isTop()) return;

      const next = event.relatedTarget as Node | null;
      if (next && card.contains(next)) return;

      queueMicrotask(() => {
        if (!card.isConnected || !isTop()) return;
        if (card.contains(document.activeElement)) return;
        pullBack();
      });
    };

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Tab" || event.ctrlKey || event.altKey || event.metaKey || !isTop()) return;
      const items = focusables();
      if (items.length === 0) {
        event.preventDefault();
        card.focus();
        return;
      }

      const edge = event.shiftKey ? items[0] : items[items.length - 1];
      if (document.activeElement !== edge) return;

      event.preventDefault();
      (event.shiftKey ? items[items.length - 1] : items[0]).focus();
    };

    const onGuardFocus = (event: FocusEvent) => {
      const guard = event.target as HTMLElement;
      if (!guard.hasAttribute(GUARD)) return;
      const items = focusables();
      const to = guard.getAttribute(GUARD) === "end" ? items[0] : items[items.length - 1];
      (to ?? card).focus();
    };

    card.addEventListener("focusin", onGuardFocus);
    card.addEventListener("focusout", onFocusOut);
    card.addEventListener("keydown", onKeyDown);

    return () => {
      card.removeEventListener("focusin", onGuardFocus);
      card.removeEventListener("focusout", onFocusOut);
      card.removeEventListener("keydown", onKeyDown);

      if (restoreTo && restoreTo !== document.body && restoreTo.isConnected) {
        restoreTo.focus();
      }
    };
  }, [cardRef, isTop]);
}

/**
 * `#modal-root` に表示するモーダル。
 *
 * マウントした時点で、`data-initial-focus` 属性の要素、または最初の要素をフォーカスする。Tab キーのフォーカスは、
 * モーダルの中だけを移動する。アンマウントした時点で、元の要素にフォーカスを戻す。
 * Escape は、最も前面のモーダルだけを閉じる。子が `preventDefault` を呼び出した Escape では、閉じない。
 */
function Modal({
  children,
  onClose,
  label,

  variant = "dialog",
  size = "md",
  scroll = "none",
  anchor = "center",
  className,

  closeOnEsc = true,
  closeOnOverlay = true,
  showCloseButton = false,
}: ModalProps) {
  const cardRef = useRef<HTMLDivElement | null>(null);
  const isTop = useOverlayLayer(true);
  useCountAsOpenModal();

  useFocusTrap(cardRef, isTop);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.defaultPrevented) return;

      if (!isTop()) return;

      if (e.key === "Escape" && closeOnEsc && !isImeComposing(e) && isUnmodified(e)) {
        e.preventDefault();
        onClose();
      }
    };

    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [closeOnEsc, onClose, isTop]);

  const handleOverlayClick = () => {
    if (closeOnOverlay) onClose();
  };

  const root = document.getElementById("modal-root") ?? document.body;

  return createPortal(
    <div
      className={[
        "modal",
        `modal--${variant}`,
        `modal--size-${size}`,
        `modal--anchor-${anchor}`,
        className,
      ]
        .filter(Boolean)
        .join(" ")}
    >
      <div className="modal__overlay" onClick={handleOverlayClick}>
        <div
          ref={cardRef}
          className={`modal__card modal__card--scroll-${scroll}`}
          role="dialog"
          aria-modal="true"
          aria-label={label}
          tabIndex={-1}
          onClick={(e) => e.stopPropagation()}
        >
          <span className="modal__focus-guard" tabIndex={0} data-focus-guard="start" />
          {scroll === "content" ? <div className="modal__body">{children}</div> : children}
          {showCloseButton && (
            <button type="button" className="modal__close" aria-label="閉じる" onClick={onClose}>
              <X size={18} />
            </button>
          )}
          <span className="modal__focus-guard" tabIndex={0} data-focus-guard="end" />
        </div>
      </div>
    </div>,
    root,
  );
}

export default Modal;
