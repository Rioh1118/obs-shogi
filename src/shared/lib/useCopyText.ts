import { useCallback } from "react";
import { copyText } from "@/shared/api/clipboard/copyText";
import { useNotify } from "@/shared/lib/notification/useNotifications";

/**
 * 押して写す関数を返す。写せなければ `failureTitle` を通知に出し、偽を返す。
 * 押した側は待たなくてよい
 */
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
