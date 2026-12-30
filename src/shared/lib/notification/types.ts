/**
 * 通知の種類。失敗から回復する方法で分類する。
 *
 * - `info`: 利用者の操作は不要である
 * - `warning`: 同じ操作をもう一度実行すると、成功する可能性がある
 * - `danger`: 同じ操作をもう一度実行しても、成功しない
 * - `fatal`: アプリの中の操作では回復しない
 * - `silent`: 表示しない
 */
export type NotifyTier = "info" | "warning" | "danger" | "fatal" | "silent";

export type VisibleTier = Exclude<NotifyTier, "silent">;

export type NotifyAction = {
  label: string;
  run: () => void | Promise<void>;
  /** `run` が失敗した場合に、通知の中に表示する文。省略した場合は、実行できなかったことだけを表示する */
  failureBody?: string;
};

/** 表示の形式。`banner` と、`autoDismiss` が偽の `toast` は、通知のバーに表示する */
export type NotifyPresentation = "toast" | "banner" | "modal";

export type NotificationId = string;

type VisibleRequestBase = {
  tier: VisibleTier;
  title: string;
  body?: string;
  actions?: NotifyAction[];
  /** 同じキーの通知を1件にまとめて、件数を加算する。内容は、最後の通知の内容になる。`actions` を指定しない場合は、前の操作を残す */
  dedupeKey?: string;
  /** 同じキーの通知を置き換える。件数は加算しない。`dedupeKey` が一致する通知がある場合は、`dedupeKey` を優先する */
  dismissKey?: string;
};

/** `notify` に渡す値。`autoDismiss` が真の通知には、操作を指定できない。`banner` には、操作が1つ以上必要である。 */
export type NotifyRequest =
  | (VisibleRequestBase & { presentation: "toast"; autoDismiss?: false })
  | (Omit<VisibleRequestBase, "actions"> & { presentation: "toast"; autoDismiss: true })
  | (VisibleRequestBase & { presentation: "modal" })
  | (VisibleRequestBase & {
      presentation: "banner";
      actions: [NotifyAction, ...NotifyAction[]];
    })
  | {
      tier: "silent";
      /** 表示しない理由。アプリは読み取らない */
      reason: string;
    };

export type Notification = {
  id: NotificationId;
  tier: VisibleTier;
  presentation: NotifyPresentation;
  title: string;
  body?: string;
  actions: NotifyAction[];
  autoDismiss: boolean;
  dedupeKey?: string;
  dismissKey?: string;
  /** まとめた通知の件数。1から開始する */
  count: number;
};

export type NotificationActions = {
  /** 通知を追加する。`tier` が `silent` の場合は、何も実行しない */
  notify: (request: NotifyRequest) => void;
  dismiss: (id: NotificationId) => void;
  /** `dedupeKey` または `dismissKey` が一致する通知を削除する */
  dismissByKey: (key: string) => void;
};

export type NotificationList = {
  /** 追加した順の配列 */
  notifications: Notification[];
  /** 自動で閉じる時間を数えるかどうかを変更する。`false` を渡すと、時間を最初から数え直す */
  holdAutoDismiss: (isHeld: boolean) => void;
};

export type NotificationsView = NotificationActions & NotificationList;
