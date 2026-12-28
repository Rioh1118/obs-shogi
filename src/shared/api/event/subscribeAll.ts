import type { UnlistenFn } from "@tauri-apps/api/event";

/**
 * 配列の順に登録して、全部を解除する関数を返す。
 *
 * 登録に失敗した場合は、登録済みのリスナーを全部解除してから reject する。
 */
export async function subscribeAll(subscribes: (() => Promise<UnlistenFn>)[]): Promise<() => void> {
  const unlisteners: UnlistenFn[] = [];

  const unlistenAll = () => {
    for (const unlisten of unlisteners) {
      try {
        unlisten();
      } catch (e) {
        console.debug("[EVENT] unlisten failed (ignored)", e);
      }
    }
    unlisteners.length = 0;
  };

  try {
    for (const subscribe of subscribes) {
      unlisteners.push(await subscribe());
    }
  } catch (e) {
    unlistenAll();
    throw e;
  }

  return unlistenAll;
}
