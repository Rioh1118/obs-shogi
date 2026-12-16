import NodeBox from "./NodeBox";
import DirectoryToggleIcon from "./DirectoryToggleIcon";
import FileIcon from "./FileIcon";
import InlineNameEditor from "./InlineNameEditor";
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
