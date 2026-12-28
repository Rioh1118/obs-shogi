import { isTauri } from "@tauri-apps/api/core";
import { getCurrentWindow } from "@tauri-apps/api/window";

export function minimizeWindow(): Promise<void> {
  return getCurrentWindow().minimize();
}

export function toggleMaximizeWindow(): Promise<void> {
  return getCurrentWindow().toggleMaximize();
}

/**
 * ウィンドウが最大化されているかどうかを、現在の値と、ウィンドウの大きさが変わった後の値で `onChange` に渡す。
 *
 * 監視を終了する関数を返す。Tauri の外で実行した場合は、`onChange` を呼び出さない。
 */
export async function watchMaximized(onChange: (maximized: boolean) => void): Promise<() => void> {
  if (!isTauri()) return () => {};
  const win = getCurrentWindow();
  const report = async () => onChange(await win.isMaximized());
  const unlisten = await win.onResized(() => {
    report().catch((error: unknown) => console.error("[appWindow] 最大化の状態を聞けない:", error));
  });
  try {
    await report();
  } catch (error) {
    unlisten();
    throw error;
  }
  return unlisten;
}

/** ウィンドウを閉じる要求を発行する。`onWindowCloseRequested` に渡した関数が真を返した場合は、閉じない。 */
export function closeWindow(): Promise<void> {
  return getCurrentWindow().close();
}

/**
 * ウィンドウを閉じる要求が発生するたびに、`keepOpen` を呼び出す。真を返した場合は、閉じない。
 *
 * 登録を解除する関数を返す。
 */
export async function onWindowCloseRequested(keepOpen: () => boolean): Promise<() => void> {
  return getCurrentWindow().onCloseRequested((event) => {
    if (keepOpen()) event.preventDefault();
  });
}

/** ウィンドウを閉じる要求を発行しないで、ウィンドウを閉じる。`onWindowCloseRequested` の関数は呼び出されない。 */
export function destroyWindow(): Promise<void> {
  return getCurrentWindow().destroy();
}
