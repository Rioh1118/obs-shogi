import { useEffect, useEffectEvent } from "react";
import { useGame } from "@/entities/game";
import { isImeComposing, isUnmodified } from "@/shared/lib/keyEvent";

/**
 * 駒を置き直している間の Esc。掴んでいる駒があれば放し、無ければ置き直しを終える
 * （局面を組むタブの「掴んでいる駒を離す」と同じ順。`docs/spec/features/trial-board.md` の「駒を置き直す」）。
 *
 * モーダルが開いている間は拾わない。Esc はモーダルを閉じる合図になる。
 */
export function useRearrangeEscape(): void {
  const { state, view, clearSelection, toggleRearrange } = useGame();
  const rearranging = view.trial?.rearranging ?? false;

  const onKeyDown = useEffectEvent((event: KeyboardEvent) => {
    if (event.key !== "Escape" || event.defaultPrevented) return;
    if (isImeComposing(event) || !isUnmodified(event)) return;
    if (document.querySelector('[aria-modal="true"]')) return;
    event.preventDefault();
    if (state.selectedPosition) clearSelection();
    else toggleRearrange();
  });

  useEffect(() => {
    if (!rearranging) return;
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [rearranging]);
}
