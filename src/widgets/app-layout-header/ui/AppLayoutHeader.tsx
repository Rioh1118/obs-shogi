import { BookOpen, PanelLeftClose, PanelLeftOpen, Settings, Swords } from "lucide-react";
import { useOpenOfficialSite } from "@/features/settings/model/useOpenOfficialSite";
import { Brand } from "@/shared/ui/Brand";
import TitleBarContent from "@/shared/ui/TitleBarContent";
import { useURLParams } from "@/shared/lib/router/useURLParams";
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
  const { params } = useURLParams();
  const openOfficialSite = useOpenOfficialSite();
  const { openSettings, openKifuHeader, openGameStart, gameStartRefusal } = useHeaderCommands({
    hasKifu: info.hasKifu,
    isSidebarOpen,
    toggleSidebar,
  });

  const openGuide = () => openOfficialSite("guide");

  return (
    <TitleBarContent>
      <header
        className={
          params.modal === "settings" ? "app-header app-header--behind-settings" : "app-header"
        }
      >
        <HeaderIconButton
          className="app-header__toggle"
          command="sidebar.toggle"
          label={isSidebarOpen ? "サイドバーを閉じる" : "サイドバーを開く"}
          icon={isSidebarOpen ? PanelLeftClose : PanelLeftOpen}
          iconSize={17}
          onClick={toggleSidebar}
        />

        <Brand />

        <HeaderDocument info={info} onEdit={openKifuHeader} />

        <div className="app-header__actions">
          <HeaderTextButton
            command="game.start"
            label="対局を始める"
            icon={Swords}
            refusal={gameStartRefusal}
            onClick={openGameStart}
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
