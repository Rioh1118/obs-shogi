import { listen } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";

import { subscribeAll } from "@/shared/api/event/subscribeAll";

const EVT_WORKSPACE_CHANGED = "workspace-changed" as const;

const EVT_WORKSPACE_WATCH_CHANGED = "workspace-watch-changed" as const;

/**
 * ファイルツリーを取得し直すイベントをリッスンして、解除する関数を返す。1つでもリッスンに失敗した
 * 場合は、登録したリスナーを解除して reject する。
 *
 * - `onChange`: ワークスペースの内容が変わった
 * - `onFocus`: ウィンドウにフォーカスが戻った
 * - `onWatchChange`: ワークスペースの監視の状態が変わった可能性がある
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
