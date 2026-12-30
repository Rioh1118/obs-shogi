import { useRef, type ReactNode } from "react";
import { useCountAsOpenModal } from "@/shared/lib/openModals";
import { useNoticeAnchor } from "@/shared/ui/notification/noticeAnchor";
import { useEscapeLayer } from "@/shared/ui/popover/useEscapeLayer";
import { useFocusTrap } from "@/shared/ui/useFocusTrap";
import "@/shared/ui/Modal.scss";
import { X } from "lucide-react";
import { createPortal } from "react-dom";

/** `page` は、タイトルバーより下の全体に表示する */
type ModalVariant = "dialog" | "workspace" | "page";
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
  /** `top` は、ウィンドウの上端の近くに配置する。内容の高さが変わっても、上端の位置を変えない */
  anchor?: ModalAnchor;
  className?: string;

  closeOnEsc?: boolean;
  closeOnOverlay?: boolean;
  showCloseButton?: boolean;
};

/**
 * `#modal-root` に表示するモーダル。
 *
 * 開いている間のフォーカスは `useFocusTrap`、Escape で閉じる条件は `useEscapeLayer` が決める。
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
  const overlayRef = useRef<HTMLDivElement | null>(null);
  const isTop = useEscapeLayer(closeOnEsc ? onClose : null);
  useCountAsOpenModal();
  useFocusTrap(cardRef, isTop);
  useNoticeAnchor(overlayRef, { kind: "page", isActive: variant === "page" });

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
      <div ref={overlayRef} className="modal__overlay" onClick={handleOverlayClick}>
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
