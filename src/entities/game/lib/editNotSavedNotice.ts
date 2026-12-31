import type { NotifyRequest } from "@/shared/lib/notification/types";

/**
 * 棋譜を変更する操作が失敗して、棋譜が操作の前の状態に戻ったことの通知を返す。`title` は、失敗した操作を
 * 表す文である。`reason` は、`GameContextType` の操作が返した失敗の文である。
 */
export function editNotSavedNotice(title: string, reason: string): NotifyRequest {
  return {
    tier: "danger",
    presentation: "toast",
    dedupeKey: `edit-not-saved:${title}`,
    title,
    body: `棋譜は、操作の前の状態に戻りました。（${reason}）`,
  };
}
