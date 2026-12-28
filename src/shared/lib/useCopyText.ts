import { useCallback } from "react";
import { copyText } from "@/shared/api/clipboard/copyText";
import { useNotify } from "@/shared/lib/notification/useNotifications";

/** 文字列をコピーする関数を返す。その関数は、失敗した場合に、`failureTitle` の通知を表示して偽を返す。reject しない。 */
export function useCopyText(): (text: string, failureTitle: string) => Promise<boolean> {
  const { notify } = useNotify();

  return useCallback(
    async (text: string, failureTitle: string) => {
      try {
        await copyText(text);
        return true;
      } catch (e) {
        console.error(`[clipboard] ${failureTitle}`, e);
        notify({
          tier: "info",
          presentation: "toast",
          autoDismiss: true,
          title: failureTitle,
          dedupeKey: `copy:${failureTitle}:${text}`,
        });
        return false;
      }
    },
    [notify],
  );
}
