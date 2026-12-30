import { createContext } from "react";
import type { NotificationActions, NotificationList } from "@/shared/lib/notification/types";

/** `useNotify` が読み取る。値は、`NotificationProvider` がマウントされている間、変わらない */
export const NotificationActionsContext = createContext<NotificationActions | undefined>(undefined);

/** `useNotifications` が読み取る。通知を追加または削除するたびに、値が変わる */
export const NotificationListContext = createContext<NotificationList | undefined>(undefined);
