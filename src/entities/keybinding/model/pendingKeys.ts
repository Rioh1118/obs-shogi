import { useSyncExternalStore } from "react";

/**
 * 続けて打つキーの続きを待つ間に、押したキーを画面に出す置き場。書くのは `useKeybindingReceiver`、読むのは `PendingKeys`。
 * 待っていなければ `null`
 */

let pendingLabels: readonly string[] | null = null;
const listeners = new Set<() => void>();

/** 押したキー（画面に出す形）を置く。待つのをやめたら `null` */
export function setPendingKeys(labels: readonly string[] | null): void {
  if (pendingLabels === labels) return;
  pendingLabels = labels;
  listeners.forEach((listener) => listener());
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** 続きを待つ間の、押したキー。待っていなければ `null` */
export function usePendingKeys(): readonly string[] | null {
  return useSyncExternalStore(subscribe, () => pendingLabels);
}
