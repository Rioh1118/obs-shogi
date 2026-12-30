import type { MouseEvent } from "react";
import { FilePlus2, FolderPlus } from "lucide-react";
import { useFileTreeActions } from "@/entities/file-tree";
import { useURLParams } from "@/shared/lib/router/useURLParams";
import IconButton from "@/shared/ui/IconButton";

/** `dirPath` のフォルダの中に、棋譜とフォルダを作成するボタン。押しても、フォルダを開閉しない。 */
export default function TreeNodeActions({ dirPath }: { dirPath: string }) {
  const { startCreateDirectory } = useFileTreeActions();
  const { openModal } = useURLParams();

  const handleCreateFile = (e: MouseEvent) => {
    e.stopPropagation();
    openModal("create-file", { dir: dirPath }, { replace: false });
  };

  const handleCreateDirectory = (e: MouseEvent) => {
    e.stopPropagation();
    startCreateDirectory(dirPath);
  };

  return (
    <>
      <IconButton
        onClick={handleCreateFile}
        title="新しいファイルを作成"
        ariaLabel="新しいファイルを作成"
      >
        <FilePlus2 size={16} />
      </IconButton>
      <IconButton
        onClick={handleCreateDirectory}
        title="新しいフォルダを作成"
        ariaLabel="新しいフォルダを作成"
      >
        <FolderPlus size={16} />
      </IconButton>
    </>
  );
}
