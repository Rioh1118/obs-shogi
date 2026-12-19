import { invoke } from "@tauri-apps/api/core";
import type { HeaderRead, HeaderRequest } from "@/entities/kifu-headers/model/types";

/**
 * `requests` の棋譜のヘッダを読む。渡した順に、渡した数だけ返る。
 *
 * stat の値を添えた棋譜は、中身が変わっていなければ読まずに `unchanged` で返る。
 * 読めなかった棋譜も `failed` の1件として返る。投げるのは `rootDir` が設定の
 * ワークスペースと合わないときだけ。
 */
export async function readKifuHeaders(
  rootDir: string,
  requests: readonly HeaderRequest[],
): Promise<HeaderRead[]> {
  return await invoke<HeaderRead[]>("read_kifu_headers", { rootDir, requests });
}
