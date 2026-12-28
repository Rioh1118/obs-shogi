import { invoke } from "@tauri-apps/api/core";
import { asFsError, type FsError } from "@/entities/file-tree";
import { Err, Ok, type AsyncResult } from "@/shared/lib/result";
import { trackFileWrite } from "@/shared/lib/pendingWork";
import type { AiRootIndex } from "@/shared/api/wire.gen";

export async function scanAiRoot(aiRoot: string): Promise<AiRootIndex> {
  return await invoke("scan_ai_root", { aiRoot });
}

export async function ensureEnginesDir(aiRoot: string): Promise<string> {
  return await trackFileWrite(invoke("ensure_engines_dir", { aiRoot }));
}

/**
 * `<aiRoot>/<name>/eval` と `<aiRoot>/<name>/book` を作成する。失敗は例外にしないで `Err` で返す。
 */
export async function createAiProfileDirs(
  aiRoot: string,
  name: string,
): AsyncResult<string, FsError> {
  try {
    return Ok(await trackFileWrite(invoke<string>("create_ai_profile_dirs", { aiRoot, name })));
  } catch (e) {
    return Err(asFsError(e));
  }
}
