import {
  BookOpen,
  FilePen,
  Library,
  PanelLeftClose,
  PanelLeftOpen,
  Settings,
  Swords,
} from "lucide-react";
import { useCommandHandlers, useCommandKey, withKey } from "@/entities/keybinding";
import { useURLParams } from "@/shared/lib/router/useURLParams";
import { useOpenSettings } from "@/features/settings/model/useOpenSettings";
import { useOpenOfficialSite } from "@/features/settings/model/useOpenOfficialSite";
import Title from "@/shared/ui/Title";
import TitleBarContent from "@/shared/ui/TitleBarContent";
import { useHeaderCenterInfo } from "@/widgets/app-layout-header/lib/useHeaderCenterInfo";
import "@/widgets/app-layout-header/ui/AppLayoutHeader.scss";

type Props = {
  toggleSidebar: () => void;
  isSidebarOpen: boolean;
};

const KIFU_HEADER_LABEL = "棋譜の情報を編集";
const GAME_START_LABEL = "対局を始める";

/** 作業画面の見出し。タイトルバーの中に描く */
function AppLayoutHeader({ toggleSidebar, isSidebarOpen }: Props) {
  const { openModal } = useURLParams();
  const openSettings = useOpenSettings();
  const openOfficialSite = useOpenOfficialSite();

  const info = useHeaderCenterInfo();

  const toggleLabel = isSidebarOpen ? "サイドバーを閉じる" : "サイドバーを開く";
  const ToggleIcon = isSidebarOpen ? PanelLeftClose : PanelLeftOpen;

  const openStudyPositions = () => openModal("study-positions");
  const openKifuHeader = () => openModal("kifu-header");
  const openWorkspaceSettings = () => openSettings("workspace");
  const openGuide = () => openOfficialSite("guide");
  const openGameStart = () => openModal("game-start");

  const sidebarKey = useCommandKey("sidebar.toggle");
  const studyPositionsKey = useCommandKey("studyPositions.open");
  const settingsKey = useCommandKey("settings.open");
  const guideKey = useCommandKey("guide.open");
  const kifuHeaderKey = useCommandKey("kifuHeader.open");
  const gameStartKey = useCommandKey("game.start");

  // ボタンと同じ働きを、レジストリの操作として置く。キーと macOS のメニューから呼ばれる
  useCommandHandlers("workspace", {
    "settings.open": { run: openWorkspaceSettings },
    "studyPositions.open": { run: openStudyPositions },
    "kifuHeader.open": { run: openKifuHeader, canRun: () => info.hasKifu },
    "game.start": { run: openGameStart },
    "sidebar.toggle": {
      run: toggleSidebar,
      // macOS のメニューの「表示」の項目の語。押したらどうなるかを言う（仕様の「macOS のメニュー」）
      menuLabel: () => (isSidebarOpen ? "サイドバーを非表示" : "サイドバーを表示"),
    },
  });

  return (
    <TitleBarContent>
      <header className="app-header">
        <button
          type="button"
          className="app-header__toggle"
          title={withKey(toggleLabel, sidebarKey)}
          aria-label={toggleLabel}
          onClick={toggleSidebar}
        >
          <ToggleIcon size={17} aria-hidden="true" />
        </button>

        <div className="app-header__brand">
          {/* 名前は隣の文字が言うので、印は読み上げない */}
          <img className="app-header__mark" src="/icon.svg" alt="" width={16} height={19} />
          <Title as="div" variant="header" />
        </div>

        <div className="app-header__doc" title={info.tooltip}>
          <span
            className={`app-header__filename ${info.hasKifu ? "" : "app-header__filename--none"}`}
            title={info.fileTitle}
          >
            {info.fileLabel}
          </span>
          {info.hasKifu && (
            <button
              type="button"
              className="app-header__edit"
              title={withKey(KIFU_HEADER_LABEL, kifuHeaderKey)}
              aria-label={KIFU_HEADER_LABEL}
              onClick={openKifuHeader}
            >
              <FilePen size={15} aria-hidden="true" />
            </button>
          )}
        </div>

        <div className="app-header__actions">
          {/* 記号だけのボタン。名前は説明と読み上げで言う。棋譜を開いていなくても出す */}
          <button
            type="button"
            className="app-header__action"
            title={withKey(GAME_START_LABEL, gameStartKey)}
            aria-label={GAME_START_LABEL}
            onClick={openGameStart}
          >
            <Swords size={15} aria-hidden="true" />
          </button>
          {/* 文言は見えているので、キーが無ければ説明を出さない */}
          <button
            type="button"
            className="app-header__action"
            title={studyPositionsKey ? withKey("課題局面", studyPositionsKey) : undefined}
            onClick={openStudyPositions}
          >
            <Library size={15} aria-hidden="true" />
            課題局面
          </button>
          <button
            type="button"
            className="app-header__action"
            title={settingsKey ? withKey("設定", settingsKey) : undefined}
            onClick={openWorkspaceSettings}
          >
            <Settings size={15} aria-hidden="true" />
            設定
          </button>
          <button
            type="button"
            className="app-header__action"
            title={withKey("公式サイトの使い方ガイドをブラウザで開く", guideKey)}
            onClick={openGuide}
          >
            <BookOpen size={15} aria-hidden="true" />
            ガイド
          </button>
        </div>
      </header>
    </TitleBarContent>
  );
}

export default AppLayoutHeader;
