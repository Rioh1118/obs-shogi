import { useMemo } from "react";
import { keybindingsFilePath, openKeybindingsLocation } from "@/entities/keybinding";
import { revealFailureNotice } from "@/features/settings/lib/aiLibraryNotices";
import type { NotifyAction } from "@/shared/lib/notification/types";
import { useNotify } from "@/shared/lib/notification/useNotifications";

/**
 * 「ファイルの場所を開く」。OS のファイルの一覧で設定のフォルダを開き、`keybindings.json` があれば選ぶ（AC-K51）。
 * 開けなければ、設定の画面の「フォルダを開けなかった」と同じ形で知らせる（仕様の「失敗の見せ方」）。
 * 上の帯の通知と「キーの割り当て」タブが使う
 */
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
