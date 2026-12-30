import { useLayoutEffect, useSyncExternalStore } from "react";
import type { HandicapPreset } from "@/entities/kifu/model/handicap";

let shown: HandicapPreset | null = null;
const listeners = new Set<() => void>();

function show(preset: HandicapPreset | null) {
  shown = preset;
  listeners.forEach((listener) => listener());
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** コンポーネントがマウントされている間、作業画面の盤に手合割の局面を表示する。`null` の場合は、棋譜の局面を表示する。 */
export function useShowHandicapOnBoard(preset: HandicapPreset | null): void {
  useLayoutEffect(() => {
    if (preset === null) return;
    show(preset);
    return () => show(null);
  }, [preset]);
}

/** `useShowHandicapOnBoard` が指定した手合割を返す。指定がない場合は `null` を返す。 */
export function useHandicapOnBoard(): HandicapPreset | null {
  return useSyncExternalStore(subscribe, () => shown);
}
