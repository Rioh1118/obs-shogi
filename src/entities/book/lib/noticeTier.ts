import type { BookFailure } from "@/entities/book/model/types";
import type { VisibleTier } from "@/shared/lib/notification/types";

/**
 * 失敗の通知の種類を返す。同じ操作をもう一度実行して成功する可能性がある失敗は `warning`、別の
 * 操作が必要な失敗は `danger` である
 */
export function bookNoticeTier({ origin, error }: BookFailure): VisibleTier {
  const isRetryable = error.code === "io" || error.code === "unknown";
  return origin !== "external" && isRetryable ? "warning" : "danger";
}
