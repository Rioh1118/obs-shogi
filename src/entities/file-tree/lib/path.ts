function trimTrailingSeparators(path: string): string {
  return path.replace(/[\\/]+$/, "");
}

/**
 * `targetPath` が `basePath` と同じパス、またはその下のパスである場合に真を返す。区切りの文字は
 * `/` と `\` の両方を使用できる
 */
export function isSameOrDescendantPath(
  targetPath: string | null | undefined,
  basePath: string,
): boolean {
  if (!targetPath) return false;

  const target = trimTrailingSeparators(targetPath);
  const base = trimTrailingSeparators(basePath);

  return target === base || target.startsWith(`${base}/`) || target.startsWith(`${base}\\`);
}

/**
 * `targetPath` の先頭の `oldBasePath` を `newBasePath` に置き換えたパスを返す。`targetPath` が
 * `oldBasePath` と同じパスでも、その下のパスでもない場合は `null` を返す
 */
export function remapSubtreePath(
  targetPath: string | null | undefined,
  oldBasePath: string,
  newBasePath: string,
): string | null {
  if (!targetPath) return null;

  const target = trimTrailingSeparators(targetPath);
  const oldBase = trimTrailingSeparators(oldBasePath);
  const newBase = trimTrailingSeparators(newBasePath);

  if (target === oldBase) return newBase;

  if (target.startsWith(`${oldBase}/`) || target.startsWith(`${oldBase}\\`)) {
    return `${newBase}${target.slice(oldBase.length)}`;
  }

  return null;
}

/** パスの区切りの文字を返す。`\` だけを使用しているパスは Windows のパスとして処理する */
export function separatorOf(path: string): "/" | "\\" {
  return path.includes("\\") && !path.includes("/") ? "\\" : "/";
}
