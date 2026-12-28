import { BOUNDARY_LABELS } from "@/shared/ui/AppErrorBoundary";
import { RETRY_LABEL } from "@/shared/ui/error-fallback/ErrorFallbackBody";
import AnalysisPane from "@/widgets/analysis-pane/ui/AnalysisPane";
import AnalysisStats from "@/widgets/analysis-pane/ui/AnalysisStats";
import BookView from "@/widgets/book-view/ui/BookView";
import BookControls from "@/widgets/book-view/ui/BookControls";
import PlayView from "@/widgets/play-view/ui/PlayView";
import TrendView from "@/widgets/eval-trend/ui/TrendView";
import type { DockViewBindings } from "@/widgets/dock/model/bindings";

export const DOCK_VIEWS_BINDINGS: DockViewBindings = {
  analysis: {
    Body: AnalysisPane,
    Meta: AnalysisStats,
    boundary: BOUNDARY_LABELS.analysis,
    fallbackHint: `設定からエンジンを選び直してから「${RETRY_LABEL}」を押してください。`,
  },
  book: {
    Body: BookView,
    Controls: BookControls,
    boundary: BOUNDARY_LABELS.book,
    fallbackHint: `別の定跡を開き直してから「${RETRY_LABEL}」を押してください。`,
  },
  play: {
    Body: PlayView,
    boundary: BOUNDARY_LABELS.play,
    fallbackHint: `対局は続いています。「${RETRY_LABEL}」を押すと描き直します。`,
  },
  trend: {
    Body: TrendView,
    boundary: BOUNDARY_LABELS.trend,
    fallbackHint: `「${RETRY_LABEL}」を押すと描き直します。`,
  },
};
