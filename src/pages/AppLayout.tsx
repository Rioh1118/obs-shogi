import { useRef, useState, type ReactNode, type RefObject } from "react";
import { Outlet } from "react-router";
import "@/pages/AppLayout.scss";
import { useGamePosition } from "@/entities/game";
import { useClearBoardSelection } from "@/features/clear-board-selection";
import AppModalLayer from "@/pages/AppModalLayer";
import { HoldableRegion } from "@/pages/HoldableRegion";
import { paneLengthIn } from "@/pages/paneLength";
import WelcomeScreen from "@/pages/WelcomeScreen";
import { Workspace } from "@/pages/Workspace";
import { WorkspaceCommands } from "@/pages/WorkspaceCommands";
import { WorkspacePanels } from "@/pages/WorkspacePanels";
import { useNoticeAnchor } from "@/shared/ui/notification/noticeAnchor";
import { PaneSplitter } from "@/shared/ui/pane-splitter/PaneSplitter";
import AppLayoutHeader from "@/widgets/app-layout-header/ui/AppLayoutHeader";
import PlayNotice from "@/widgets/play-view/ui/PlayNotice";
import Sidebar from "@/widgets/sidebar/ui/Sidebar";

function KifuSwitch({ empty, workspace }: { empty: ReactNode; workspace: ReactNode }) {
  const { hasKifu } = useGamePosition();
  return hasKifu ? workspace : empty;
}

function BoardSelectionClearer({
  className,
  ref,
  children,
}: {
  className: string;
  ref: RefObject<HTMLDivElement | null>;
  children: ReactNode;
}) {
  const onPointerDownCapture = useClearBoardSelection();
  return (
    <div className={className} ref={ref} onPointerDownCapture={onPointerDownCapture}>
      {children}
    </div>
  );
}

function EmptyWorkspace() {
  const ref = useRef<HTMLElement>(null);
  useNoticeAnchor(ref, { kind: "workspace" });
  return (
    <HoldableRegion className="app-layout__empty" ref={ref}>
      <PlayNotice />
      <WelcomeScreen />
    </HoldableRegion>
  );
}

function AppLayout() {
  const [isSidebarOpen, setIsSidebarOpen] = useState(true);
  const rootRef = useRef<HTMLDivElement>(null);
  const sidebarSlotRef = useRef<HTMLElement>(null);

  const sidebarWidth = paneLengthIn(rootRef, "--sidebar-w-set");
  const dockHeights = {
    standard: paneLengthIn(rootRef, "--dock-h-set"),
    "wide-board": paneLengthIn(rootRef, "--wide-dock-h-set"),
  };

  const toggleSidebar = () => setIsSidebarOpen((v) => !v);

  return (
    <BoardSelectionClearer
      className={`app-layout ${isSidebarOpen ? "" : "app-layout--sidebar-closed"}`}
      ref={rootRef}
    >
      <WorkspaceCommands />

      <AppModalLayer />

      <AppLayoutHeader toggleSidebar={toggleSidebar} isSidebarOpen={isSidebarOpen} />

      <div className="app-layout__body">
        <HoldableRegion as="aside" className="app-layout__sidebar-slot" ref={sidebarSlotRef}>
          <Sidebar isOpen={isSidebarOpen}>
            <Outlet />
          </Sidebar>
        </HoldableRegion>
        {isSidebarOpen && (
          <PaneSplitter
            edge="right"
            label="サイドバーの幅"
            paneRef={sidebarSlotRef}
            onResize={sidebarWidth.set}
            onReset={sidebarWidth.reset}
            className="app-layout__sidebar-splitter"
          />
        )}
        <main className="app-layout__main">
          <KifuSwitch
            empty={<EmptyWorkspace />}
            workspace={<Workspace dockHeights={dockHeights} />}
          />
          <WorkspacePanels />
        </main>
      </div>
    </BoardSelectionClearer>
  );
}

export default AppLayout;
