import { useLayoutEffect, useSyncExternalStore } from "react";

function mountCounter() {
  let count = 0;
  const listeners = new Set<() => void>();

  const add = (by: 1 | -1) => {
    count += by;
    listeners.forEach((listener) => listener());
  };
  const subscribe = (listener: () => void) => {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  };

  return {
    useCount(): void {
      useLayoutEffect(() => {
        add(1);
        return () => add(-1);
      }, []);
    },
    useIsMounted: (): boolean => useSyncExternalStore(subscribe, () => count > 0),
  };
}

const modals = mountCounter();
const titleBarHolds = mountCounter();

/** コンポーネントがマウントされている間、`useIsModalOpen` が真を返すようにする。 */
export const useCountAsOpenModal = modals.useCount;
export const useIsModalOpen = modals.useIsMounted;

/** コンポーネントがマウントされている間、タイトルバーの見た目を変えないで、操作できなくする。 */
export const useHoldTitleBar = titleBarHolds.useCount;
export const useIsTitleBarHeld = titleBarHolds.useIsMounted;
