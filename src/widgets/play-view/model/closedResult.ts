import { useSyncExternalStore } from "react";
import type { GameId } from "@/entities/game-session";

let closed: GameId | null = null;
const listeners = new Set<() => void>();

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** 対局の結果の表示を終了する。次の対局の結果は表示する。 */
export function closeResult(gameId: GameId): void {
  closed = gameId;
  listeners.forEach((listener) => listener());
}

/** 結果の表示を終了した対局を返す。ない場合は `null` を返す。 */
export function useClosedResult(): GameId | null {
  return useSyncExternalStore(subscribe, () => closed);
}
