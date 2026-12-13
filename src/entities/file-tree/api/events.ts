import { listen } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";

import { subscribeAll } from "@/shared/api/event/subscribeAll";

/**
 * ワークスペースの中身が変わった合図。`src-tauri/src/workspace/events.rs` の写し。
 * 一致は `src/__tests__/workspaceWire.test.ts` が見る。
 */
const EVT_WORKSPACE_CHANGED = "workspace-changed" as const;

/** 監視が変化を拾えているかが変わったかもしれない合図。中身は持たず、受け手が聞き直す */
const EVT_WORKSPACE_WATCH_CHANGED = "workspace-watch-changed" as const;

/**
 * ツリーを読み直すきっかけと、監視の具合が変わったきっかけを購読する。どれも中身を持たない。
 *
 * - `onChange`: 監視が変更の落ち着いたところで送る合図
 * - `onFocus`: アプリのウィンドウにフォーカスが戻ったとき。監視が動いていないときの保険で、
 *   読み直すかは受け手が監視に聞いて決める
 * - `onWatchChange`: 監視を動かし終えたか、監視がエラーを返した。受け手が監視に聞き直す
 *
 * 途中で落ちたら、張れた分を解除して投げ直す。
 */
export function listenWorkspaceChanges(
  onChange: () => void,
  onFocus: () => void,
  onWatchChange: () => void,
): Promise<() => void> {
  return subscribeAll([
    () => listen(EVT_WORKSPACE_CHANGED, () => onChange()),
    () => listen(EVT_WORKSPACE_WATCH_CHANGED, () => onWatchChange()),
    () =>
      getCurrentWindow().onFocusChanged(({ payload: focused }) => {
        if (focused) onFocus();
      }),
  ]);
}
