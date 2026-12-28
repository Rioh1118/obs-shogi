import type { VisibleTier } from "@/shared/lib/notification/types";
import type { KifuLoadFailure } from "@/entities/game/model/types";

/**
 * 棋譜を盤に表示できなかった失敗の、通知の種類を返す。棋譜を開き直しても、ファイルの内容が同じ
 * 場合は同じ失敗になるので、`warning` を返さない。
 */
export function kifuLoadFailureTier(_failure: KifuLoadFailure): VisibleTier {
  return "danger";
}

/**
 * 失敗の内容を、利用者に表示する文で返す。`cause` は含まない。次に実行する操作は画面によって
 * 異なるので、呼び出し側が追加する。
 */
export function describeKifuLoadFailure(failure: KifuLoadFailure): string {
  switch (failure.code) {
    case "unplayable_initial":
      return "このファイルは、いまの中身では盤に並べられません。";
  }
}
