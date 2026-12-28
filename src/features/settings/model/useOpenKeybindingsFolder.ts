import { useMemo } from "react";
import { keybindingsFilePath, openKeybindingsLocation } from "@/entities/keybinding";
import { revealFailureNotice } from "@/features/settings/lib/engineFilesNotices";
import type { NotifyAction } from "@/shared/lib/notification/types";
import { useNotify } from "@/shared/lib/notification/useNotifications";

/** 割り当てのファイルの場所を開く、通知のボタンを返す。開けない場合は、パスを含まない通知を表示する。 */
export function useOpenKeybindingsFolder(): NotifyAction {
  const { notify } = useNotify();
  return useMemo<NotifyAction>(
    () => ({
      label: "ファイルの場所を開く",
      run: async () => {
        const opened = await openKeybindingsLocation();
        if (opened.success) return;
        const path = await keybindingsFilePath();
        console.error("[keybindings] 設定のフォルダを開けなかった", path, opened.error);
        notify(revealFailureNotice("設定のフォルダ", path));
      },
    }),
    [notify],
  );
}
