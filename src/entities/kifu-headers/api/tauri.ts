import { invoke } from "@tauri-apps/api/core";
import type { HeaderRead, HeaderRequest } from "@/entities/kifu-headers/model/types";

/**
 * 棋譜の情報を読み取る。戻り値は、`requests` と同じ順序で、同じ数である。読み取れなかった棋譜は、
 * 例外にしないで `failed` で返す。
 *
 * `rootDir` が設定のワークスペースと異なる場合は、全体が失敗する。
 */
export async function readKifuHeaders(
  rootDir: string,
  requests: readonly HeaderRequest[],
): Promise<HeaderRead[]> {
  return await invoke<HeaderRead[]>("read_kifu_headers", { rootDir, requests });
}
