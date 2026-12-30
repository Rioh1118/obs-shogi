import { useAnalysis } from "@/entities/analysis";
import { engineFailureNoticeOf, lastOutputOf, useEngine } from "@/entities/engine";
import { useGamePosition } from "@/entities/game";
import { useMateSearch } from "@/entities/mate-search";
import { useEngineSfen } from "@/features/trial-board";
import {
  boardPositionCandidatesOf,
  candidatesAreFromBook,
} from "@/widgets/analysis-pane/lib/visibleCandidates";
import { useEngineStatus } from "@/widgets/analysis-pane/model/useEngineStatus";
import { EngineStatusLabel } from "@/widgets/analysis-pane/ui/EngineStatusLabel";
import { MateStatusLabel } from "@/widgets/analysis-pane/ui/MateStatusLabel";

type Props = { onOpenSettings: () => void };

function BoardEngineStatus({ onOpenSettings }: Props) {
  const { state: analysis } = useAnalysis();
  const { state: engine, presetIncomplete } = useEngine();
  const { currentSfen } = useGamePosition();
  const status = useEngineStatus(currentSfen);
  const candidates = boardPositionCandidatesOf(analysis, currentSfen) ?? [];

  return (
    <EngineStatusLabel
      status={status}
      fromBook={candidatesAreFromBook(candidates)}
      currentSfen={currentSfen}
      notice={engineFailureNoticeOf({ ...engine, presetIncomplete })}
      lastOutput={lastOutputOf(engine)}
      onOpenSettings={onOpenSettings}
    />
  );
}

/** 状態の語。詰み探索が候補手の表を使用している間は、詰み探索の状態を表示する。 */
export function ControlsStatus({ onOpenSettings }: Props) {
  const mate = useMateSearch();
  const { refusal } = useEngineSfen();

  if (mate.ownsTable) return <MateStatusLabel state={mate.state} />;
  if (refusal) {
    return (
      <div className="analysis-controls__status analysis-controls__status--refusal">
        <span className="analysis-controls__status-text" title={refusal}>
          {refusal}
        </span>
      </div>
    );
  }
  return <BoardEngineStatus onOpenSettings={onOpenSettings} />;
}
