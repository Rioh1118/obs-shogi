import { useEffect, useRef, type ReactNode, type RefObject } from "react";
import { useOverlayLayer } from "@/shared/lib/overlayStack";
import { useCountAsOpenModal } from "@/shared/lib/openModals";
import { isImeComposing, isUnmodified } from "@/shared/lib/keyEvent";
import "@/shared/ui/Modal.scss";
import { X } from "lucide-react";
import { createPortal } from "react-dom";

/**
 * Tab で辿れる要素。`disabled` は辿れないので、busy のボタンはここに入らない。
 * 隠し入力（選択の欄が値を持つ `<input type="hidden">`）は `focus()` が効かないので外す
 */
const FOCUSABLE =
  'button:not(:disabled), [href], input:not(:disabled):not([type="hidden"]), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"])';

/**
 * カードの両端に置く、見えない Tab の止まり所に付ける属性。値は `start` か `end`。
 *
 * 端の折り返しを keydown だけで決めると、ブラウザの Tab の順と食い違う。WebKit の Tab は、設定によって
 * ボタンを飛ばし、Option+Tab はその逆になる（Safari の設定 › 詳細「Tabキーを押したときにウェブページ上の
 * 各項目を強調表示」と、その注記「Option+Tabキーを押すと、テキストフィールドとポップアップメニューだけが
 * 強調表示されます。」）。そのため `focusables()` の末尾がボタンだと、末尾の欄からの Tab は文書の外へ出る。
 * 引き戻しても、ウィンドウがフォーカスを失った後なので、折り返した先にフォーカスの輪が出ない。
 * ブラウザ自身の順で端を越えたときに止まり所に着くので、そこから反対の端へ送る
 */
const GUARD = "data-focus-guard";

type ModalVariant = "dialog" | "workspace";
type ModalSize = "sm" | "md" | "lg" | "xl";
type ModalScroll = "card" | "content" | "none";
type ModalAnchor = "center" | "top";

type ModalProps = {
  children: ReactNode;
  onClose: () => void;
  /**
   * 支援技術に読ませる名前。**必須。**
   * 無いと `role="dialog"` が全部「ダイアログ」としか読まれず、
   * 何が開いたのかが分からない。画面の見出しと同じ文にする
   */
  label: string;
  variant?: ModalVariant;
  size?: ModalSize;
  scroll?: ModalScroll;
  /**
   * `top` は上端を止め、中身が増えた分を下へ伸ばす。上端は、高さが `--modal-height-cap` のときに
   * 上下の中央へ来る位置。打つたびに中身の量が変わるモーダルに使う。
   * `--modal-height-cap` は `className` で付けた規則で宣言する
   */
  anchor?: ModalAnchor;
  /** 一番外の要素に足す class。`--modal-height-cap` の宣言に使う */
  className?: string;

  closeOnEsc?: boolean;
  closeOnOverlay?: boolean;
  showCloseButton?: boolean;
};

/**
 * 開いたときに中へ焦点を移し、開いている間は中に閉じ込める。閉じたら元の場所へ返す。
 *
 * 開いたまま焦点を失う経路があるので閉じ込める。焦点を持つ要素が `disabled` になるとブラウザは blur し、
 * 行き先は `<body>` になる。`#modal-root` は `#root` の後ろにあるので、そこからの Tab はアプリ本体へ入る。
 */
function useFocusTrap(cardRef: RefObject<HTMLDivElement | null>, isTop: () => boolean) {
  useEffect(() => {
    const restoreTo = document.activeElement as HTMLElement | null;
    const card = cardRef.current;
    if (!card) return;

    /**
     * Tab の順に並ぶ、実際に焦点を取れる要素を返す。
     *
     * `tabindex="-1"` のボタン（タブの並びと択一の、選んでいない項目）を落とす。Tab では着かないので、
     * 折り返しの端に選ぶと、端の判定が外れて Shift+Tab が折り返さず、外へ出てから選んでいない項目へ引き戻される。
     *
     * 隠れたタブの中のボタンも落とす。`querySelectorAll` は `display: none` を除かないので、
     * 隠れたボタンが折り返しの端に選ばれると、そこからの Tab は**モーダルの外へ抜ける**。
     *
     * 見るのは `hidden` 属性で、`checkVisibility()` は使わない。
     * 実装差が大きく（happy-dom は `[hidden]` に `true` を返す）、テストから見えなくなる。
     */
    const focusables = () =>
      [...card.querySelectorAll<HTMLElement>(FOCUSABLE)].filter(
        (el) => el.tabIndex >= 0 && el.closest("[hidden]") === null && !el.hasAttribute(GUARD),
      );
    const pullBack = () => (focusables()[0] ?? card).focus();

    // 中身が行き先を名乗っていれば、そこへ。名乗らなければ先頭へ
    const initial = card.querySelector<HTMLElement>("[data-initial-focus]");
    if (initial) initial.focus();
    else pullBack();

    const onFocusOut = (event: FocusEvent) => {
      if (!isTop()) return;

      const next = event.relatedTarget as Node | null;
      if (next && card.contains(next)) return;

      // disabled で blur したときは relatedTarget が null になる。
      // 実際にどこへ移ったかが決まってから検査する
      queueMicrotask(() => {
        if (!card.isConnected || !isTop()) return;
        if (card.contains(document.activeElement)) return;
        pullBack();
      });
    };

    // 端での折り返し。ここを塞がないと、最初の要素から Shift+Tab で外へ出る
    const onKeyDown = (event: KeyboardEvent) => {
      // Tab と Shift+Tab だけ。ほかの修飾キーを足した Tab は、OS とブラウザのもの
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

      // 開いた引き金が同じコミットで消えている経路がある（右クリックのメニューから
      // 削除の確認へ、インライン編集が閉じてから失敗のモーダルへ）。そのとき
      // `restoreTo` は `<body>` なので、返すとフォーカスが文書の先頭へ落ちる。
      // 返せる先が無いなら何もしない
      if (restoreTo && restoreTo !== document.body && restoreTo.isConnected) {
        restoreTo.focus();
      }
    };
  }, [cardRef, isTop]);
}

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
  // 開いている間だけマウントされる
  const isTop = useOverlayLayer(true);
  useCountAsOpenModal();

  useFocusTrap(cardRef, isTop);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.defaultPrevented) return;

      // 重なっているときに閉じるのは最上位の1枚だけ。絞らないと、
      // 登録順のせいで**先に開いた下の1枚**が閉じる
      if (!isTop()) return;

      if (e.key === "Escape" && closeOnEsc && !isImeComposing(e) && isUnmodified(e)) {
        e.preventDefault();
        onClose();
      }
    };

    // バブリングフェーズで聞く。キャプチャフェーズだと `#modal-root` に張られた React のハンドラより先に走り、
    // 中の入力が Escape を使う経路（`TagsInput` は打ちかけの文字を消す）が届く前に閉じられる。
    //
    // **内側は `preventDefault()` で降ろす。** `stopPropagation()` は `document` まで届かないので、
    // 消すものが無いときも Escape が無反応になる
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
          {/* 中身の後に置く。前に置くと、開いたときのフォーカスが中身でなくここに入る */}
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
