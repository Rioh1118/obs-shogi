import { useAnalysisStatus } from "@/entities/analysis";
import { useEngine } from "@/entities/engine";
import { useGamePosition } from "@/entities/game";
import { useMateSearch } from "@/entities/mate-search";
import { useEngineSfen } from "@/features/trial-board";
import { canToggleAnalysis, isTextStep } from "@/widgets/analysis-pane/lib/engineStep";
import { useEngineStatus } from "@/widgets/analysis-pane/lib/useEngineStatus";

/**
 * 検討の ▶ と ■ が、いま何をするか。操作列のボタンと、レジストリの「検討を開始・中断する」（⌘R）が同じものを読む。
 *
 * 詰み探索が表を持つ間の ▶ は、表を検討に返してから検討を始める（`backToAnalysis`）。
 */
export function useAnalysisToggle() {
  const { state, startAnalysis, stopAnalysis } = useAnalysisStatus();
  const { slowStart } = useEngine();
  const view = useGamePosition();
  const status = useEngineStatus(view.currentSfen);
  const mate = useMateSearch();
  const { sfen: engineSfen } = useEngineSfen();
  const isAnalyzing = state.isAnalyzing || state.starting;

  const toggle = async () => {
    try {
      if (isAnalyzing) {
        await stopAnalysis();
      } else {
        await startAnalysis();
      }
    } catch (error) {
      console.error("Failed to toggle analysis:", error);
    }
  };

  /**
   * 詰み探索が表を持つ間の ▶。表を検討に返し、検討を始める。
   * エンジンが動いていないときは返すだけにする。返した操作列に、その状態の次の一手（再起動など）が出る
   */
  const backToAnalysis = async () => {
    mate.dismiss();
    if (status === "standing-by" || status === "starting") await toggle();
  };

  /** ▶ か ■ のボタンが出ていて、押せるか。語のボタン（再起動など）が出ている間は偽 */
  const canRun = mate.ownsTable
    ? true
    : !isTextStep(status, slowStart) &&
      canToggleAnalysis({
        status,
        isAnalyzing,
        stopping: state.stopping,
        canStart: !!engineSfen,
      });

  return {
    toggle,
    backToAnalysis,
    canRun,
    /** いま出ている ▶ か ■ を押す */
    run: mate.ownsTable ? backToAnalysis : toggle,
  };
}
