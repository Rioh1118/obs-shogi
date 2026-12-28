import { openSinglePath } from "@/shared/api/picker/openSinglePath";

/**
 * フォルダを選択するダイアログを表示する。利用者がキャンセルした場合は `null` を返す。
 *
 * @param defaultPath 最初に表示する場所。OS が、前回の場所を優先する場合がある
 */
export async function pickDirectory(title: string, defaultPath?: string): Promise<string | null> {
  return openSinglePath({ directory: true, title, defaultPath });
}
