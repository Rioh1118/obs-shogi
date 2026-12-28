import type {
  Notification,
  NotificationId,
  NotifyAction,
  NotifyRequest,
  VisibleTier,
} from "@/shared/lib/notification/types";

export type NotificationState = {
  notifications: Notification[];
  nextSeq: number;
};

export type NotificationAction =
  | { type: "notify"; request: NotifyRequest }
  | { type: "dismiss"; id: NotificationId }
  | { type: "dismissByKey"; key: string };

export const INITIAL_NOTIFICATION_STATE: NotificationState = {
  notifications: [],
  nextSeq: 1,
};

type VisibleRequest = Exclude<NotifyRequest, { tier: "silent" }>;

function autoDismissOf(request: VisibleRequest): boolean {
  return request.presentation === "toast" && request.autoDismiss === true;
}

function actionsOf(request: VisibleRequest): NotifyAction[] | undefined {
  return "actions" in request ? request.actions : undefined;
}

function toNotification(request: VisibleRequest, tier: VisibleTier, seq: number): Notification {
  return {
    id: `notice-${seq}`,
    tier,
    presentation: request.presentation,
    title: request.title,
    body: request.body,
    actions: actionsOf(request) ?? [],
    autoDismiss: autoDismissOf(request),
    dedupeKey: request.dedupeKey,
    dismissKey: request.dismissKey,
    count: 1,
  };
}

function foldInto(
  existing: Notification,
  request: VisibleRequest,
  tier: VisibleTier,
): Notification {
  return {
    ...existing,
    tier,
    presentation: request.presentation,
    title: request.title,
    body: request.body,
    actions: actionsOf(request) ?? existing.actions,
    autoDismiss: autoDismissOf(request),
    count: existing.count + 1,
  };
}

function replaceHeld(
  existing: Notification,
  request: VisibleRequest,
  tier: VisibleTier,
): Notification {
  return { ...toNotification(request, tier, 0), id: existing.id };
}

export function notificationReducer(
  state: NotificationState,
  action: NotificationAction,
): NotificationState {
  switch (action.type) {
    case "notify": {
      const { request } = action;
      if (request.tier === "silent") return state;
      const tier = request.tier;

      const key = request.dedupeKey;
      const at = key === undefined ? -1 : state.notifications.findIndex((n) => n.dedupeKey === key);
      if (at >= 0) {
        const notifications = [...state.notifications];
        notifications[at] = foldInto(notifications[at], request, tier);
        return { ...state, notifications };
      }

      const handle = request.dismissKey;
      const held =
        handle === undefined ? -1 : state.notifications.findIndex((n) => n.dismissKey === handle);
      if (held >= 0) {
        const notifications = [...state.notifications];
        notifications[held] = replaceHeld(notifications[held], request, tier);
        return { ...state, notifications };
      }

      return {
        notifications: [...state.notifications, toNotification(request, tier, state.nextSeq)],
        nextSeq: state.nextSeq + 1,
      };
    }

    case "dismiss":
      return withoutMatching(state, (n) => n.id === action.id);

    case "dismissByKey":
      return withoutMatching(
        state,
        (n) => n.dedupeKey === action.key || n.dismissKey === action.key,
      );
  }
}

function withoutMatching(
  state: NotificationState,
  matches: (n: Notification) => boolean,
): NotificationState {
  const notifications = state.notifications.filter((n) => !matches(n));
  if (notifications.length === state.notifications.length) return state;
  return { ...state, notifications };
}
