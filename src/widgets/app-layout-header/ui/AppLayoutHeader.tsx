import { BookOpen, Library, PanelLeftClose, PanelLeftOpen, Settings, Swords } from "lucide-react";
import { useOpenOfficialSite } from "@/features/settings/model/useOpenOfficialSite";
import Title from "@/shared/ui/Title";
import TitleBarContent from "@/shared/ui/TitleBarContent";
import { useHeaderCenterInfo } from "@/widgets/app-layout-header/model/useHeaderCenterInfo";
import { useHeaderCommands } from "@/widgets/app-layout-header/model/useHeaderCommands";
import { HeaderDocument } from "@/widgets/app-layout-header/ui/HeaderDocument";
import { HeaderIconButton } from "@/widgets/app-layout-header/ui/HeaderIconButton";
import { HeaderTextButton } from "@/widgets/app-layout-header/ui/HeaderTextButton";
import "@/widgets/app-layout-header/ui/AppLayoutHeader.scss";

type Props = {
  toggleSidebar: () => void;
  isSidebarOpen: boolean;
};

function AppLayoutHeader({ toggleSidebar, isSidebarOpen }: Props) {
  const info = useHeaderCenterInfo();
  const openOfficialSite = useOpenOfficialSite();
  const { openSettings, openStudyPositions, openKifuHeader, openGameStart } = useHeaderCommands({
    hasKifu: info.hasKifu,
    isSidebarOpen,
    toggleSidebar,
  });

  const openGuide = () => openOfficialSite("guide");

  return (
    <TitleBarContent>
      <header className="app-header">
        <HeaderIconButton
          className="app-header__toggle"
          command="sidebar.toggle"
          label={isSidebarOpen ? "サイドバーを閉じる" : "サイドバーを開く"}
          icon={isSidebarOpen ? PanelLeftClose : PanelLeftOpen}
          iconSize={17}
          onClick={toggleSidebar}
        />

        <div className="app-header__brand">
          <img className="app-header__mark" src="/icon.svg" alt="" width={16} height={19} />
          <Title as="div" variant="header" />
        </div>

        <HeaderDocument info={info} onEdit={openKifuHeader} />

        <div className="app-header__actions">
          <HeaderIconButton
            className="app-header__action"
            command="game.start"
            label="対局を始める"
            icon={Swords}
            onClick={openGameStart}
          />
          <HeaderTextButton
            command="studyPositions.open"
            label="課題局面"
            icon={Library}
            onClick={openStudyPositions}
          />
          <HeaderTextButton
            command="settings.open"
            label="設定"
            icon={Settings}
            onClick={openSettings}
          />
          <HeaderTextButton
            command="guide.open"
            label="ガイド"
            description="公式サイトの使い方ガイドをブラウザで開く"
            icon={BookOpen}
            onClick={openGuide}
          />
        </div>
      </header>
    </TitleBarContent>
  );
}

export default AppLayoutHeader;
