import { isInGame, useGameSession } from "@/entities/game-session";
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
  const { view: session } = useGameSession();
  const gameStartRefusal = isInGame(session)
    ? "対局中です。終局してから、次の対局を始めてください"
    : null;

  const openSettings = () => openSettingsTab("workspace");
  const openStudyPositions = () => openModal("study-positions");
  const openKifuHeader = () => openModal("kifu-header");
  const openGameStart = () => openModal("game-start");

  useCommandHandlers("workspace", {
    "settings.open": { run: openSettings },
    "studyPositions.open": { run: openStudyPositions },
    "kifuHeader.open": { run: openKifuHeader, canRun: () => hasKifu },
    "game.start": { run: openGameStart, canRun: () => gameStartRefusal === null },
    "sidebar.toggle": {
      run: toggleSidebar,
      menuLabel: () => (isSidebarOpen ? "サイドバーを非表示" : "サイドバーを表示"),
    },
  });

  return { openSettings, openKifuHeader, openGameStart, gameStartRefusal };
}
