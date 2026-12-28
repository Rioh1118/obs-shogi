import RootNode from "@/widgets/file-tree/ui/RootNode";
import { treeRowStateOf } from "@/widgets/file-tree/model/treeRowState";
import { useLoadedKifuPath } from "@/entities/game";
import "@/widgets/file-tree/ui/FileTree.scss";
import ContextMenu from "@/widgets/file-tree/ui/ContextMenu";
import NameTooltip from "@/widgets/file-tree/ui/NameTooltip";
import { useOpenSettings } from "@/features/settings/model/useOpenSettings";
import { useCallback, useMemo, useState } from "react";
import { buildNodeMap, canMoveInto, DROP_ID, type DropData } from "@/widgets/file-tree/lib/dnd";
import {
  closestCenter,
  DndContext,
  PointerSensor,
  pointerWithin,
  useSensor,
  useSensors,
  type CollisionDetection,
  type DragEndEvent,
  type DragStartEvent,
} from "@dnd-kit/core";
import ScrollDropZone from "@/widgets/file-tree/ui/ScrollDropZone";
import { isOperationAlreadyCommitted, isProjectRoot, useFileTree } from "@/entities/file-tree";
import Spinner from "@/shared/ui/Spinner";
import Button from "@/shared/ui/Button/Button";
import ConfirmDialog from "@/shared/ui/ConfirmDialog";
import Modal from "@/shared/ui/Modal";
import FileTreeErrorNotice from "@/widgets/file-tree/ui/FileTreeErrorNotice";
import type { FileTreeFailure, FileTreeNode } from "@/entities/file-tree";
import { revealFailureNotice } from "@/features/settings/lib/engineFilesNotices";
import { revealInFileManager } from "@/shared/api/shell/revealInFileManager";
import { useCopyText } from "@/shared/lib/useCopyText";
import { useNotify } from "@/shared/lib/notification/useNotifications";

const collisionDetection: CollisionDetection = (args) => {
  const collisions = pointerWithin(args);

  if (collisions.length > 1) {
    const withoutBlank = collisions.filter((c) => c.id !== DROP_ID.blank);
    if (withoutBlank.length) return withoutBlank;
  }

  return collisions.length ? collisions : closestCenter(args);
};

function failureHeading(failure: FileTreeFailure, operationCompleted: boolean): string {
  if (isOperationAlreadyCommitted(failure.error.code)) return "設定に保存できませんでした";
  return operationCompleted ? "一覧を取り直せませんでした" : "ファイル操作に失敗しました";
}

// `@dnd-kit/core` の `useSensor` は、options の参照が変わると別の値を返す。
// その結果、`DndContext` の値を読み取る全部の行を再レンダーする。
const POINTER_SENSOR_OPTIONS = { activationConstraint: { distance: 6 } };

function FileTree() {
  const {
    fileTree,
    isLoading,
    menu,
    error,
    selectedNode,
    activeKifuPath,
    renamingPath,
    creatingDirParentPath,
    expandedNodes,
    deleteNode,
    moveNode,
    closeContextMenu,
    startInlineRename,
    clearError,
    refreshTree,
  } = useFileTree();

  const loadedAbsPath = useLoadedKifuPath();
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

  const openSettings = useOpenSettings();
  const { notify } = useNotify();
  const copy = useCopyText();

  const chooseWorkspace = useMemo(
    () => ({
      label: "ワークスペースを選択し直す",
      run: () => openSettings("workspace"),
    }),
    [openSettings],
  );

  const nodeMap = useMemo(() => buildNodeMap(fileTree), [fileTree]);

  const sensors = useSensors(useSensor(PointerSensor, POINTER_SENSOR_OPTIONS));

  const [activePath, setActivePath] = useState<string | null>(null);
  const [pendingDelete, setPendingDelete] = useState<FileTreeNode | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const [retriedFrom, setRetriedFrom] = useState<FileTreeFailure | null>(null);
  const [retriedFromOperation, setRetriedFromOperation] = useState(false);

  const handleRetry = useCallback(async () => {
    setRetriedFrom(error);
    if (error?.from === "operation") setRetriedFromOperation(true);
    try {
      const res = await refreshTree();
      if (res.success) setRetriedFromOperation(false);
    } finally {
      setRetriedFrom(null);
    }
  }, [error, refreshTree]);

  const shownError = error ?? retriedFrom;

  const operationCompleted = shownError?.from === "reload" && !retriedFromOperation;

  const dismissError = useCallback(() => {
    setRetriedFrom(null);
    setRetriedFromOperation(false);
    clearError();
  }, [clearError]);

  const handleConfirmDelete = useCallback(async () => {
    if (!pendingDelete) return;
    setIsDeleting(true);
    try {
      await deleteNode(pendingDelete); // async-result-ignored: 失敗は `error` に保持して、この画面が表示する
    } finally {
      setIsDeleting(false);
      setPendingDelete(null);
    }
  }, [pendingDelete, deleteNode]);

  const onDragStart = (e: DragStartEvent) => {
    setActivePath(String(e.active.id));
  };

  const onDragCancel = () => {
    setActivePath(null);
  };

  const onDragEnd = async (e: DragEndEvent) => {
    try {
      const srcPath = String(e.active.id);

      const overData = e.over?.data.current as DropData | undefined;
      const destDir = overData?.destDir ?? fileTree?.path;
      if (!destDir) return;

      const node = nodeMap.get(srcPath);
      if (!node || !canMoveInto(node, destDir)) return;

      await moveNode(node, destDir); // async-result-ignored: 失敗は `error` または `conflict` に保持して、画面またはダイアログが表示する
    } finally {
      setActivePath(null);
    }
  };

  const revealNode = async (node: FileTreeNode) => {
    const revealed = await revealInFileManager(node.path);
    if (revealed.success) return;
    console.error("[file-tree] 場所を開けなかった", node.path, revealed.error);
    notify(revealFailureNotice("場所", node.path));
  };

  const copyNodePath = (node: FileTreeNode) => copy(node.path, "パスをコピーできませんでした");

  const isRoot = !!menu && isProjectRoot(menu.node.path, fileTree);

  const items = menu
    ? [
        { label: "名前を変更", onClick: () => startInlineRename(menu.node) },
        { label: "場所を開く", onClick: () => revealNode(menu.node) },
        { label: "パスをコピー", onClick: () => copyNodePath(menu.node) },
        ...(isRoot
          ? []
          : [
              {
                label: "削除",
                danger: true,
                onClick: () => {
                  setPendingDelete(menu.node);
                },
              },
            ]),
      ]
    : [];

  const hasTree = !!fileTree;

  return (
    <div className={`file-tree ${activePath ? "file-tree--dragging" : ""}`}>
      <DndContext
        sensors={sensors}
        collisionDetection={collisionDetection}
        onDragStart={onDragStart}
        onDragCancel={onDragCancel}
        onDragEnd={onDragEnd}
      >
        <ScrollDropZone rootPath={fileTree?.path ?? null}>
          {isLoading && !hasTree ? (
            <Spinner />
          ) : shownError && !hasTree ? (
            <div className="file-tree__failure">
              <FileTreeErrorNotice
                error={shownError.error}
                onRetry={handleRetry}
                isRetrying={isLoading}
                fallback={chooseWorkspace}
              />
            </div>
          ) : !hasTree ? (
            <div className="file-tree__empty">
              <p>ファイルツリーがありません</p>
              <Button tone="accent" onClick={chooseWorkspace.run}>
                {chooseWorkspace.label}
              </Button>
            </div>
          ) : (
            <RootNode key={"root"} node={fileTree} rows={rows} />
          )}
          {menu && <ContextMenu x={menu.x} y={menu.y} items={items} onClose={closeContextMenu} />}
        </ScrollDropZone>
      </DndContext>

      {shownError && hasTree && (
        <Modal
          label={failureHeading(shownError, operationCompleted)}
          size="sm"
          scroll="content"
          onClose={dismissError}
        >
          <div className="file-tree__failure">
            {operationCompleted && (
              <p className="file-tree__reloadNote">
                操作は完了しましたが、一覧を取り直せませんでした。
              </p>
            )}
            <FileTreeErrorNotice
              error={shownError.error}
              onRetry={handleRetry}
              onDismiss={dismissError}
              isRetrying={isLoading}
              fallback={chooseWorkspace}
            />
          </div>
        </Modal>
      )}
      {pendingDelete && (
        <ConfirmDialog
          title={
            pendingDelete.isDirectory
              ? `「${pendingDelete.name}」フォルダを削除しますか？`
              : `「${pendingDelete.name}」を削除しますか？`
          }
          subtitle={
            pendingDelete.isDirectory
              ? "フォルダ内のファイルもすべて完全に削除されます。この操作は取り消せません。"
              : "ファイルは完全に削除されます。この操作は取り消せません。"
          }
          isLoading={isDeleting}
          onConfirm={handleConfirmDelete}
          onCancel={() => setPendingDelete(null)}
        />
      )}
      <NameTooltip />
    </div>
  );
}

export default FileTree;
