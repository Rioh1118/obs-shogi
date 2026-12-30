import { useAnalysisStatus } from "@/entities/analysis";
import { useEngine } from "@/entities/engine";
import { useGamePosition } from "@/entities/game";
import { isInGame, useGameSession } from "@/entities/game-session";
import { useMateSearch } from "@/entities/mate-search";
import { useDockView } from "@/features/dock-view";
import { useEngineSfen } from "@/features/trial-board";
import { useURLParams } from "@/shared/lib/router/useURLParams";
import { canToggleAnalysis, engineStepOf } from "@/widgets/analysis-pane/lib/engineStep";
import { useEngineStatus } from "@/widgets/analysis-pane/model/useEngineStatus";

/**
 * 検討を開始または中断する操作を返す。
 *
 * 対局していない間に、ドックの「対局」のタブから検討を開始した場合は、「検討」のタブを表示する。
 *
 * `step` は、エンジンの状態に応じて次に実行する操作である。`toggle` の失敗は、呼び出し側に返さないでログに記録する。`backToAnalysis` は、詰み探索の結果の表示を終了して、
 * エンジンを使用できる場合だけ検討を開始する。`run` は、現在のボタンに対応する操作である。
 * `canRun` は、検討のアイコンのボタンを表示していて、押せる場合に true である。
 */
export function useAnalysisToggle() {
  const { state, startAnalysis, stopAnalysis } = useAnalysisStatus();
  const { slowStart } = useEngine();
  const { view: session } = useGameSession();
  const { updateParams } = useURLParams();
  const { active: dockView } = useDockView();
  const view = useGamePosition();
  const status = useEngineStatus(view.currentSfen);
  const mate = useMateSearch();
  const { sfen: engineSfen } = useEngineSfen();
  const isAnalyzing = state.isAnalyzing || state.starting;
  const step = engineStepOf(status, slowStart);

  const toggle = async () => {
    try {
      if (isAnalyzing) {
        await stopAnalysis();
      } else {
        if (dockView === "play" && !isInGame(session)) updateParams({ dock: "analysis" });
        await startAnalysis();
      }
    } catch (error) {
      console.error("Failed to toggle analysis:", error);
    }
  };

  const backToAnalysis = async () => {
    mate.dismiss();
    if (status === "standing-by" || status === "starting") await toggle();
  };

  const canRun = mate.ownsTable
    ? true
    : step === "toggle" &&
      canToggleAnalysis({
        status,
        isAnalyzing,
        stopping: state.stopping,
        canStart: !!engineSfen,
      });

  return {
    status,
    step,
    isAnalyzing,
    stopping: state.stopping,
    toggle,
    backToAnalysis,
    canRun,
    run: mate.ownsTable ? backToAnalysis : toggle,
  };
}
