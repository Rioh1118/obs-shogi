import { stringItems } from "@/shared/lib/stringItems";

export const MAX_RECENT_BOOKS = 5;

/**
 * `path` を先頭に追加した一覧を返す。同じパスは1つにして、`MAX_RECENT_BOOKS` 件までにする。
 * ファイルが存在するかどうかは検査しない。
 */
export function rememberBook(
  recents: readonly string[] | null | undefined,
  path: string,
): string[] {
  const kept = (stringItems(recents) ?? []).filter((value) => value.length > 0 && value !== path);

  return [path, ...kept].slice(0, MAX_RECENT_BOOKS);
}

/**
 * 設定の一覧から、ファイルの名前を取得できるパスを `MAX_RECENT_BOOKS` 件まで返す。重複したパスは
 * 削除する。ファイルが存在するかどうかは検査しない。
 */
export function readRecentBooks(recents: readonly string[] | null | undefined): string[] {
  const seen = new Set<string>();

  return (stringItems(recents) ?? [])
    .filter((value) => {
      if (bookFileName(value).length === 0 || seen.has(value)) return false;
      seen.add(value);
      return true;
    })
    .slice(0, MAX_RECENT_BOOKS);
}

export function bookFileName(path: string): string {
  const at = Math.max(path.lastIndexOf("/"), path.lastIndexOf("\\"));
  return at < 0 ? path : path.slice(at + 1);
}

/**
 * パスから、ファイルの名前と直前の区切り文字を除いた部分を返す。区切り文字がない場合と、ルートの
 * 直下のファイルの場合は、空の文字列を返す
 */
export function bookParentPath(path: string): string {
  const at = Math.max(path.lastIndexOf("/"), path.lastIndexOf("\\"));
  return at <= 0 ? "" : path.slice(0, at);
}
