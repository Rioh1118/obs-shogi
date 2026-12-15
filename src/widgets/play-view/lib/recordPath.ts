/**
 * 記録先のパスを、ツリーのルートからのパス（`/対局/xxx.kif`）にする。ルートの外なら絶対パスのまま。
 *
 * ルートを読み終えていない（`null`）ときも絶対パスのまま出す。空にすると、記録先が無いように見える。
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
