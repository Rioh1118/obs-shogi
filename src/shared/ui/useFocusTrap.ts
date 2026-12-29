import { useEffect, type RefObject } from "react";

const FOCUSABLE =
  'button:not(:disabled), [href], input:not(:disabled):not([type="hidden"]), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"])';

const GUARD = "data-focus-guard";

/**
 * マウントした時点で、`data-initial-focus` 属性の要素、または最初の要素をフォーカスする。Tab キーのフォーカスは、
 * `cardRef` の要素の中だけを移動する。アンマウントした時点で、元の要素にフォーカスを戻す。
 *
 * `cardRef` の要素は、最初と最後の子に、`data-focus-guard` 属性（`start` と `end`）の要素を配置する必要がある。
 *
 * @param isTop 最も前面の要素であるかどうかを返す関数。偽の間は、外に出たフォーカスを戻さないで、Tab キーも処理しない
 */
export function useFocusTrap(cardRef: RefObject<HTMLDivElement | null>, isTop: () => boolean) {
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
