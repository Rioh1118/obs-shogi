import { useMemo } from "react";
import { DndContext } from "@dnd-kit/core";
import { useFileTree } from "@/entities/file-tree";
import { useLoadedKifuPath } from "@/entities/game";
import { useOpenSettings } from "@/features/settings/model/useOpenSettings";
import Button from "@/shared/ui/Button/Button";
import Spinner from "@/shared/ui/Spinner";
import { treeRowStateOf } from "@/widgets/file-tree/model/treeRowState";
import { useDeleteConfirm } from "@/widgets/file-tree/model/useDeleteConfirm";
import { useFailureRetry } from "@/widgets/file-tree/model/useFailureRetry";
import { useTreeDrag } from "@/widgets/file-tree/model/useTreeDrag";
import DeleteNodeDialog from "@/widgets/file-tree/ui/DeleteNodeDialog";
import FileTreeErrorNotice from "@/widgets/file-tree/ui/FileTreeErrorNotice";
import NameTooltip from "@/widgets/file-tree/ui/NameTooltip";
import RootNode from "@/widgets/file-tree/ui/RootNode";
import RowMenu from "@/widgets/file-tree/ui/RowMenu";
import ScrollDropZone from "@/widgets/file-tree/ui/ScrollDropZone";
import TreeFailureDialog from "@/widgets/file-tree/ui/TreeFailureDialog";
import "@/widgets/file-tree/ui/FileTree.scss";

function FileTree() {
  const {
    fileTree,
    isLoading,
    menu,
    selectedNode,
    activeKifuPath,
    renamingPath,
    creatingDirParentPath,
    expandedNodes,
  } = useFileTree();
  const loadedAbsPath = useLoadedKifuPath();
  const openSettings = useOpenSettings();
  const dndProps = useTreeDrag();
  const { failure, isOperationCompleted, retry, dismiss } = useFailureRetry();
  const deletion = useDeleteConfirm();

  const rows = useMemo(
    () =>
      treeRowStateOf(
        { selectedNode, activeKifuPath, renamingPath, creatingDirParentPath, expandedNodes },
        loadedAbsPath,
      ),
    [
      selectedNode,
      activeKifuPath,
      renamingPath,
      creatingDirParentPath,
      expandedNodes,
      loadedAbsPath,
    ],
  );

  const chooseWorkspace = {
    label: "ワークスペースを選択し直す",
    run: () => openSettings("workspace"),
  };

  const failureNotice = failure && (
    <FileTreeErrorNotice
      error={failure.error}
      onRetry={retry}
      onDismiss={fileTree ? dismiss : undefined}
      isRetrying={isLoading}
      fallback={chooseWorkspace}
    />
  );

  const renderTree = () => {
    if (fileTree) return <RootNode key="root" node={fileTree} rows={rows} />;
    if (isLoading) return <Spinner />;
    if (failureNotice) return <div className="file-tree__failure">{failureNotice}</div>;
    return (
      <div className="file-tree__empty">
        <p>ファイルツリーがありません</p>
        <Button tone="accent" onClick={chooseWorkspace.run}>
          {chooseWorkspace.label}
        </Button>
      </div>
    );
  };

  return (
    <div className="file-tree">
      <DndContext {...dndProps}>
        <ScrollDropZone rootPath={fileTree?.path ?? null}>
          {renderTree()}
          {menu && <RowMenu menu={menu} onDelete={deletion.request} />}
        </ScrollDropZone>
      </DndContext>

      {failure && fileTree && (
        <TreeFailureDialog
          failure={failure}
          isOperationCompleted={isOperationCompleted}
          onClose={dismiss}
        >
          {failureNotice}
        </TreeFailureDialog>
      )}
      {deletion.target && (
        <DeleteNodeDialog
          node={deletion.target}
          isDeleting={deletion.isDeleting}
          onConfirm={deletion.confirm}
          onCancel={deletion.cancel}
        />
      )}
      <NameTooltip />
    </div>
  );
}

export default FileTree;
