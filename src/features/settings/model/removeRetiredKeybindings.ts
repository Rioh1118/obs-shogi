import { editKeybindingsFile } from "@/entities/keybinding";
import type { NotifyAction } from "@/shared/lib/notification/types";

/**
 * 「ファイルから削除」。`keybindings.json` から、アプリから消した操作の件を消す（仕様の「失敗の見せ方」）。
 * 上の帯の通知と「キーの割り当て」タブの知らせが使う。
 *
 * 消せたら読んだ結果が置き換わり、知らせは出す状態でなくなって消える。編集を止める状態だったら、
 * 読み直した状態の知らせに替わる。書けなければ投げ、知らせの中に `failureBody` を出す
 */
export const removeRetiredKeybindings: NotifyAction = {
  label: "ファイルから削除",
  run: async () => {
    const result = await editKeybindingsFile({ kind: "removeRetired" });
    if (result.kind === "failed")
      throw new Error("無くなった操作の件をファイルから削除できなかった");
  },
  failureBody: "ファイルの権限を確認してから、もう一度試してください。",
};
