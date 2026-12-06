import { useMemo } from "react";
import { keybindingsFilePath } from "@/entities/keybinding";
import { revealFailureNotice } from "@/features/settings/lib/aiLibraryNotices";
import { revealInFileManager } from "@/shared/api/shell/revealInFileManager";
import type { NotifyAction } from "@/shared/lib/notification/types";
import { useNotify } from "@/shared/lib/notification/useNotifications";

/**
 * 「ファイルの場所を開く」。OS のファイルの一覧で設定のフォルダを開き、`keybindings.json` があれば選ぶ。
 * 開けなければ、設定の画面の「フォルダを開けなかった」と同じ形で知らせる（仕様の「失敗の見せ方」）。
 * 上の帯の通知と「キーの割り当て」タブが使う
 */
export function useOpenKeybindingsFolder(): NotifyAction {
  const { notify } = useNotify();
  return useMemo<NotifyAction>(
    () => ({
      label: "ファイルの場所を開く",
      run: async () => {
        const path = await keybindingsFilePath();
        const revealed = await revealInFileManager(path);
        if (revealed.success) return;
        console.error("[keybindings] 設定のフォルダを開けなかった", path, revealed.error);
        notify(revealFailureNotice("設定のフォルダ", path));
      },
    }),
    [notify],
  );
}
