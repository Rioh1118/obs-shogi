import { Bookmark, Search } from "lucide-react";
import { useGamePosition } from "@/entities/game";
import { useCommandKey, withKey } from "@/entities/keybinding";
import { useStudyPositions } from "@/entities/study-positions/model/useStudyPositions";
import { useURLParams } from "@/shared/lib/router/useURLParams";
import { AnalysisIconButton } from "@/widgets/analysis-pane/ui/AnalysisIconButton";

/** 盤の局面を使用する、局面検索と課題局面の操作。 */
export function PositionTools() {
  const { currentSfen } = useGamePosition();
  const { openModal } = useURLParams();
  const { findBySfen } = useStudyPositions();
  const searchKey = useCommandKey("positionSearch.open");
  const saveKey = useCommandKey("studyPositionSave.open");

  const isSaved = !!findBySfen(currentSfen);
  const saveLabel = isSaved ? "課題局面を編集" : "局面を保存";

  return (
    <div className="analysis-controls__group" role="group" aria-label="局面の道具">
      <AnalysisIconButton
        icon={Search}
        label="局面検索"
        title={withKey("局面検索", searchKey)}
        disabled={!currentSfen}
        onClick={() => openModal("position-search")}
      />
      <AnalysisIconButton
        icon={Bookmark}
        label={saveLabel}
        title={withKey(saveLabel, saveKey)}
        pressed={isSaved}
        filled={isSaved}
        disabled={!currentSfen}
        onClick={() => openModal("study-position-save")}
      />
    </div>
  );
}
