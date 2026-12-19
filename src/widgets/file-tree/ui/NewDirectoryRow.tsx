import NodeBox from "@/widgets/file-tree/ui/NodeBox";
import DirectoryToggleIcon from "@/widgets/file-tree/ui/DirectoryToggleIcon";
import FileIcon from "@/widgets/file-tree/ui/FileIcon";
import InlineNameEditor from "@/widgets/file-tree/ui/InlineNameEditor";
import { commitName, useFileTreeActions } from "@/entities/file-tree";

/** フォルダの作成で、名前を打つ行。`parentPath` の直下に作る */
function NewDirectoryRow({ parentPath, level }: { parentPath: string; level: number }) {
  const { cancelCreateDirectory, createNewDirectory, pushError } = useFileTreeActions();

  const handleCommit = (nextName: string) =>
    commitName(nextName, (name) => createNewDirectory(parentPath, name), cancelCreateDirectory);

  return (
    <NodeBox level={level} nodePath={null}>
      <DirectoryToggleIcon />
      <FileIcon type="folder" />
      <InlineNameEditor
        initialName=""
        selectMode="all"
        onCancel={cancelCreateDirectory}
        onCommit={handleCommit}
        onUnshowable={pushError}
      />
    </NodeBox>
  );
}

export default NewDirectoryRow;
