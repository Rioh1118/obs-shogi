import { useEffect } from "react";
import { useFileTree } from "@/entities/file-tree";
import { useNotify } from "@/shared/lib/notification/useNotifications";
import { currentPlatform } from "@/shared/lib/platform";
import { watchLostNotice } from "@/app/providers/bridges/watchLostNotice";

const WORKSPACE_WATCH_LOST = "workspace-watch-lost";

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
