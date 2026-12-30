import { basename, dirname } from "pathe";

// TODO(#1093): パスを処理する関数が、4つのレイヤに重複している
const norm = (p: string) => p.replace(/\\/g, "/");

/** `rootDir` からの相対パスを、`/` で区切って返す。`rootDir` の外のパスは、絶対パスのまま返す。 */
export function toRelPath(absPath: string, rootDir: string | null): string {
  const a = norm(absPath);
  if (!rootDir) return a;
  let r = norm(rootDir);
  if (!r.endsWith("/")) r += "/";
  return a.startsWith(r) ? a.slice(r.length) : a;
}

export function getParentPath(path: string) {
  return dirname(path);
}

export function getBaseName(path: string) {
  return basename(path);
}

/** 拡張子を除いた名前の長さを返す。先頭の `.` は、拡張子の区切りとして扱わない。 */
export function stemLength(name: string): number {
  const dot = name.lastIndexOf(".");
  return dot > 0 ? dot : name.length;
}

/**
 * ワークスペースからのパスを、`/` で開始して、`/` で区切る形式で返す。ワークスペースのパスには `/` を返す。
 *
 * ワークスペースの外のパスと、`rootPath` が `null` の場合は、`absPath` をそのまま返す。
 */
export function workspacePathLabel(absPath: string, rootPath: string | null): string {
  if (rootPath === null) return absPath;
  const separator = rootPath.includes("\\") && !rootPath.includes("/") ? "\\" : "/";
  const base = rootPath.endsWith(separator) ? rootPath.slice(0, -1) : rootPath;
  if (absPath === base || absPath === rootPath) return "/";
  if (!absPath.startsWith(base + separator)) return absPath;
  return `/${absPath
    .slice(base.length + 1)
    .split(separator)
    .join("/")}`;
}
