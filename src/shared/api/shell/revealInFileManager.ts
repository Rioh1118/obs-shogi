import { revealItemInDir } from "@tauri-apps/plugin-opener";

import type { AsyncResult } from "@/shared/lib/result";

/**
 * OS のファイルマネージャーで親フォルダを開いて、`path` の項目を選択した状態にする。
 *
 * 失敗した場合は、例外を発生させないで `success: false` を返す。空白だけのパスでは、何も実行しないで成功を返す。
 */
export async function revealInFileManager(path: string): AsyncResult<void> {
  const p = (path ?? "").trim();
  if (!p) return { success: true, data: undefined };

  try {
    await revealItemInDir(p);
    return { success: true, data: undefined };
  } catch (e) {
    return { success: false, error: e instanceof Error ? e.message : String(e) };
  }
}
