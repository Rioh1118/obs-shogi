import { memo } from "react";
import CreateFileModal from "@/features/create-file/ui/CreateFileModal";
import SfenKifuCreateModal from "@/features/create-file/ui/SfenKifuCreateModal";
import KifuHeaderModal from "@/features/edit-kifu-header/ui/KifuHeaderModal";
import { FileSearchModal } from "@/features/file-search";
import PositionSearchModal from "@/features/position-search/ui/PositionSearchModal";
import SettingsModal from "@/features/settings/ui/SettingsModal";
import StudyPositionSaveModal from "@/features/study-position-save/ui/StudyPositionSaveModal";
import StudyPositionsManagerModal from "@/features/study-positions-manager/ui/StudyPositionsManagerModal";
import { GameStartModal } from "@/widgets/game-start";
import GameOverModal from "@/widgets/play-view/ui/GameOverModal";

/** 表示するかどうかを、モーダルが自分で判定するモーダルの一覧。 */
export const UrlModals = memo(function UrlModals() {
  return (
    <>
      <CreateFileModal />
      <SfenKifuCreateModal />
      <SettingsModal />
      <PositionSearchModal />
      <StudyPositionSaveModal />
      <StudyPositionsManagerModal />
      <FileSearchModal />
      <KifuHeaderModal />
      <GameStartModal />
      <GameOverModal />
    </>
  );
});
