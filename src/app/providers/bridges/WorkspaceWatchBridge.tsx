import { useMemo } from "react";
import { useFileTree } from "@/entities/file-tree";
import { currentPlatform } from "@/shared/lib/platform";
import { useStandingNotice, type StandingNotice } from "@/app/providers/bridges/useStandingNotice";
import { watchLostNotice } from "@/app/providers/bridges/watchLostNotice";

export function WorkspaceWatchBridge() {
  const { watchStatus } = useFileTree();

  const notice = useMemo<StandingNotice | null>(
    () =>
      watchStatus === "lost"
        ? { tier: "info", presentation: "toast", ...watchLostNotice(currentPlatform()) }
        : null,
    [watchStatus],
  );
  useStandingNotice("workspace-watch-lost", notice);

  return null;
}
