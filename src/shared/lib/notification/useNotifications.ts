import { useContext } from "react";
import {
  NotificationActionsContext,
  NotificationListContext,
} from "@/shared/lib/notification/context";
import type { NotificationActions, NotificationsView } from "@/shared/lib/notification/types";

/**
 * 通知を追加または削除する関数を返す。戻り値は変わらないので、通知が変化しても再レンダリングしない。
 *
 * @throws {Error} `NotificationProvider` の外で呼び出した場合
 */
export function useNotify(): NotificationActions {
  const ctx = useContext(NotificationActionsContext);
  if (!ctx) {
    throw new Error("useNotify must be used within NotificationProvider");
  }
  return ctx;
}

/**
 * 通知を追加または削除する関数と、通知の一覧を返す。通知が変化するたびに再レンダリングする。
 *
 * @throws {Error} `NotificationProvider` の外で呼び出した場合
 */
export function useNotifications(): NotificationsView {
  const actions = useNotify();
  const notifications = useContext(NotificationListContext);
  if (!notifications) {
    throw new Error("useNotifications must be used within NotificationProvider");
  }
  return { ...actions, notifications };
}
