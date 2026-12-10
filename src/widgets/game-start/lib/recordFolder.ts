import type { FileTreeNode } from "@/entities/file-tree";
import { collectDirs } from "@/entities/file-tree/lib/collectDirs";

/**
 * 記録先の既定のフォルダ。ワークスペースの根の下。無ければ最初の対局で書き手が作る。
 *
 * 選んだフォルダは根からの相対パス（区切りは `/`、根は空文字）で持つ。記憶もこの形で残すので、
 * ワークスペースを開き直しても同じ場所を指す。
 */
export const RECORD_FOLDER = "対局";

export const FOLDER_GONE_MESSAGE = "このフォルダはありません。ほかのフォルダを選択してください";

export type FolderOption = { value: string; label: string };

function separatorOf(rootPath: string): string {
  return rootPath.includes("\\") && !rootPath.includes("/") ? "\\" : "/";
}

/** ツリーにあるフォルダの、根からの相対パス。根は空文字 */
function relativeDirs(tree: FileTreeNode): string[] {
  return collectDirs(tree, tree.path).map((dir) =>
    dir.value === tree.path ? "" : dir.label.replace(/\\/g, "/").replace(/^\//, ""),
  );
}

/**
 * 選択肢。先頭は `対局`（まだ無くても出す）、続いてツリーにあるフォルダを木の並びで。
 *
 * 選んでいるフォルダが消えていたら末尾に残す。選択の欄は選択肢に無い値を「選択してください」と描くので、
 * 何を選んでいて断られているのかが分からなくなる。
 */
export function folderOptions(tree: FileTreeNode | null, selected: string): FolderOption[] {
  const dirs = tree === null ? [] : relativeDirs(tree).filter((dir) => dir !== RECORD_FOLDER);
  const all = [RECORD_FOLDER, ...dirs];
  if (!all.includes(selected)) all.push(selected);
  return all.map((dir) => ({ value: dir, label: `/${dir}` }));
}

/**
 * 選んだフォルダがいま使えるか。`対局` は無くても作るので、いつも使える。
 *
 * ツリーを読み終えていないとき（`null`）は断らない。読む前に断ると、開いた直後に一瞬断りが出る。
 */
export function folderExists(folder: string, tree: FileTreeNode | null): boolean {
  if (folder === RECORD_FOLDER || tree === null) return true;
  return relativeDirs(tree).includes(folder);
}

/** 書き手へ渡す絶対パス。区切りは根のパスに揃える */
export function absoluteFolder(rootPath: string, folder: string): string {
  if (folder === "") return rootPath;
  const separator = separatorOf(rootPath);
  const base = rootPath.endsWith(separator) ? rootPath.slice(0, -1) : rootPath;
  return `${base}${separator}${folder.split("/").join(separator)}`;
}
