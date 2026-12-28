import { editKeybindingsFile } from "@/entities/keybinding";
import type { NotifyAction } from "@/shared/lib/notification/types";

/** 廃止された操作の割り当てを、割り当てのファイルから削除する、通知のボタン */
export const removeRetiredKeybindings: NotifyAction = {
  label: "ファイルから削除",
  run: async () => {
    const result = await editKeybindingsFile({ kind: "removeRetired" });
    if (result.kind === "failed")
      throw new Error("無くなった操作の件をファイルから削除できなかった");
  },
  failureBody: "ファイルの権限を確認してから、もう一度試してください。",
};
