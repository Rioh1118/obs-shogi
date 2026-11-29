import { invoke } from "@tauri-apps/api/core";
import type { HeaderRead } from "../model/types";

/**
 * `paths` の棋譜のヘッダを読む。渡した順に、渡した数だけ返る。
 *
 * 読めなかった棋譜も `failed` の1件として返る。投げるのは `rootDir` が設定の
 * ワークスペースと合わないときだけ。
 */
export async function readKifuHeaders(
  rootDir: string,
  paths: readonly string[],
): Promise<HeaderRead[]> {
  return await invoke<HeaderRead[]>("read_kifu_headers", { rootDir, paths });
}
