import { invoke } from "@tauri-apps/api/core";
import { asFsError, type FsError } from "@/entities/file-tree";
import { Err, Ok, type AsyncResult } from "@/shared/lib/result";
import { trackFileWrite } from "@/shared/lib/pendingWork";
import type { EngineFilesIndex } from "@/shared/api/wire.gen";

export async function scanEngineRoot(engineRoot: string): Promise<EngineFilesIndex> {
  return await invoke("scan_engine_root", { engineRoot });
}

export async function ensureEnginesDir(engineRoot: string): Promise<string> {
  return await trackFileWrite(invoke("ensure_engines_dir", { engineRoot }));
}

/**
 * `<engineRoot>/<name>/eval` と `<engineRoot>/<name>/book` を作成する。失敗は例外にしないで `Err` で返す。
 */
export async function createProfileDirs(
  engineRoot: string,
  name: string,
): AsyncResult<string, FsError> {
  try {
    return Ok(await trackFileWrite(invoke<string>("create_profile_dirs", { engineRoot, name })));
  } catch (e) {
    return Err(asFsError(e));
  }
}
