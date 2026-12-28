import type { FileTreeNode } from "@/entities/file-tree";
import { relativeDirs } from "@/entities/file-tree/lib/relativeDir";
import type { FolderChoice } from "@/shared/ui/Form/FolderField";

export const RECORD_FOLDER = "対局";

const RECORD_FOLDER_NOTE = "最初の対局で作成します";

/** 記録先の選択肢を返す。`RECORD_FOLDER` は、フォルダがない場合も、説明を追加して先頭に含める。 */
export function folderOptions(tree: FileTreeNode | null): FolderChoice[] {
  const dirs = tree === null ? [] : relativeDirs(tree);
  const choices: FolderChoice[] = dirs.map((value) => ({ value }));
  return dirs.includes(RECORD_FOLDER)
    ? choices
    : [{ value: RECORD_FOLDER, note: RECORD_FOLDER_NOTE }, ...choices];
}

/** 記録先に使用できるかどうかを返す。`RECORD_FOLDER` と、`tree` が `null` の場合は true である。 */
export function folderExists(folder: string, tree: FileTreeNode | null): boolean {
  if (folder === RECORD_FOLDER || tree === null) return true;
  return relativeDirs(tree).includes(folder);
}
