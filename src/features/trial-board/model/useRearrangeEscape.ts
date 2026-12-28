import { useEffect, useEffectEvent } from "react";
import { useGame } from "@/entities/game";
import { isImeComposing, isUnmodified } from "@/shared/lib/keyEvent";
import { hasOpenOverlay } from "@/shared/lib/overlayStack";

export function useRearrangeEscape(): void {
  const { state, view, clearSelection, toggleRearrange } = useGame();
  const rearranging = view.trial?.rearranging ?? false;

  const onKeyDown = useEffectEvent((event: KeyboardEvent) => {
    if (event.key !== "Escape" || event.defaultPrevented) return;
    if (isImeComposing(event) || !isUnmodified(event)) return;
    if (hasOpenOverlay()) return;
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
