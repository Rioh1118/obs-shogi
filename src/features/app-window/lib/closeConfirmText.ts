import type { CloseConfirmation } from "@/features/app-window/lib/closeDecision";

/** 閉じる前の確認に表示する文を返す。 */
export function closeConfirmText({ kind, unsavedInputs }: CloseConfirmation): {
  title: string;
  subtitle: string;
} {
  const names = unsavedInputs.join("、");
  if (kind === "confirmDiscard")
    return { title: `${names}は保存されていません。`, subtitle: "閉じると失われます。" };
  return {
    title: "ファイルへの書き込みが終わっていません。",
    subtitle: `閉じると、書き込みが途中で終わることがあります。${names && `${names}も失われます。`}`,
  };
}
