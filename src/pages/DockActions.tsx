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

/**
 * ドックの、どのタブでも出す操作。左から対局の記号（対局中だけ）、検討と盤の操作。
 *
 * どれもビューの外にあるもの（対局、検討、盤と局面）に効くので、いま見ているタブで出し分けない。
 * 組み立てが `pages/` に在るのは `dockViews.ts` と同じ理由で、`widgets/dock` がスライスを直に読むと
 * 同じ層を横断する import になるため。
 *
 * **組ごとに境界を持つ。** 投了と中断にはキーが無いので、検討と盤の操作が落ちた回に一緒に消えると、
 * 対局を人の手で終える手段が無くなる。
 */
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

// タブの行は記号1つぶんの高さしか無く、本文の箱が入らない。浮かせて出す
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
