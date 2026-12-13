import { useMemo } from "react";
import { closeWindow, minimizeWindow, toggleMaximizeWindow } from "@/shared/api/window/appWindow";
import type { NotifyRequest } from "@/shared/lib/notification/types";
import { useNotify } from "@/shared/lib/notification/useNotifications";
import { QUIT_FROM_OS } from "@/shared/lib/quitFromOs";

export type WindowAction = "close" | "minimize" | "toggleMaximize";

const RUN: Record<WindowAction, () => Promise<void>> = {
  close: closeWindow,
  minimize: minimizeWindow,
  toggleMaximize: toggleMaximizeWindow,
};

/**
 * ウィンドウを閉じられなかったときの通知。押し直しても同じ API を呼ぶだけなので、
 * アプリの外で終わらせる手段を書く。閉じる確認で「閉じる」を選んだ後の失敗（`CloseGuard`）も使う
 */
export const CLOSE_FAILED_NOTICE: NotifyRequest = {
  tier: "danger",
  presentation: "toast",
  title: "ウィンドウを閉じられませんでした",
  body: QUIT_FROM_OS,
  dedupeKey: "window-action:close",
};

const FAILURE_NOTICE: Record<WindowAction, NotifyRequest> = {
  close: CLOSE_FAILED_NOTICE,
  minimize: {
    tier: "warning",
    presentation: "toast",
    autoDismiss: true,
    title: "ウィンドウを最小化できませんでした",
    dedupeKey: "window-action:minimize",
  },
  toggleMaximize: {
    tier: "warning",
    presentation: "toast",
    autoDismiss: true,
    title: "ウィンドウの大きさを変えられませんでした",
    dedupeKey: "window-action:toggleMaximize",
  },
};

/**
 * ウィンドウを閉じる・最小化・最大化する関数を返す。失敗は通知に出すので、押した側は待たなくてよい。
 * タイトルバーのボタンとキーの操作が同じものを使う
 */
export function useWindowActions(): Record<WindowAction, () => void> {
  const { notify } = useNotify();

  return useMemo(() => {
    const wrap = (action: WindowAction) => () => {
      RUN[action]().catch((error: unknown) => {
        console.error(`[window] ${action} に失敗した:`, error);
        notify(FAILURE_NOTICE[action]);
      });
    };
    return {
      close: wrap("close"),
      minimize: wrap("minimize"),
      toggleMaximize: wrap("toggleMaximize"),
    };
  }, [notify]);
}
