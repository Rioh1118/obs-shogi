import { useCallback } from "react";
import { useLocation } from "react-router";
import { useFileTree } from "@/entities/file-tree";
import { useOpenCreatedKifu } from "@/features/create-file/model/useOpenCreatedKifu";
import { isRaisedFromModal } from "@/features/file-conflict/lib/isRaisedFromModal";
import FileConflictDialog from "@/features/file-conflict/ui/FileConflictDialog";
import { KifuReadErrorDialog } from "@/features/kifu-read-error";
import { ModalLayerErrorFallback } from "@/pages/ModalLayerErrorFallback";
import { UrlModals } from "@/pages/UrlModals";
import { Ok } from "@/shared/lib/result";
import { useURLParams } from "@/shared/lib/router/useURLParams";
import { AppErrorBoundary, BOUNDARY_LABELS } from "@/shared/ui/AppErrorBoundary";

function ConflictDialog() {
  const { conflict, closeConflict, resolveConflictByRename } = useFileTree();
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
    <FileConflictDialog
      conflict={conflict}
      onCancel={closeConflict}
      onSubmitRename={submitRename}
    />
  );
}

export default function AppModalLayer() {
  const { conflict, kifuError, clearKifuError } = useFileTree();
  const { key } = useLocation();

  return (
    <AppErrorBoundary
      label={BOUNDARY_LABELS.modal}
      resetKeys={[key, conflict, kifuError]}
      fallback={(view) => <ModalLayerErrorFallback {...view} />}
    >
      <UrlModals />
      <ConflictDialog />
      <KifuReadErrorDialog error={kifuError} onDismiss={clearKifuError} />
    </AppErrorBoundary>
  );
}
