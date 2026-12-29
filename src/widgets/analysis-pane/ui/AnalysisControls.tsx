import { Play, Settings } from "lucide-react";
import { engineFailureNoticeOf, useEngine } from "@/entities/engine";
import { useCommandKey, withKey } from "@/entities/keybinding";
import { useMateSearch } from "@/entities/mate-search";
import { useOpenSettings } from "@/features/settings/model/useOpenSettings";
import { useEngineSfen } from "@/features/trial-board";
import { useAnalysisToggle } from "@/widgets/analysis-pane/model/useAnalysisToggle";
import { ControlButton } from "@/widgets/analysis-pane/ui/ControlButton";
import { ControlsStatus } from "@/widgets/analysis-pane/ui/ControlsStatus";
import { EngineAction } from "@/widgets/analysis-pane/ui/EngineAction";
import { MateSearchButton } from "@/widgets/analysis-pane/ui/MateSearchButton";
import { PositionTools } from "@/widgets/analysis-pane/ui/PositionTools";
import { PovButton } from "@/widgets/analysis-pane/ui/PovButton";
import "@/widgets/analysis-pane/ui/AnalysisControls.scss";

function BackToAnalysisButton({ onClick }: { onClick: () => void }) {
  const analysisKey = useCommandKey("analysis.toggle");
  return (
    <ControlButton
      icon={Play}
      label="検討を開始"
      title={withKey("検討を開始", analysisKey)}
      onClick={onClick}
    />
  );
}

/** ドックの見出しの、状態の語と操作。候補手が届いても、このコンポーネントはレンダーし直さない。 */
function AnalysisControls() {
  const { state: engine, initialize, cancelStart, presetIncomplete, slowStart } = useEngine();
  const { sfen: engineSfen } = useEngineSfen();
  const mate = useMateSearch();
  const analysis = useAnalysisToggle();
  const openSettings = useOpenSettings();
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
  const isTextAction = !mate.ownsTable && analysis.step !== "toggle";

  return (
    <div className="analysis-controls">
      <ControlsStatus onOpenSettings={openEngineSettings} />

      <div className="analysis-controls__actions">
        {isTextAction && engineAction}
        <div className="analysis-controls__icons">
          {/* WAI-ARIA の `toolbar` は矢印キーでの移動を要求するので、`group` を指定する。 */}
          <div className="analysis-controls__group" role="group" aria-label="盤と検討">
            <PovButton />
            {mate.ownsTable ? (
              <BackToAnalysisButton onClick={() => void analysis.backToAnalysis()} />
            ) : (
              !isTextAction && engineAction
            )}
            <MateSearchButton currentSfen={engineSfen} />
          </div>

          <PositionTools />

          <ControlButton icon={Settings} label="エンジン管理" onClick={openEngineSettings} />
        </div>
      </div>
    </div>
  );
}

export default AnalysisControls;
