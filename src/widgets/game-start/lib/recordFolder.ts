import type { FileTreeNode } from "@/entities/file-tree";
import { relativeDirs } from "@/entities/file-tree/lib/relativeDir";
import type { FolderChoice } from "@/shared/ui/Form/FolderField";

/**
 * 記録先の既定のフォルダ。ワークスペースのルートの下。無ければ最初の対局で書き手が作る。
 *
 * 選んだフォルダはルートからの相対パス（区切りは `/`、ルートは空文字）で持つ。記憶もこの形で残すので、
 * ワークスペースを開き直しても同じ場所を指す。
 */
export const RECORD_FOLDER = "対局";

/** まだ無い `対局` に添える説明 */
const RECORD_FOLDER_NOTE = "最初の対局で作成します";

/**
 * 一覧に出すフォルダ。ツリーにあるフォルダを木の並びで。`対局` がまだ無ければ、
 * 説明を添えて先頭に出す（選べば最初の対局で書き手が作る）。
 *
 * 選んでいるフォルダが消えていても一覧には足さない。欄は一覧に無い値もそのまま見せ、断りは欄の下に出る
 */
export function folderOptions(tree: FileTreeNode | null): FolderChoice[] {
  const dirs = tree === null ? [] : relativeDirs(tree);
  const choices: FolderChoice[] = dirs.map((value) => ({ value }));
  return dirs.includes(RECORD_FOLDER)
    ? choices
    : [{ value: RECORD_FOLDER, note: RECORD_FOLDER_NOTE }, ...choices];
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
