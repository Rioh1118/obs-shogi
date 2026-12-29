import type { PendingWork } from "@/shared/lib/pendingWork";

/**
 * ウィンドウを閉じる要求への対応。
 *
 * - `close`: 閉じる
 * - `alreadyAsking`: 確認を表示しているので、何も実行しない
 * - `waitForWrites`: 書き込みの完了を待つように通知して、閉じない
 * - `confirmCloseWhileWriting`: 通知した後も完了していない書き込みがあるので、閉じるかどうかを確認する
 * - `confirmDiscard`: 保存していない入力があるので、破棄するかどうかを確認する
 */
export type CloseDecision =
  | { kind: "close" }
  | { kind: "alreadyAsking" }
  | { kind: "waitForWrites" }
  | { kind: "confirmCloseWhileWriting"; unsavedInputs: string[] }
  | { kind: "confirmDiscard"; unsavedInputs: string[] };

/** 閉じるかどうかを、利用者に確認する対応 */
export type CloseConfirmation = Extract<CloseDecision, { unsavedInputs: string[] }>;

/**
 * ウィンドウを閉じる要求への対応を返す。実行中の書き込みは、保存していない入力より先に判定する。
 *
 * @param toldToWaitUpTo 書き込みの完了を待つように最後に通知した時点の、`work.writes` の番号の最大値。通知していない場合は0
 */
export function closeDecision(
  work: PendingWork,
  { asking, toldToWaitUpTo }: { asking: boolean; toldToWaitUpTo: number },
): CloseDecision {
  if (asking) return { kind: "alreadyAsking" };
  if (work.writes.length > 0)
    return work.writes.some((id) => id <= toldToWaitUpTo)
      ? { kind: "confirmCloseWhileWriting", unsavedInputs: work.unsavedInputs }
      : { kind: "waitForWrites" };
  if (work.unsavedInputs.length > 0)
    return { kind: "confirmDiscard", unsavedInputs: work.unsavedInputs };
  return { kind: "close" };
}
