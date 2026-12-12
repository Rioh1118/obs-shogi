import { BOUNDARY_LABELS } from "@/shared/ui/AppErrorBoundary";
import { RETRY_LABEL } from "@/shared/ui/error-fallback/ErrorFallbackBody";
import AnalysisPane from "@/widgets/analysis-pane/ui/AnalysisPane";
import AnalysisControls from "@/widgets/analysis-pane/ui/AnalysisControls";
import AnalysisStats from "@/widgets/analysis-pane/ui/AnalysisStats";
import BookView from "@/widgets/book-view/ui/BookView";
import BookControls from "@/widgets/book-view/ui/BookControls";
import PlayView from "@/widgets/play-view/ui/PlayView";
import PlayControls from "@/widgets/play-view/ui/PlayControls";
import TrendView from "@/widgets/eval-trend/ui/TrendView";
import TrendControls from "@/widgets/eval-trend/ui/TrendControls";
import type { DockViewBindings } from "@/widgets/dock/model/bindings";

/**
 * ドックのタブの綴りから、実際の部品へ。
 *
 * ビューを1つ足すときに触る場所の出典は `docs/spec/screens/app-layout.md` の
 * 「ドック」の表。ここに件数を書かない（増える場所が変わったときに片方だけ腐る）。
 *
 * 割り当てだけがここに在るのは、`widgets/dock` がビューのスライスを直に読むと
 * 「widgets に同層横断を1組も作らない」を破るため。
 *
 * **名乗り（`boundary`）はビューごとに別のものを選ぶ。** 2枚が同じ名乗りだと、
 * 落ちたのがどちらかを画面からもログからも特定できない（`BOUNDARY_LABELS` の doc）。
 */
export const DOCK_VIEWS_BINDINGS: DockViewBindings = {
  analysis: {
    Body: AnalysisPane,
    Controls: AnalysisControls,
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
    Controls: PlayControls,
    boundary: BOUNDARY_LABELS.play,
    // 対局の進行はドックの外に居るので、本体が落ちても対局は続く。描き直せば今の姿が出る
    fallbackHint: `対局は続いています。「${RETRY_LABEL}」を押すと描き直します。`,
  },
  trend: {
    Body: TrendView,
    Controls: TrendControls,
    boundary: BOUNDARY_LABELS.trend,
    // グラフは盤に出ている棋譜のコメントだけから描くので、描き直せば今の棋譜のグラフが出る
    fallbackHint: `「${RETRY_LABEL}」を押すと描き直します。`,
  },
};
