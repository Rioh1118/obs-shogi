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

/** 閉じる。ウィンドウは1つなので、アプリも終わる（`RunEvent::ExitRequested`） */
export function closeWindow(): Promise<void> {
  return getCurrentWindow().close();
}
