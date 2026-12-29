import type { ReactNode } from "react";
import type { FileTreeNode } from "@/entities/file-tree";
import type { TreeRowState } from "@/widgets/file-tree/model/treeRowState";
import NewDirectoryRow from "@/widgets/file-tree/ui/NewDirectoryRow";
import TruncatedNotice from "@/widgets/file-tree/ui/TruncatedNotice";

export type RenderChild = (node: FileTreeNode, level: number, rows: TreeRowState) => ReactNode;

type Props = {
  folder: FileTreeNode;
  /** フォルダの直下の行の階層 */
  level: number;
  rows: TreeRowState;
  renderChild: RenderChild;
};

/** 開いているフォルダの直下の行。フォルダを作成している間は、先頭に名前の入力欄を表示する。 */
export default function FolderContents({ folder, level, rows, renderChild }: Props) {
  const isCreatingHere =
    rows.creatingDirParentPath === folder.path && rows.renamingPath !== folder.path;

  return (
    <>
      {isCreatingHere && <NewDirectoryRow parentPath={folder.path} level={level} />}
      {folder.children?.map((child) => renderChild(child, level, rows))}
      {folder.truncated && <TruncatedNotice level={level} />}
    </>
  );
}
