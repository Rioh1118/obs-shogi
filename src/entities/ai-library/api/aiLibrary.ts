import { invoke } from "@tauri-apps/api/core";
import { asFsError, type FsError } from "@/entities/file-tree";
import { Err, Ok, type AsyncResult } from "@/shared/lib/result";
import { trackFileWrite } from "@/shared/lib/pendingWork";

export type FsKind = "file" | "dir" | "symlink" | "unknown";

export type DirInfo = {
  path: string;
  exists: boolean;
  kind: FsKind;
};

/**
 * 起動の前に判定できる範囲での、エンジンの候補を起動できる見込み。該当する理由が2つ以上ある場合も、
 * 値は1つである。
 *
 * - `quarantined`: 利用者が、macOS で開くことをまだ許可していない
 * - `unreadable`: 読み取れないので、実行ファイルであるかどうかを判定できない
 * - `wrongPlatform`: 別の OS 向けか、この PC の CPU で動作しない実行ファイルである。Windows では
 *   返らない
 */
export type Launchability =
  "ready" | "notExecutable" | "quarantined" | "unreadable" | "wrongPlatform";

export type EngineCandidate = {
  /** `engines/` からの相対パス。読み取れないフォルダは `<フォルダ>/` の形式である */
  entry: string;
  path: string;
  kind: FsKind;
  launchability: Launchability;
};

export type FileCandidate = {
  entry: string;
  path: string;
  kind: FsKind;
  /**
   * 評価関数の型（例: `HalfKA2 1024x2`）。`eval/` のファイルの先頭から型を読み取れた場合だけ
   * 存在する
   */
  eval_type?: string;
};

type EvalOption = { name: string; value: string };

export type ProfileCandidate = {
  name: string;
  path: string;

  has_eval_dir: boolean;
  has_book_dir: boolean;

  /** `eval/` の項目。`eval_options.txt` は含まない */
  eval_files: FileCandidate[];
  /** `eval/eval_options.txt` に記載されたオプション。ファイルがない場合と、読み取れない場合は空である */
  eval_options: EvalOption[];
  /** `eval_options.txt` が `eval/` になく、`eval/` の親のフォルダの直下にある場合に真 */
  eval_options_outside_eval: boolean;
  book_files: FileCandidate[];
};

export type AiRootIndex = {
  ai_root: string;
  engines_dir: DirInfo;
  engines: EngineCandidate[];
  profiles: ProfileCandidate[];
};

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
