import { useEffect, useSyncExternalStore } from "react";

/** 開いているモーダルの枚数。数えるのは `useCountAsOpenModal`、読むのは `useIsModalOpen` */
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

/** 呼んだ部品がマウントしている間、開いているモーダルの1枚として数える */
export function useCountAsOpenModal(): void {
  useEffect(() => {
    changeOpenModals(1);
    return () => changeOpenModals(-1);
  }, []);
}

/** モーダルが1枚でも開いているか */
export function useIsModalOpen(): boolean {
  return useSyncExternalStore(subscribe, () => openModals > 0);
}
