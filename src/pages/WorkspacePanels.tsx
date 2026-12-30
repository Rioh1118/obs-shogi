import { useLocation } from "react-router";
import PositionSearchPanel from "@/features/position-search/ui/PositionSearchPanel";
import StudyPositionSavePanel from "@/features/study-position-save/ui/StudyPositionSavePanel";
import { AppErrorBoundary, BOUNDARY_LABELS } from "@/shared/ui/AppErrorBoundary";
import { RETRY_LABEL } from "@/shared/ui/error-fallback/ErrorFallbackBody";
import { FloatingErrorFallback } from "@/shared/ui/error-fallback/FloatingErrorFallback";
import { GameStartPanel } from "@/widgets/game-start";

/** 作業画面の隣に表示するパネル。表示するかどうかは、パネルが自分で判定する。 */
export function WorkspacePanels() {
  const { key } = useLocation();

  return (
    <AppErrorBoundary
      label={BOUNDARY_LABELS.sidePanel}
      resetKeys={[key]}
      fallback={(view) => (
        <FloatingErrorFallback
          {...view}
          hint={`別の操作からやり直してから「${RETRY_LABEL}」を押してください。`}
        />
      )}
    >
      <PositionSearchPanel />
      <StudyPositionSavePanel />
      <GameStartPanel />
    </AppErrorBoundary>
  );
}
