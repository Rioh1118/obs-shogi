import type { PendingWork } from "@/shared/lib/pendingWork";

export type CloseDecision =
  /** 閉じる */
  | { kind: "close" }
  /** 閉じる確認がもう出ている。何も足さずに閉じない */
  | { kind: "alreadyAsking" }
  /** ファイルへの書き込みが終わっていない。閉じずに、終わってから閉じ直すよう伝える */
  | { kind: "waitForWrites" }
  /** 待つよう伝えた後も書き込みが終わっていない。途中で閉じてよいかを聞く */
  | { kind: "confirmCloseWhileWriting"; unsavedInputs: string[] }
  /** 保存していない入力がある。閉じずに、捨ててよいかを聞く */
  | { kind: "confirmDiscard"; unsavedInputs: string[] };

/**
 * ウィンドウを閉じる要求に、閉じるかを決める。書き込み中を先に見る —— 書き込みは捨てるかを選べないので、聞く前に終わらせる。
 *
 * 待つよう伝えた時に走っていた書き込みがまだ終わっていなければ、閉じる道を残す（`toldToWaitUpTo` はその時の最後の番号）。返ってこない書き込み（届かないネットワークのフォルダなど）が
 * 1本あるだけで、アプリの中から閉じる手段が無くなるため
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
