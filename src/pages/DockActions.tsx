import {
  AppErrorBoundary,
  BOUNDARY_LABELS,
  type BoundaryLabel,
} from "@/shared/ui/AppErrorBoundary";
import { RETRY_LABEL } from "@/shared/ui/error-fallback/ErrorFallbackBody";
import { FloatingErrorFallback } from "@/shared/ui/error-fallback/FloatingErrorFallback";
import AnalysisControls from "@/widgets/analysis-pane/ui/AnalysisControls";
import PlayActions from "@/widgets/play-view/ui/PlayActions";
import type { ReactNode } from "react";

function DockActions() {
  return (
    <>
      <GroupBoundary
        label={BOUNDARY_LABELS.dockGame}
        hint={`「${RETRY_LABEL}」を押すと描き直します。`}
      >
        <PlayActions />
      </GroupBoundary>
      <GroupBoundary
        label={BOUNDARY_LABELS.dockAnalysis}
        hint={`「${RETRY_LABEL}」を押すと描き直します。検討の開始と中断は、割り当てたキーでも操作できます。`}
      >
        <AnalysisControls />
      </GroupBoundary>
    </>
  );
}

function GroupBoundary({
  label,
  hint,
  children,
}: {
  label: BoundaryLabel;
  hint: string;
  children: ReactNode;
}) {
  return (
    <AppErrorBoundary
      label={label}
      fallback={(view) => <FloatingErrorFallback {...view} hint={hint} />}
    >
      {children}
    </AppErrorBoundary>
  );
}

export default DockActions;
