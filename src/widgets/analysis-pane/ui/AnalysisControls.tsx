import { Play } from "lucide-react";
import { useWorkspaceLayout } from "@/entities/app-config";
import { engineFailureNoticeOf, useEngine } from "@/entities/engine";
import { useCommandKey, withKey } from "@/entities/keybinding";
import { useMateSearch } from "@/entities/mate-search";
import { useOpenSettings } from "@/features/settings/model/useOpenSettings";
import { useEngineSfen } from "@/features/trial-board";
import { useAnalysisToggle } from "@/widgets/analysis-pane/model/useAnalysisToggle";
import { AnalysisButton } from "@/widgets/analysis-pane/ui/AnalysisButton";
import { ControlsStatus } from "@/widgets/analysis-pane/ui/ControlsStatus";
import { EngineAction } from "@/widgets/analysis-pane/ui/EngineAction";
import { MateSearchButton } from "@/widgets/analysis-pane/ui/MateSearchButton";
import { BoardTools } from "@/widgets/analysis-pane/ui/BoardTools";
import "@/widgets/analysis-pane/ui/AnalysisControls.scss";

function BackToAnalysisButton({ onClick }: { onClick: () => void }) {
  const analysisKey = useCommandKey("analysis.toggle");
  return (
    <AnalysisButton
      icon={Play}
      label="検討を開始"
      title={withKey("検討を開始", analysisKey)}
      onClick={onClick}
    />
  );
}

/**
 * 検討の状態の語と操作。
 *
 * 盤を広くする配置では、盤の局面を使用する操作を盤の下に、詰み探索を候補手の下に表示する。
 */
function AnalysisControls() {
  const { state: engine, initialize, cancelStart, presetIncomplete, slowStart } = useEngine();
  const { sfen: engineSfen } = useEngineSfen();
  const mate = useMateSearch();
  const analysis = useAnalysisToggle();
  const openSettings = useOpenSettings();
  const isStandard = useWorkspaceLayout() === "standard";
  const openEngineSettings = () => openSettings("engine");

  const engineAction = (
    <EngineAction
      status={analysis.status}
      isAnalyzing={analysis.isAnalyzing}
      stopping={analysis.stopping}
      canStart={!!engineSfen}
      retry={engineFailureNoticeOf({ ...engine, presetIncomplete })?.retry ?? false}
      slowStart={slowStart}
      onToggle={() => void analysis.toggle()}
      onRestart={() => void initialize()}
      onOpenSettings={openEngineSettings}
      onCancelStart={cancelStart}
    />
  );
  return (
    <div className="analysis-controls">
      <ControlsStatus onOpenSettings={openEngineSettings} />

      {/* WAI-ARIA の `toolbar` は矢印キーでの移動を要求するので、`group` を指定する。 */}
      <div className="analysis-controls__group" role="group" aria-label="検討">
        {mate.ownsTable ? (
          <BackToAnalysisButton onClick={() => void analysis.backToAnalysis()} />
        ) : (
          engineAction
        )}
        {isStandard && <MateSearchButton currentSfen={engineSfen} />}
      </div>

      {isStandard && (
        <>
          <span className="analysis-controls__divider" aria-hidden="true" />
          <BoardTools />
        </>
      )}
    </div>
  );
}

export default AnalysisControls;
