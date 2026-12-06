import { getCurrentWindow } from "@tauri-apps/api/window";

/**
 * このアプリのウィンドウを最小化・最大化・閉じる。タイトルバーのボタンと、レジストリのウィンドウの操作が同じものを呼ぶ
 * （`docs/spec/features/keybindings.md` の「アプリ全体」。ボタンと同じ働き）。
 *
 * ウィンドウは呼ぶたびに引く。描くときに引くと、Tauri の API が使えないときに部品ごと描けなくなる（`RootErrorFallback` の doc）
 */
export function minimizeWindow(): Promise<void> {
  return getCurrentWindow().minimize();
}

export function toggleMaximizeWindow(): Promise<void> {
  return getCurrentWindow().toggleMaximize();
}

/** 閉じる。ウィンドウは1つなので、アプリも終わる（`RunEvent::ExitRequested`）。先に閉じる要求を通る（`onWindowCloseRequested`） */
export function closeWindow(): Promise<void> {
  return getCurrentWindow().close();
}

/**
 * 閉じる要求（× ・終了・OS の閉じる操作）を受ける。`keepOpen` が真を返したら閉じない。偽なら閉じる。
 * 外す関数を返す。受け手がいる間は、Tauri は返事を待ってから閉じる
 */
export async function onWindowCloseRequested(keepOpen: () => boolean): Promise<() => void> {
  return getCurrentWindow().onCloseRequested((event) => {
    if (keepOpen()) event.preventDefault();
  });
}

/** 閉じる要求を通さずに閉じる。利用者が閉じる確認で「閉じる」を選んだ後だけ呼ぶ */
export function destroyWindow(): Promise<void> {
  return getCurrentWindow().destroy();
}
