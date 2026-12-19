/**
 * 最近使った場所として設定に残す本数。出すのは別に5件（`FolderField`）。
 *
 * 出す数より多く持つのは、ワークスペースを切り替えた先に無いフォルダで5件が埋まっても、
 * 戻ったときに一覧が空にならないようにするため（仕様 `create-file.md` の「最近使った場所」）。
 */
export const MAX_KEPT_SAVE_DIRS = 10;

/**
 * 最近使った場所の並びに `dir` を先頭で足して返す。同じ場所は重ねず先頭へ持ち上げる。
 *
 * 値はワークスペースからの相対パス。ワークスペース自身は `""` で、これも1つの場所として持つ。
 * 存在は検査しない。いまのツリーに無いものを出さないのは読む側（`readRecentSaveDirs`）。
 */
export function rememberSaveDir(
  recents: readonly string[] | null | undefined,
  dir: string,
): string[] {
  const kept = readRecentSaveDirs(recents).filter((value) => value !== dir);
  return [dir, ...kept].slice(0, MAX_KEPT_SAVE_DIRS);
}

/**
 * 設定に残っている並びを、相対パスとして読める形へ濾す。
 *
 * 設定ファイルは利用者も書くので、絶対パス・`..` を含むパス・`\` の区切りを落とす。
 * 残すと、ワークスペースの外を指す値が一覧の行として出る。本数の上限も読む側で掛ける。
 */
export function readRecentSaveDirs(recents: readonly string[] | null | undefined): string[] {
  const seen = new Set<string>();
  return (recents ?? [])
    .filter((value) => {
      if (!isRelativeDir(value) || seen.has(value)) return false;
      seen.add(value);
      return true;
    })
    .slice(0, MAX_KEPT_SAVE_DIRS);
}

/**
 * 設定に残った「前回この欄で作った場所」を、相対パスとして読めるときだけ返す。
 * 相対パスとして読めない値は、記憶が無いものとして扱う。
 */
export function readRememberedSaveDir(value: string | null | undefined): string | null {
  return typeof value === "string" && isRelativeDir(value) ? value : null;
}

/** ワークスペースからの相対パスか。区切りは `/`（`relativeDirs` が作る形） */
function isRelativeDir(value: string): boolean {
  if (value === "") return true;
  if (value.startsWith("/") || value.endsWith("/") || value.includes("\\")) return false;
  if (/^[A-Za-z]:/.test(value)) return false;
  return value.split("/").every((part) => part !== "" && part !== "." && part !== "..");
}
