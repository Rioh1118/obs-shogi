import { stringItems } from "@/shared/lib/stringItems";

export const MAX_KEPT_SAVE_DIRS = 10;

/**
 * `recents` から不正な値を削除して、`dir` を先頭に追加した一覧を返す。同じパスは1つにして、
 * `MAX_KEPT_SAVE_DIRS` 件までにする。
 *
 * `dir` はワークスペースからの相対パスで、ワークスペースのフォルダは `""` である。
 * 存在するかどうかは検査しない。
 */
export function rememberSaveDir(
  recents: readonly string[] | null | undefined,
  dir: string,
): string[] {
  const kept = readRecentSaveDirs(recents).filter((value) => value !== dir);
  return [dir, ...kept].slice(0, MAX_KEPT_SAVE_DIRS);
}

/**
 * 設定の一覧から、ワークスペースからの相対パスだけを `MAX_KEPT_SAVE_DIRS` 件まで返す。絶対パス、
 * `..` を含むパス、`\` を含むパス、重複したパスを削除する。
 */
export function readRecentSaveDirs(recents: readonly string[] | null | undefined): string[] {
  const seen = new Set<string>();
  return (stringItems(recents) ?? [])
    .filter((value) => {
      if (!isRelativeDir(value) || seen.has(value)) return false;
      seen.add(value);
      return true;
    })
    .slice(0, MAX_KEPT_SAVE_DIRS);
}

/** 設定の値が、ワークスペースからの相対パスの場合だけ、その値を返す。他の場合は `null` を返す */
export function readRememberedSaveDir(value: string | null | undefined): string | null {
  return typeof value === "string" && isRelativeDir(value) ? value : null;
}

function isRelativeDir(value: string): boolean {
  if (value === "") return true;
  if (value.startsWith("/") || value.endsWith("/") || value.includes("\\")) return false;
  if (/^[A-Za-z]:/.test(value)) return false;
  return value.split("/").every((part) => part !== "" && part !== "." && part !== "..");
}
