import type { VisibleTier } from "@/shared/lib/notification/types";
import type { BookFailure } from "@/entities/book/model/context";

/**
 * 失敗の通知の種類を返す。同じ操作をもう一度実行して成功する可能性がある失敗は `warning`、別の
 * 操作が必要な失敗は `danger` である
 */
export function bookNoticeTier(failure: BookFailure): VisibleTier {
  if (failure.origin === "external") return "danger";

  switch (failure.error.code) {
    case "io":
    case "unknown":
      return "warning";
    default:
      return "danger";
  }
}
