/**
 * ワークスペースからのパスを、`/` で開始して、`/` で区切る形式で返す。
 *
 * ワークスペースの外のパスと、`rootPath` が `null` の場合は、`absPath` をそのまま返す。
 */
export function recordPathLabel(absPath: string, rootPath: string | null): string {
  if (rootPath === null) return absPath;
  const separator = rootPath.includes("\\") && !rootPath.includes("/") ? "\\" : "/";
  const base = rootPath.endsWith(separator) ? rootPath.slice(0, -1) : rootPath;
  if (!absPath.startsWith(base + separator)) return absPath;
  return `/${absPath
    .slice(base.length + 1)
    .split(separator)
    .join("/")}`;
}
