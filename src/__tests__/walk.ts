import { existsSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { join } from "node:path";

/**
 * リポジトリのルートの絶対パス。
 *
 * このファイルの位置から計算するので、テストを起動したディレクトリに依存しない。
 */
export const REPO_ROOT = fileURLToPath(new URL("../..", import.meta.url));

export const SRC = join(REPO_ROOT, "src");

/** `src-tauri/src` の絶対パス。`src-tauri/crates/` のクレートを含むルートの一覧は `rustRoots` が返す */
export const RUST_SRC = join(REPO_ROOT, "src-tauri", "src");

/**
 * Rust のソースコードのルートの絶対パスを返す。
 *
 * 先頭は `RUST_SRC` で、`src` のディレクトリがある `src-tauri/crates/` のクレートが、名前の順に続く。
 */
export function rustRoots(): string[] {
  const crates = join(REPO_ROOT, "src-tauri", "crates");
  const found = existsSync(crates)
    ? readdirSync(crates, { withFileTypes: true })
        .filter((e) => e.isDirectory() && existsSync(join(crates, e.name, "src")))
        .map((e) => join(crates, e.name, "src"))
        .sort()
    : [];
  return [RUST_SRC, ...found];
}

/**
 * `rustRoots` のルートから `parts` の相対パスのファイルを検索して、最初に見つかったファイルの絶対パスを返す。
 *
 * どのルートにもない場合は、例外を発生させる。
 */
export function rustFile(...parts: string[]): string {
  const hit = rustRoots()
    .map((root) => join(root, ...parts))
    .find((p) => existsSync(p));
  if (!hit) {
    throw new Error(
      `Rust のソースに ${parts.join("/")} が無い。crate へ移したなら、この検査の指す先も直すこと`,
    );
  }
  return hit;
}

/** `src-tauri/tests` の絶対パス。`rustRoots` が返すルートには含まれない */
export const RUST_CHECKS_DIR = join(REPO_ROOT, "src-tauri", "tests");

function repoFile(...parts: string[]): string {
  const path = join(REPO_ROOT, ...parts);
  if (!existsSync(path)) {
    throw new Error(`${parts.join("/")} が無い。動かしたなら、この検査の指す先も直すこと`);
  }
  return path;
}

/** `index.html` の絶対パス。ファイルがない場合は、このモジュールの import が例外を発生させる */
export const INDEX_HTML = repoFile("index.html");

/** `tauri.conf.json` の絶対パス。ファイルがない場合は、このモジュールの import が例外を発生させる */
export const TAURI_CONF = repoFile("src-tauri", "tauri.conf.json");

/**
 * `.github/workflows` の直下の、GitHub Actions のワークフローのファイルの絶対パスを、昇順で返す。
 *
 * ディレクトリがない場合は、例外を発生させる。
 */
export function workflowFiles(): string[] {
  const dir = join(REPO_ROOT, ".github", "workflows");
  if (!existsSync(dir)) {
    throw new Error(".github/workflows が無い。動かしたなら、この検査の指す先も直すこと");
  }
  return readdirSync(dir, { withFileTypes: true })
    .filter((entry) => entry.isFile() && /\.ya?ml$/.test(entry.name))
    .map((entry) => join(dir, entry.name))
    .sort();
}

export type WalkOptions = {
  /** `__tests__` のディレクトリの中のファイルを含めるかどうか。省略した場合は含める */
  includeTests?: boolean;
};

function walk(dir: string, keep: (name: string) => boolean, options: WalkOptions): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === "__tests__" && options.includeTests === false) return [];
      return walk(path, keep, options);
    }
    return keep(entry.name) ? [path] : [];
  });
}

/** `root` の下の全部の階層から、`.ts` と `.tsx` のファイルのパスを返す。`root` がない場合は、例外を発生させる */
export function tsFiles(root: string, options: WalkOptions = {}): string[] {
  return walk(root, (name) => /\.tsx?$/.test(name), options);
}

/** `root` の下の全部の階層から、`.scss` のファイルのパスを返す。`root` がない場合は、例外を発生させる */
export function scssFiles(root: string, options: WalkOptions = {}): string[] {
  return walk(root, (name) => name.endsWith(".scss"), options);
}

/**
 * `root` の下の全部の階層から、コメントを記載できるソースコードのファイルのパスを返す。
 *
 * 対象の拡張子は `.ts`、`.tsx`、`.rs`、`.scss`、`.sh` である。`root` がない場合は、例外を発生させる。
 */
export function sourceFiles(root: string, options: WalkOptions = {}): string[] {
  return walk(root, (name) => /\.(tsx?|rs|scss|sh)$/.test(name), options);
}
