import {
  useCallback,
  useEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  NotificationActionsContext,
  NotificationListContext,
} from "@/shared/lib/notification/context";
import { INITIAL_NOTIFICATION_STATE, notificationReducer } from "@/shared/lib/notification/reducer";
import type {
  NotificationActions,
  NotificationId,
  NotificationList,
  NotifyRequest,
} from "@/shared/lib/notification/types";

const AUTO_DISMISS_MS = 6000;

function useAutoDismiss(
  notifications: { id: NotificationId; autoDismiss: boolean; count: number }[],
  dismiss: (id: NotificationId) => void,
  isHeld: boolean,
) {
  const timers = useRef(new Map<string, ReturnType<typeof setTimeout>>());

  const dismissRef = useRef(dismiss);
  dismissRef.current = dismiss;

  useEffect(() => {
    const live = new Set<string>();

    const head = isHeld ? undefined : notifications.find((n) => n.autoDismiss);
    if (head) {
      const key = `${head.id}:${head.count}`;
      live.add(key);
      if (!timers.current.has(key)) {
        timers.current.set(
          key,
          setTimeout(() => {
            timers.current.delete(key);
            dismissRef.current(head.id);
          }, AUTO_DISMISS_MS),
        );
      }
    }

    for (const [key, handle] of timers.current) {
      if (live.has(key)) continue;
      clearTimeout(handle);
      timers.current.delete(key);
    }
  }, [notifications, isHeld]);

  useEffect(() => {
    const handles = timers.current;
    return () => {
      for (const handle of handles.values()) clearTimeout(handle);
      handles.clear();
    };
  }, []);
}

/**
 * 通知の一覧を保持する。表示はしない。
 *
 * `autoDismiss` の通知は、先頭の1件だけを、表示した時点から6秒後に削除する。`dedupeKey` で件数が増えた場合と、
 * `holdAutoDismiss` に `false` を渡した場合は、6秒を数え直す。
 */
export function NotificationProvider({ children }: { children: ReactNode }) {
  const [state, dispatch] = useReducer(notificationReducer, INITIAL_NOTIFICATION_STATE);
  const [isHeld, holdAutoDismiss] = useState(false);

  const notify = useCallback((request: NotifyRequest) => {
    dispatch({ type: "notify", request });
  }, []);

  const dismiss = useCallback((id: NotificationId) => {
    dispatch({ type: "dismiss", id });
  }, []);

  const dismissByKey = useCallback((key: string) => {
    dispatch({ type: "dismissByKey", key });
  }, []);

  useAutoDismiss(state.notifications, dismiss, isHeld);

  const actions = useMemo<NotificationActions>(
    () => ({ notify, dismiss, dismissByKey }),
    [notify, dismiss, dismissByKey],
  );
  const list = useMemo<NotificationList>(
    () => ({ notifications: state.notifications, holdAutoDismiss }),
    [state.notifications],
  );

  return (
    <NotificationActionsContext.Provider value={actions}>
      <NotificationListContext.Provider value={list}>{children}</NotificationListContext.Provider>
    </NotificationActionsContext.Provider>
  );
}
