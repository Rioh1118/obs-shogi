import { invoke } from "@tauri-apps/api/core";
import { asFsError, type FsError } from "@/entities/file-tree";
import { Err, Ok, type AsyncResult } from "@/shared/lib/result";
import { trackFileWrite } from "@/shared/lib/pendingWork";

export type FsKind = "file" | "dir" | "symlink" | "unknown";

export type DirInfo = {
  /** 絶対パス */
  path: string;
  exists: boolean;
  kind: FsKind;
};

/**
 * 候補を起動できる見込み。一覧から外す理由ではなく、利用者に見せる理由
 * （Rust `engine/launchable.rs` の `Launchability`）。理由は1つだけで、直す順に見る。
 * `quarantined` は macOS が開くのをまだ許可していないもの（許可済みなら属性が残っていても
 * 他の条件次第で `ready`）。`wrongPlatform` は macOS / Linux に置かれた別の OS 向けか、
 * この機械の CPU で動かない実行ファイル（Windows では `.exe` 以外を中身で見ないので出ない）
 */
export type Launchability =
  "ready" | "notExecutable" | "quarantined" | "unreadable" | "wrongPlatform";

export type EngineCandidate = {
  /** `engines/` からの相対。1階層下のフォルダなら `<フォルダ>/<ファイル>`、開けないフォルダは `<フォルダ>/` */
  entry: string;
  /** 絶対パス */
  path: string;
  kind: FsKind;
  launchability: Launchability;
};

export type FileCandidate = {
  /** ファイル名 */
  entry: string;
  /** 絶対パス */
  path: string;
  kind: FsKind;
  /** 評価関数の型（`HalfKA2 1024x2` など）。`eval/` の候補で、先頭を読めたときだけ */
  eval_type?: string;
};

/** `eval_options.txt` の1行 */
type EvalOption = { name: string; value: string };

export type ProfileCandidate = {
  /** `ai_root` の直下のフォルダ名 */
  name: string;
  /** 絶対パス */
  path: string;

  has_eval_dir: boolean;
  has_book_dir: boolean;

  /** `<profile>/eval` の中の候補。`eval_options.txt` は除く */
  eval_files: FileCandidate[];
  /**
   * `<profile>/eval/eval_options.txt` に書かれたオプション（無ければ空）。エンジンはこれで送った値を上書きする
   */
  eval_options: EvalOption[];
  /** `eval_options.txt` が `eval/` に無く、`<profile>/` の直下にある（エンジンは読まない） */
  eval_options_outside_eval: boolean;
  /** `<profile>/book` の中の `.db` と `.ybb` の候補 */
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
 * AI フォルダ（`<ai_root>/<name>/{eval,book}`）を作る。ワークスペース配下かの検査を通るコマンドでは
 * 作れない（理由は Rust の `create_ai_profile_dirs` の doc）。
 *
 * 失敗は `FsError` で返す。呼び出し元は code を見て、名前の欄のそばに出すか（名前を直せば通る失敗）、
 * AI ルートの診断側へ回すかを決める。`string` に潰すと「AI ルートが無い」まで名前が悪いという位置に出る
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
