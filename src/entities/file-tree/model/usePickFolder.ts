import { useCallback, useRef } from "react";
import { pickDirectory } from "@/shared/api/picker/pickDirectory";
import { getBaseName } from "@/shared/lib/path";
import type { FolderPickOutcome } from "@/shared/ui/Form/FolderField";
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
 * フォルダの欄の「選択…」の流れ（仕様 `save-folder.md` の「「選択…」のボタン」）。
 *
 * OS のフォルダ選択を今の値の場所で開き、選んだらツリーを読み直してから照らす。読み直すのは、
 * OS の画面で作ったばかりのフォルダがツリーの監視（変化が止んでから 0.8 秒待つ）より先に届くため。
 *
 * @param label 欄のラベル。OS の画面の題と、読み直せなかったときの断りに使う
 */
export function usePickFolder(label: string): (dir: string) => Promise<FolderPickOutcome> {
  const { fileTree, refreshTree } = useFileTree();
  // OS の画面を待つ間に替わったワークスペースを、押した時のツリーと比べるため
  const latestTreeRef = useRef(fileTree);
  latestTreeRef.current = fileTree;

  return useCallback(
    async (dir: string): Promise<FolderPickOutcome> => {
      if (!fileTree) return { kind: "cancelled" };
      const rootPath = fileTree.path;
      // 今の値がツリーに無い（まだ無い `対局`、消えたフォルダ）ならワークスペース自身で開く
      const openAt = relativeDirs(fileTree).includes(dir) ? absoluteDir(rootPath, dir) : rootPath;

      const picked = await pickDirectory(`${label}を選択してください`, openAt);
      if (picked === null) return { kind: "cancelled" };
      // 待つ間にワークスペースが替わっていたら、選んだ場所は別のワークスペースの話。
      // 読み直しもしない。`refreshTree` は押した時のルートを読むので、新しいワークスペースのツリーを古いもので上書きする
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
