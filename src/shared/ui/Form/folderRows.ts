import { folderLabel, matchFolder, type MatchRange } from "@/shared/lib/folderMatch";

export type Separator = "/" | "\\";

/** 一覧に表示するフォルダ。`value` は、ワークスペースからの、`/` で区切った相対パスで、ワークスペースのフォルダは空文字列 */
export type FolderChoice = {
  value: string;
  /** 行の右に表示する説明 */
  note?: string;
};

export type FolderRow = FolderChoice & {
  /** 表示するパス。`Separator` で区切る */
  text: string;
  /** `text` のうち、入力した文字列と一致した範囲 */
  ranges: readonly MatchRange[];
};

export type FolderSection = { key: string; heading: string; rows: FolderRow[] };

const MAX_RECENT_ROWS = 5;

function rowsFor(
  folders: readonly FolderChoice[],
  query: string,
  separator: Separator,
): FolderRow[] {
  const rows: FolderRow[] = [];
  for (const folder of folders) {
    const text = folderLabel(folder.value, separator);
    const ranges = matchFolder(query, text);
    if (ranges !== null) rows.push({ ...folder, text, ranges });
  }
  return rows;
}

/** `recent` のうち、`folders` にあるフォルダを、重複を除いて、最大で `MAX_RECENT_ROWS` 件返す。 */
export function recentFolders(
  folders: readonly FolderChoice[],
  recent: readonly string[],
): FolderChoice[] {
  const byValue = new Map(folders.map((folder) => [folder.value, folder]));
  return [...new Set(recent)]
    .flatMap((value) => byValue.get(value) ?? [])
    .slice(0, MAX_RECENT_ROWS);
}

/** 一覧の見出しと行を返す。`query` が空の場合は全部のフォルダ、空ではない場合は一致したフォルダだけにする。 */
export function folderSections(
  folders: readonly FolderChoice[],
  recent: readonly FolderChoice[],
  query: string,
  separator: Separator,
): FolderSection[] {
  if (query.trim().length > 0) {
    const rows = rowsFor(folders, query, separator);
    const heading = rows.length === 0 ? "当たるフォルダはありません" : `${rows.length} 件`;
    return [{ key: "hits", heading, rows }];
  }
  const all = {
    key: "all",
    heading: `すべてのフォルダ（${folders.length}）`,
    rows: rowsFor(folders, "", separator),
  };
  if (recent.length === 0) return [all];
  return [{ key: "recent", heading: "最近使った場所", rows: rowsFor(recent, "", separator) }, all];
}
