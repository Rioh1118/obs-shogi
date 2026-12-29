import { useCallback, useRef } from "react";
import { pickDirectory } from "@/shared/api/picker/pickDirectory";
import { getBaseName } from "@/shared/lib/path";
import type { FolderPickOutcome } from "@/shared/ui/Form/useFolderPick";
import {
  HIDDEN_FOLDER_MESSAGE,
  outsideWorkspaceMessage,
  pickFailedMessage,
} from "@/shared/ui/Form/folderFieldText";
import { describeFsError } from "@/entities/file-tree/api/error";
import { placePickedFolder } from "@/entities/file-tree/lib/pickedFolder";
import { absoluteDir, relativeDirs } from "@/entities/file-tree/lib/relativeDir";
import { useFileTree } from "@/entities/file-tree/model/useFileTree";

/**
 * OS のダイアログでフォルダを選択する関数を返す。`label` は入力欄のラベルである。関数には、最初に
 * 表示するフォルダの相対パスを渡す。
 *
 * 選択した後に、ファイルツリーを取得し直して照合する。選択を取り消した場合と、待っている間に
 * ワークスペースが変わった場合は `cancelled`、使用できないフォルダの場合と、ファイルツリーを
 * 取得し直せなかった場合は、`refused` と利用者に表示する文を返す。
 */
export function usePickFolder(label: string): (dir: string) => Promise<FolderPickOutcome> {
  const { fileTree, refreshTree } = useFileTree();
  const latestTreeRef = useRef(fileTree);
  latestTreeRef.current = fileTree;

  return useCallback(
    async (dir: string): Promise<FolderPickOutcome> => {
      if (!fileTree) return { kind: "cancelled" };
      const rootPath = fileTree.path;
      const openAt = relativeDirs(fileTree).includes(dir) ? absoluteDir(rootPath, dir) : rootPath;

      const picked = await pickDirectory(`${label}を選択してください`, openAt);
      if (picked === null) return { kind: "cancelled" };
      if (latestTreeRef.current?.path !== rootPath) return { kind: "cancelled" };

      const refreshed = await refreshTree();
      if (!refreshed.success) {
        return {
          kind: "refused",
          message: pickFailedMessage(label, describeFsError(refreshed.error.code)),
        };
      }
      const tree = refreshed.data;
      if (tree === null) return { kind: "cancelled" };

      const placed = placePickedFolder(tree, picked);
      switch (placed.kind) {
        case "inside":
          return { kind: "chosen", value: placed.dir };
        case "hidden":
          return { kind: "refused", message: HIDDEN_FOLDER_MESSAGE };
        case "outside": {
          const rootName = getBaseName(rootPath) || rootPath;
          return { kind: "refused", message: outsideWorkspaceMessage(picked, rootName) };
        }
      }
    },
    [fileTree, label, refreshTree],
  );
}
