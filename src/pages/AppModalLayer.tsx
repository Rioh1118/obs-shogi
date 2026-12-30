import { useLocation } from "react-router";
import { useFileTree } from "@/entities/file-tree";
import FileConflictDialog from "@/features/file-conflict/ui/FileConflictDialog";
import { KifuReadErrorDialog } from "@/features/kifu-read-error";
import { ModalLayerErrorFallback } from "@/pages/ModalLayerErrorFallback";
import { UrlModals } from "@/pages/UrlModals";
import { AppErrorBoundary, BOUNDARY_LABELS } from "@/shared/ui/AppErrorBoundary";

export default function AppModalLayer() {
  const { fileTree, conflict, closeConflict, resolveConflictByRename, kifuError, clearKifuError } =
    useFileTree();
  const { key } = useLocation();

  return (
    <AppErrorBoundary
      label={BOUNDARY_LABELS.modal}
      resetKeys={[key, conflict, kifuError]}
      fallback={(view) => <ModalLayerErrorFallback {...view} />}
    >
      <UrlModals />
      <FileConflictDialog
        conflict={conflict}
        rootPath={fileTree?.path ?? null}
        onCancel={closeConflict}
        onSubmitRename={resolveConflictByRename}
      />
      <KifuReadErrorDialog error={kifuError} onDismiss={clearKifuError} />
    </AppErrorBoundary>
  );
}
