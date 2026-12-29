import { useCommandHandlers } from "@/entities/keybinding";
import { useOpenSettings } from "@/features/settings/model/useOpenSettings";
import { useURLParams } from "@/shared/lib/router/useURLParams";

type HeaderState = {
  hasKifu: boolean;
  isSidebarOpen: boolean;
  toggleSidebar: () => void;
};

/** 作業画面で使用するタイトルバーの操作を、割り当ての範囲 `workspace` に登録して、モーダルを開く操作の関数を返す。 */
export function useHeaderCommands({ hasKifu, isSidebarOpen, toggleSidebar }: HeaderState) {
  const { openModal } = useURLParams();
  const openSettingsTab = useOpenSettings();

  const openSettings = () => openSettingsTab("workspace");
  const openStudyPositions = () => openModal("study-positions");
  const openKifuHeader = () => openModal("kifu-header");
  const openGameStart = () => openModal("game-start");

  useCommandHandlers("workspace", {
    "settings.open": { run: openSettings },
    "studyPositions.open": { run: openStudyPositions },
    "kifuHeader.open": { run: openKifuHeader, canRun: () => hasKifu },
    "game.start": { run: openGameStart },
    "sidebar.toggle": {
      run: toggleSidebar,
      menuLabel: () => (isSidebarOpen ? "サイドバーを非表示" : "サイドバーを表示"),
    },
  });

  return { openSettings, openStudyPositions, openKifuHeader, openGameStart };
}
