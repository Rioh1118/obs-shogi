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
import { revealFailureNotice } from "@/features/settings/lib/aiLibraryNotices";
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

/**
 * 失敗の通知の見出し。何が落ちたかで決める。
 *
 * 「ファイル操作に失敗しました」を一律に出すと、通っている操作まで失敗したと読める。
 * ルート改名で設定だけ書けなかった場合、ディスク上の名前はもう変わっているので、
 * 利用者は見出しを読んで「改名されなかった」と受け取り、食い違いに気づけない。
 */
function failureHeading(failure: FileTreeFailure, operationCompleted: boolean): string {
  if (isOperationAlreadyCommitted(failure.error.code)) return "設定に保存できませんでした";
  return operationCompleted ? "一覧を取り直せませんでした" : "ファイル操作に失敗しました";
}

/**
 * ドラッグを始める条件。部品の外に置く。描くたびに作ると `useSensor` が別の値を返し、
 * `DndContext` を読む全行（`useDraggable` / `useDroppable`）がツリーの描き直しのたびに描き直る
 */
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

  // **`useGame()` を読まない。** 盤の state を購読すると、盤を1手動かすだけでツリーの全行が描き直る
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

  // ルートそのものが読めないとき、この widget の中に復帰路が無い。
  // 読み直しても同じ場所を見にいくだけなので、選び直せる場所へ送る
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
  // 読み直しの引き金になった失敗。読み込みを始めると reducer が `error` を
  // 落とすので、これが無いと押した瞬間に通知が消えて何も伝わらないまま終わる。
  // `isLoading` では代用できない。ツリーはファイル操作のたびに読み直され、
  // そのすべてで通知を出すことになる
  const [retriedFrom, setRetriedFrom] = useState<FileTreeFailure | null>(null);
  // 読み直しの引き金が操作の失敗だったか。読み直しが落ちると `error` は `reload` へ
  // 化けるので、これを覚えていないと失敗した操作を「完了しました」と断言する。
  // `retriedFrom` は読み直しが終わると捨てるので、そちらでは代用できない
  const [retriedFromOperation, setRetriedFromOperation] = useState(false);

  // ツリーを読み直す。失敗した操作そのものはやり直さない。
  // 何をしようとしていたかは、失敗を積んだ側（provider）に残っていない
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

  // 読み直しが終わって新しい失敗が来ていれば、そちらが今の状態
  const shownError = error ?? retriedFrom;

  // 「操作は完了した」と言えるのは、利用者の操作の直後に読み直しが落ちたときだけ。
  // 操作の失敗から「もう一度読み込む」を押して、その読み直しも落ちた場合も
  // `from` は `reload` になる。`retriedFromOperation` で外さないと、失敗した操作を
  // 「完了しました」と断言する
  const operationCompleted = shownError?.from === "reload" && !retriedFromOperation;

  // 閉じるときは引き金にした失敗も落とす。clearError だけだと、読み直しの最中は
  // retriedFrom が残って表示が閉じず、Escape とオーバーレイが黙って効かなくなる
  const dismissError = useCallback(() => {
    setRetriedFrom(null);
    setRetriedFromOperation(false);
    clearError();
  }, [clearError]);

  const handleConfirmDelete = useCallback(async () => {
    if (!pendingDelete) return;
    setIsDeleting(true);
    try {
      await deleteNode(pendingDelete); // async-result-ignored: 失敗は deleteNode が通知へ積む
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

      await moveNode(node, destDir); // async-result-ignored: 失敗は moveNode が通知へ積む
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

  // 失敗はツリーの取得とファイル操作の両方が同じ `error` に積まれる。
  // 見せ方を分けるのはツリーが残っているかどうかで、ツリーがあるなら
  // 消さずに残す。消すと、そこからの操作が全部できなくなって復帰路まで失う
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
              {/* 隣に出る `FileTreeErrorNotice` の fallback と同じ軸で書く。
                  同じスロットに排他で出るので、押すたびに大きさが変わると読み違える */}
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
          {/* 操作は通っていて一覧だけが古い場合、「失敗しました」とだけ出すと
              操作が失敗したと読める。何が起きたかを先に書く */}
          <div className="file-tree__failure">
            {operationCompleted && (
              <p className="file-tree__reloadNote">
                操作は完了しましたが、一覧を取り直せませんでした。
              </p>
            )}
            {/* ツリーが残っていても、そのルートが実在しないことはある
                （ルート改名でディスクだけ通り、設定の書き込みが落ちた場合）。
                `hasTree` で逃げ道を切ると、その一番抜けにくい状態でだけ
                「閉じる」しか出ない */}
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
