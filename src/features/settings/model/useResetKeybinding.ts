import { COMMANDS, editKeybindingsFile, keyLabel, type CommandId } from "@/entities/keybinding";
import { WRITE_FAILURE } from "@/features/settings/lib/keybindingWriteFailure";
import type { NotifyAction } from "@/shared/lib/notification/types";
import { useNotify } from "@/shared/lib/notification/useNotifications";
import type { Platform } from "@/shared/lib/platform";

type Params = {
  platform: Platform;
  /** ファイルに書き込めない場合の通知に表示するボタン */
  openFolder: NotifyAction;
  /** 書き込みが終了した時点で、結果にかかわらず呼び出す */
  onSettled: (command: CommandId) => void;
};

/** 1つの操作のキーを初期値に戻す関数を返す。他の操作からキーを削除した場合と、書き込めない場合は通知する。 */
export function useResetKeybinding({ platform, openFolder, onSettled }: Params) {
  const { notify } = useNotify();

  return async (command: CommandId) => {
    const result = await editKeybindingsFile({ kind: "reset", command });
    onSettled(command);
    if (result.kind === "saved") {
      for (const taken of result.takenBack) {
        notify({
          tier: "info",
          presentation: "toast",
          autoDismiss: true,
          title: `「${COMMANDS[taken.command].name}」から ${keyLabel(taken.sequence, platform)} を削除しました`,
        });
      }
    } else if (result.kind === "failed") {
      notify({
        tier: "danger",
        presentation: "banner",
        ...WRITE_FAILURE,
        actions: [openFolder],
      });
    }
  };
}
