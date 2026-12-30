import { stringItems } from "@/shared/lib/stringItems";

export const MAX_RECENT_BOOKS = 5;

type StoredPaths = readonly string[] | null | undefined;

/**
 * `path` を先頭に追加した一覧を返す。同じパスは1つにして、`MAX_RECENT_BOOKS` 件までにする。
 * ファイルが存在するかどうかは検査しない。
 */
export function rememberBook(recents: StoredPaths, path: string): string[] {
  const others = (stringItems(recents) ?? []).filter((other) => other !== "" && other !== path);
  return [path, ...others].slice(0, MAX_RECENT_BOOKS);
}

/**
 * 設定の一覧から、ファイルの名前を取得できるパスを `MAX_RECENT_BOOKS` 件まで返す。重複したパスは
 * 削除する。ファイルが存在するかどうかは検査しない。
 */
export function readRecentBooks(recents: StoredPaths): string[] {
  const named = (stringItems(recents) ?? []).filter((path) => bookFileName(path) !== "");
  return [...new Set(named)].slice(0, MAX_RECENT_BOOKS);
}

const lastSeparator = (path: string) => Math.max(path.lastIndexOf("/"), path.lastIndexOf("\\"));

export function bookFileName(path: string): string {
  return path.slice(lastSeparator(path) + 1);
}

/**
 * パスから、ファイルの名前と直前の区切り文字を除いた部分を返す。区切り文字がない場合と、ルートの
 * 直下のファイルの場合は、空の文字列を返す
 */
export function bookParentPath(path: string): string {
  return path.slice(0, Math.max(0, lastSeparator(path)));
}
