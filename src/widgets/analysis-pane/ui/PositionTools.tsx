import { Bookmark, Search } from "lucide-react";
import { useGamePosition } from "@/entities/game";
import { useCommandKey, withKey } from "@/entities/keybinding";
import { useStudyPositions } from "@/entities/study-positions/model/useStudyPositions";
import { usePositionSearchToggle } from "@/features/position-search/model/usePositionSearchToggle";
import { useURLParams } from "@/shared/lib/router/useURLParams";
import { AnalysisButton } from "@/widgets/analysis-pane/ui/AnalysisButton";

const EDIT_LABEL = "課題局面を編集";

/** 盤の局面を使用する、局面検索と課題局面の操作。 */
export function PositionTools() {
  const { currentSfen } = useGamePosition();
  const { openModal } = useURLParams();
  const { findBySfen } = useStudyPositions();
  const searchKey = useCommandKey("positionSearch.open");
  const saveKey = useCommandKey("studyPositionSave.open");

  const search = usePositionSearchToggle();
  const isSaved = !!findBySfen(currentSfen);
  const saveLabel = isSaved ? EDIT_LABEL : "局面を保存";

  return (
    <>
      <AnalysisButton
        icon={Search}
        label="局面検索"
        title={withKey("局面検索", searchKey)}
        expanded={search.isOpen}
        disabled={!currentSfen}
        onClick={search.toggle}
      />
      <AnalysisButton
        icon={Bookmark}
        label={saveLabel}
        widestLabel={EDIT_LABEL}
        title={withKey(saveLabel, saveKey)}
        pressed={isSaved}
        filled={isSaved}
        disabled={!currentSfen}
        onClick={() => openModal("study-position-save")}
      />
    </>
  );
}
