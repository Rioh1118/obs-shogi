import type { CursorPath } from "@/entities/kifu/model/cursor";
import type { NotifyRequest } from "@/shared/lib/notification/types";

/** ノートが外れたあと、書きかけの本文を棋譜へ保存できなかったことの通知を作る。本文をコピーする動作を持つ */
export function unsavedDraftNotice(
  cursor: CursorPath,
  draft: string,
  copy: (text: string) => Promise<void>,
): NotifyRequest {
  const moveLabel = cursor.tesuu === 0 ? "開始局面" : `${cursor.tesuu}手目`;
  return {
    tier: "danger",
    presentation: "toast",
    title: "書きかけのコメントを保存できませんでした",
    body: `${moveLabel}のコメントに書いた本文を、棋譜のファイルへ書けませんでした。コピーして、その手のコメントを確認してから書き直してください。`,
    actions: [
      {
        label: "本文をコピー",
        run: () => copy(draft),
        failureBody: "本文をコピーできませんでした",
      },
    ],
  };
}
