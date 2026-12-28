import { openSinglePath } from "@/shared/api/picker/openSinglePath";

/** 全部の種類のファイルを選択できるダイアログを表示する。利用者がキャンセルした場合は `null` を返す。 */
export async function pickFile(title: string): Promise<string | null> {
  return openSinglePath({ directory: false, title });
}
