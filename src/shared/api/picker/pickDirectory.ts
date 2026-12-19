import { openSinglePath } from "@/shared/api/picker/openSinglePath";

/**
 * フォルダを1つ選ばせる。取り消したら `null`。
 *
 * @param defaultPath 開く場所。OS が前回の場所を優先することがあり、必ずここで開くとは限らない
 */
export async function pickDirectory(title: string, defaultPath?: string): Promise<string | null> {
  return openSinglePath({ directory: true, title, defaultPath });
}
