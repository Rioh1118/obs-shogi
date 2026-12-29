import { useEffect } from "react";
import type { NotifyRequest } from "@/shared/lib/notification/types";
import { useNotify } from "@/shared/lib/notification/useNotifications";

type VisibleRequest = Exclude<NotifyRequest, { tier: "silent" }>;

type WithoutKeys<T> = T extends unknown ? Omit<T, "dedupeKey" | "dismissKey"> : never;

export type StandingNotice = WithoutKeys<VisibleRequest>;

/**
 * `notice` がある間、通知を表示する。`null` になった場合と、アンマウントした場合は、通知を削除する。
 *
 * `notice` の参照が変わるたびに、通知を表示し直す。呼び出し側で参照を保持する必要がある。
 * `autoDismiss` が真の通知は、時間の経過で閉じるので、削除しない。
 *
 * @param occurrence 通知の原因の発生を区別する値。値が変わると、`notice` が同じでも、通知を表示し直す
 */
export function useStandingNotice(
  dismissKey: string,
  notice: StandingNotice | null,
  occurrence?: unknown,
): void {
  const { notify, dismissByKey } = useNotify();

  useEffect(() => {
    if (!notice) return;
    if (notice.presentation === "toast" && notice.autoDismiss) {
      notify(notice);
      return;
    }
    notify({ ...notice, dismissKey });
    return () => dismissByKey(dismissKey);
  }, [dismissKey, notice, occurrence, notify, dismissByKey]);
}
