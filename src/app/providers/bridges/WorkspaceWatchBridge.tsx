import { useEffect } from "react";
import { useFileTree } from "@/entities/file-tree";
import { useNotify } from "@/shared/lib/notification/useNotifications";
import { currentPlatform } from "@/shared/lib/platform";
import { watchLostNotice } from "@/app/providers/bridges/watchLostNotice";

/** 監視が拾えていないことの `dismissKey`。`lost` でなくなったら引っ込める */
const WORKSPACE_WATCH_LOST = "workspace-watch-lost";

/**
 * ワークスペースの監視が変化を拾えていない（`watchStatus` が `lost`）ことを伝える。
 *
 * アプリはそのまま使えて、外の変更もフォーカスか操作で出るので info のトースト。
 * 閉じても、設定の「状態」と局面検索の状況バーの語は残る
 */
export function WorkspaceWatchBridge() {
  const { watchStatus } = useFileTree();
  const { notify, dismissByKey } = useNotify();

  useEffect(() => {
    if (watchStatus !== "lost") return;
    notify({
      tier: "info",
      presentation: "toast",
      dismissKey: WORKSPACE_WATCH_LOST,
      ...watchLostNotice(currentPlatform()),
    });
    return () => dismissByKey(WORKSPACE_WATCH_LOST);
  }, [watchStatus, notify, dismissByKey]);

  return null;
}
