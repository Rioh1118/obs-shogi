import { isProjectRoot, useFileTree, type FileTreeNode } from "@/entities/file-tree";
import { revealFailureNotice } from "@/features/settings/lib/engineFilesNotices";
import { revealInFileManager } from "@/shared/api/shell/revealInFileManager";
import { useNotify } from "@/shared/lib/notification/useNotifications";
import { useCopyText } from "@/shared/lib/useCopyText";
import ContextMenu, { type ContextMenuItem } from "@/widgets/file-tree/ui/ContextMenu";

type Props = {
  menu: { node: FileTreeNode; x: number; y: number };
  onDelete: (node: FileTreeNode) => void;
};

/** 行の右クリックのメニュー。ワークスペースの行には、「削除」を表示しない。 */
export default function RowMenu({ menu: { node, x, y }, onDelete }: Props) {
  const { fileTree, startInlineRename, closeContextMenu } = useFileTree();
  const { notify } = useNotify();
  const copy = useCopyText();

  const reveal = async () => {
    const revealed = await revealInFileManager(node.path);
    if (revealed.success) return;
    console.error("[file-tree] 場所を開けなかった", node.path, revealed.error);
    notify(revealFailureNotice("場所", node.path));
  };

  const copyPath = async () => {
    await copy(node.path, "パスをコピーできませんでした");
  };

  const items: ContextMenuItem[] = [
    { label: "名前を変更", onClick: () => startInlineRename(node) },
    { label: "場所を開く", onClick: reveal },
    { label: "パスをコピー", onClick: copyPath },
  ];
  if (!isProjectRoot(node.path, fileTree)) {
    items.push({ label: "削除", danger: true, onClick: () => onDelete(node) });
  }

  return <ContextMenu x={x} y={y} items={items} onClose={closeContextMenu} />;
}
