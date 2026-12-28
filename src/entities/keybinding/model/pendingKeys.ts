import { useSyncExternalStore } from "react";

let pendingLabels: readonly string[] | null = null;
const listeners = new Set<() => void>();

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

/**
 * 連続して入力するキーの次のキーを待っている間に、入力したキーを、画面の表示の形式で返す。
 * 待っていない場合は `null` を返す
 */
export function usePendingKeys(): readonly string[] | null {
  return useSyncExternalStore(subscribe, () => pendingLabels);
}
