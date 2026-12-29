import type { Notification } from "@/shared/lib/notification/types";

/** 通知から、表示するコンポーネントに共通の props を作成する。件数は、同じ通知をまとめる場合だけ指定する。 */
export function noticePropsOf(n: Notification) {
  return {
    tier: n.tier,
    title: n.title,
    body: n.body,
    actions: n.actions,
    count: n.dedupeKey === undefined ? undefined : n.count,
  };
}
