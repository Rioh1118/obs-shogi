import { useEffect, useSyncExternalStore } from "react";

let openModals = 0;
const listeners = new Set<() => void>();

function changeOpenModals(by: 1 | -1): void {
  openModals += by;
  listeners.forEach((listener) => listener());
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** コンポーネントがマウントされている間、`useIsModalOpen` が真を返すようにする。 */
export function useCountAsOpenModal(): void {
  useEffect(() => {
    changeOpenModals(1);
    return () => changeOpenModals(-1);
  }, []);
}

export function useIsModalOpen(): boolean {
  return useSyncExternalStore(subscribe, () => openModals > 0);
}
