import { memo, useCallback, useState } from "react";
import { useLocation } from "react-router";
import { useFileTree } from "@/entities/file-tree";
import { isRaisedFromModal } from "@/features/file-conflict/lib/isRaisedFromModal";
import { useURLParams } from "@/shared/lib/router/useURLParams";
import { Ok } from "@/shared/lib/result";
import {
  AppErrorBoundary,
  BOUNDARY_LABELS,
  type ErrorBoundaryView,
} from "@/shared/ui/AppErrorBoundary";
import { ErrorFallbackAction, RETRY_LABEL } from "@/shared/ui/error-fallback/ErrorFallbackBody";
import { FloatingErrorFallback } from "@/shared/ui/error-fallback/FloatingErrorFallback";
import CreateFileModal from "@/features/create-file/ui/CreateFileModal";
import { useOpenCreatedKifu } from "@/features/create-file/model/useOpenCreatedKifu";
import SfenKifuCreateModal from "@/features/create-file/ui/SfenKifuCreateModal";
import FileConflictDialog from "@/features/file-conflict/ui/FileConflictDialog";
import { FileSearchModal } from "@/features/file-search";
import KifuHeaderModal from "@/features/edit-kifu-header/ui/KifuHeaderModal";
import { KifuReadErrorDialog } from "@/features/kifu-read-error";
import PositionSearchModal from "@/features/position-search/ui/PositionSearchModal";
import SettingsModal from "@/features/settings/ui/SettingsModal";
import StudyPositionSaveModal from "@/features/study-position-save/ui/StudyPositionSaveModal";
import StudyPositionsManagerModal from "@/features/study-positions-manager/ui/StudyPositionsManagerModal";
import { GameStartModal } from "@/widgets/game-start";
import GameOverModal from "@/widgets/play-view/ui/GameOverModal";

function useModalLayerResetKeys(): readonly unknown[] {
  const { conflict, kifuError } = useFileTree();
  const { key } = useLocation();
  return [key, conflict, kifuError];
}

function ModalLayerErrorFallback(view: ErrorBoundaryView) {
  const { conflict, kifuError, closeConflict, clearKifuError } = useFileTree();
  const [dropped, setDropped] = useState<string | null>(null);

  const hasStandingNotice = conflict !== null || kifuError !== null;

  const dropLabel = conflict !== null ? "待っている操作を取り消す" : "知らせを閉じる";

  const handleDrop = () => {
    setDropped(
      conflict === null
        ? "知らせを閉じました。"
        : "待っていた操作を取り消しました。もう一度やり直してください。",
    );
    closeConflict();
    clearKifuError();
  };

  return (
    <FloatingErrorFallback
      {...view}
      hint={
        hasStandingNotice
          ? `出しかけの知らせが原因のことがあります。「${dropLabel}」を押してから「${RETRY_LABEL}」を押してください。`
          : `別の操作からやり直してから「${RETRY_LABEL}」を押してください。`
      }
      extraActions={
        hasStandingNotice && (
          <ErrorFallbackAction secondary onClick={handleDrop}>
            {dropLabel}
          </ErrorFallbackAction>
        )
      }
      afterAction={dropped && <p className="error-fallback__hint">{dropped}</p>}
    />
  );
}

const UrlModals = memo(function UrlModals() {
  return (
    <>
      <CreateFileModal />
      <SfenKifuCreateModal />
      <SettingsModal />
      <PositionSearchModal />
      <StudyPositionSaveModal />
      <StudyPositionsManagerModal />
      <FileSearchModal />
      <KifuHeaderModal />
      <GameStartModal />
      <GameOverModal />
    </>
  );
});

function ModalLayerContent() {
  const { conflict, kifuError, closeConflict, resolveConflictByRename, clearKifuError } =
    useFileTree();
  const { params, closeModal } = useURLParams();
  const openCreatedKifu = useOpenCreatedKifu();

  const fromModal = conflict ? isRaisedFromModal(conflict.request) : false;

  const submitRename = useCallback(
    async (nextName: string) => {
      const res = await resolveConflictByRename(nextName);
      if (!res.success) return res;
      if (fromModal) {
        if (params.modal === "create-file" && res.data !== null) openCreatedKifu(res.data);
        closeModal();
      }
      return Ok(undefined);
    },
    [fromModal, params.modal, resolveConflictByRename, openCreatedKifu, closeModal],
  );

  return (
    <>
      <UrlModals />
      <FileConflictDialog
        conflict={conflict}
        onCancel={closeConflict}
        onSubmitRename={submitRename}
      />
      <KifuReadErrorDialog error={kifuError} onDismiss={clearKifuError} />
    </>
  );
}

export default function AppModalLayer() {
  const resetKeys = useModalLayerResetKeys();

  return (
    <AppErrorBoundary
      label={BOUNDARY_LABELS.modal}
      resetKeys={resetKeys}
      fallback={(view) => <ModalLayerErrorFallback {...view} />}
    >
      <ModalLayerContent />
    </AppErrorBoundary>
  );
}
