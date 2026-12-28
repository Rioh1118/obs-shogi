import { Settings, Search, RotateCw, Bookmark, Play } from "lucide-react";
import type { ComponentProps } from "react";
import "@/widgets/analysis-pane/ui/AnalysisControls.scss";
import { EngineAction } from "@/widgets/analysis-pane/ui/EngineAction";
import { EngineStatusLabel } from "@/widgets/analysis-pane/ui/EngineStatusLabel";
import { MateSearchButton } from "@/widgets/analysis-pane/ui/MateSearchButton";
import { MateStatusLabel } from "@/widgets/analysis-pane/ui/MateStatusLabel";
import { useURLParams } from "@/shared/lib/router/useURLParams";
import { useGamePosition } from "@/entities/game";
import { useCommandKey, withKey } from "@/entities/keybinding";
import { useAnalysis, useAnalysisStatus } from "@/entities/analysis";
import { engineFailureNoticeOf, lastOutputOf, useEngine } from "@/entities/engine";
import { useMateSearch } from "@/entities/mate-search";
import { engineStepOf } from "@/widgets/analysis-pane/lib/engineStep";
import { useEngineStatus } from "@/widgets/analysis-pane/lib/useEngineStatus";
import {
  boardPositionCandidatesOf,
  candidatesAreFromBook,
} from "@/widgets/analysis-pane/lib/visibleCandidates";
import { useStudyPositions } from "@/entities/study-positions/model/useStudyPositions";
import { useBoardOrientation } from "@/features/board-orientation";
import { useOpenSettings } from "@/features/settings/model/useOpenSettings";
import { useAnalysisToggle } from "@/widgets/analysis-pane/model/useAnalysisToggle";
import { useEngineSfen } from "@/features/trial-board";

function BoardEngineStatusLabel(props: Omit<ComponentProps<typeof EngineStatusLabel>, "fromBook">) {
  const { state } = useAnalysis();
  const candidates = boardPositionCandidatesOf(state, props.currentSfen) ?? [];
  return <EngineStatusLabel {...props} fromBook={candidatesAreFromBook(candidates)} />;
}

function AnalysisControls() {
  const { state } = useAnalysisStatus();
  const { state: engine, initialize, cancelStart, presetIncomplete, slowStart } = useEngine();
  const gameView = useGamePosition();
  const currentSfen = gameView.currentSfen;
  const { sfen: engineSfen, refusal } = useEngineSfen();
  const status = useEngineStatus(currentSfen);
  const notice = engineFailureNoticeOf({ ...engine, presetIncomplete });
  const mate = useMateSearch();
  const { openModal } = useURLParams();
  const povKey = useCommandKey("board.togglePov");
  const analysisKey = useCommandKey("analysis.toggle");
  const searchKey = useCommandKey("positionSearch.open");
  const saveKey = useCommandKey("studyPositionSave.open");
  const openSettings = useOpenSettings();
  const { findBySfen } = useStudyPositions();
  const isBookmarked = !!findBySfen(currentSfen);
  const { isGotePov, toggle: handleTogglePov } = useBoardOrientation();

  const { toggle: handleToggleAnalysis, backToAnalysis: handleBackToAnalysis } =
    useAnalysisToggle();

  const handleOpenSettings = () => {
    openSettings("engine");
  };

  const isText = !mate.ownsTable && engineStepOf(status, slowStart) !== "toggle";
  const povLabel = isGotePov ? "先手視点に戻す" : "後手視点にする";
  const saveLabel = isBookmarked ? "課題局面を編集" : "局面を保存";
  const engineAction = (
    <EngineAction
      status={status}
      isAnalyzing={state.isAnalyzing || state.starting}
      stopping={state.stopping}
      canStart={!!engineSfen}
      retry={notice?.retry ?? false}
      slowStart={slowStart}
      onToggle={handleToggleAnalysis}
      onRestart={() => void initialize()}
      onOpenSettings={handleOpenSettings}
      onCancelStart={cancelStart}
    />
  );

  return (
    <div className="analysis-controls">
      {mate.ownsTable ? (
        <MateStatusLabel state={mate.state} />
      ) : refusal ? (
        <div className="analysis-controls__status">
          <span className="analysis-controls__status-text" title={refusal}>
            {refusal}
          </span>
        </div>
      ) : (
        <BoardEngineStatusLabel
          status={status}
          currentSfen={currentSfen}
          notice={notice}
          lastOutput={lastOutputOf(engine)}
          onOpenSettings={handleOpenSettings}
        />
      )}

      <div className="analysis-controls__actions">
        {isText && engineAction}
        <div className="analysis-controls__icons">
          {/* WAI-ARIA の `toolbar` は矢印キーでの移動を要求するので、`group` を指定する。 */}
          <div className="analysis-controls__group" role="group" aria-label="盤と検討">
            <button
              className="analysis-controls__iconBtn"
              onClick={handleTogglePov}
              title={withKey(povLabel, povKey)}
              aria-label={povLabel}
              aria-pressed={isGotePov}
            >
              <RotateCw className="analysis-controls__icon" />
            </button>
            {mate.ownsTable ? (
              <button
                className="analysis-controls__iconBtn"
                onClick={() => void handleBackToAnalysis()}
                title={withKey("検討を開始", analysisKey)}
                aria-label="検討を開始"
              >
                <Play className="analysis-controls__icon" />
              </button>
            ) : (
              !isText && engineAction
            )}
            <MateSearchButton currentSfen={engineSfen} />
          </div>

          <div className="analysis-controls__group" role="group" aria-label="局面の道具">
            <button
              className="analysis-controls__iconBtn"
              onClick={() => openModal("position-search")}
              disabled={!currentSfen}
              title={withKey("局面検索", searchKey)}
              aria-label="局面検索"
            >
              <Search className="analysis-controls__icon" />
            </button>
            <button
              className="analysis-controls__iconBtn"
              onClick={() => openModal("study-position-save")}
              disabled={!currentSfen}
              aria-pressed={isBookmarked}
              title={withKey(saveLabel, saveKey)}
              aria-label={saveLabel}
            >
              <Bookmark
                className="analysis-controls__icon"
                fill={isBookmarked ? "currentColor" : "none"}
              />
            </button>
          </div>

          <button
            className="analysis-controls__iconBtn"
            onClick={handleOpenSettings}
            title="エンジン管理"
            aria-label="エンジン管理"
          >
            <Settings className="analysis-controls__icon" />
          </button>
        </div>
      </div>
    </div>
  );
}

export default AnalysisControls;
