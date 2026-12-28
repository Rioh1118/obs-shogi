import { useRef, useState, type ReactNode, type RefObject } from "react";
import { Outlet } from "react-router";
import Sidebar from "@/widgets/sidebar/ui/Sidebar";
import GameBoard from "@/widgets/game-board/ui/GameBoard";
import Board from "@/widgets/game-board/ui/Board";
import Hand from "@/widgets/game-board/ui/Hand";

import "@/pages/AppLayout.scss";
import WelcomeScreen from "@/pages/WelcomeScreen";
import AppModalLayer from "@/pages/AppModalLayer";

import Dock from "@/widgets/dock/ui/Dock";
import { DOCK_VIEWS_BINDINGS } from "@/pages/dockViews";
import DockActions from "@/pages/DockActions";
import AppLayoutHeader from "@/widgets/app-layout-header/ui/AppLayoutHeader";
import StandClock from "@/widgets/game-clock/ui/StandClock";
import PlayNotice from "@/widgets/play-view/ui/PlayNotice";
import KifuStreamList from "@/widgets/kifu-stream/ui/KifuStreamList";
import TrialList from "@/widgets/trial-list/ui/TrialList";
import { useGame, useGamePosition } from "@/entities/game";
import { useEndTrialOnGameStart, useTrialCommands } from "@/features/trial-board";
import GameControls from "@/widgets/game-board/ui/GameControls";
import { useClearBoardSelection } from "@/features/clear-board-selection";
import { useKifuNavigationKeys } from "@/features/kifu-navigation-keys";
import { useOpenFileSearchCommand } from "@/features/file-search";
import { useCreateKifuCommand } from "@/features/create-file/model/useCreateKifuCommand";
import { useAnalysisCommands } from "@/widgets/analysis-pane/model/useAnalysisCommands";
import { AppErrorBoundary, BOUNDARY_LABELS } from "@/shared/ui/AppErrorBoundary";
import { ErrorFallbackBody, RETRY_LABEL } from "@/shared/ui/error-fallback/ErrorFallbackBody";
import { PaneSplitter } from "@/shared/ui/pane-splitter/PaneSplitter";

function WorkspaceCommands() {
  useKifuNavigationKeys();
  useOpenFileSearchCommand();
  useCreateKifuCommand();
  useAnalysisCommands();
  useTrialCommands();
  useEndTrialOnGameStart();
  return null;
}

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

function userLength(rootRef: RefObject<HTMLElement | null>, property: string) {
  return {
    set: (px: number) => rootRef.current?.style.setProperty(property, `${px}px`),
    reset: () => rootRef.current?.style.removeProperty(property),
  };
}

function AppLayout() {
  const [isSidebarOpen, setIsSidebarOpen] = useState(true);

  const toggleSidebar = () => setIsSidebarOpen((v) => !v);

  const rootRef = useRef<HTMLDivElement>(null);
  const sidebarSlotRef = useRef<HTMLElement>(null);
  const dockRef = useRef<HTMLElement>(null);
  const sidebarWidth = userLength(rootRef, "--sidebar-w-set");
  const dockHeight = userLength(rootRef, "--dock-h-set");

  return (
    <BoardSelectionClearer
      className={`app-layout ${isSidebarOpen ? "" : "app-layout--sidebar-closed"}`}
      ref={rootRef}
    >
      <WorkspaceCommands />

      <AppModalLayer />

      <AppLayoutHeader toggleSidebar={toggleSidebar} isSidebarOpen={isSidebarOpen} />

      <div className="app-layout__body">
        <aside className="app-layout__sidebar-slot" ref={sidebarSlotRef}>
          <Sidebar isOpen={isSidebarOpen}>
            <Outlet />
          </Sidebar>
        </aside>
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
            empty={
              <div className="app-layout__empty">
                <PlayNotice />
                <WelcomeScreen />
              </div>
            }
            workspace={
              <div className="workspace">
                <section className="workspace__main">
                  <div className="workspace__boardPane">
                    <AppErrorBoundary
                      label={BOUNDARY_LABELS.board}
                      fallback={(view) => (
                        <ErrorFallbackBody
                          {...view}
                          hint={`別の棋譜を開いてから「${RETRY_LABEL}」を押してください。`}
                        />
                      )}
                    >
                      <GameBoard
                        topLeft={<Hand isSente={false} />}
                        center={<Board />}
                        bottomRight={<Hand isSente={true} />}
                        goteAside={<StandClock side="white" />}
                        senteAside={<StandClock side="black" />}
                      />
                    </AppErrorBoundary>
                  </div>
                  <aside className="workspace__kifuPane">
                    <AppErrorBoundary
                      label={BOUNDARY_LABELS.kifuStream}
                      fallback={(view) => (
                        <ErrorFallbackBody
                          {...view}
                          hint={`別の棋譜を開いてから「${RETRY_LABEL}」を押してください。`}
                        />
                      )}
                    >
                      <MoveList kifu={<KifuStreamList />} trial={<TrialList />} />
                    </AppErrorBoundary>
                    <GameControls />
                  </aside>
                </section>

                <section className="workspace__dock" ref={dockRef}>
                  <Dock views={DOCK_VIEWS_BINDINGS} actions={DockActions} />
                </section>
                <PaneSplitter
                  edge="top"
                  label="ドックの高さ"
                  paneRef={dockRef}
                  onResize={dockHeight.set}
                  onReset={dockHeight.reset}
                  className="workspace__dock-splitter"
                />
              </div>
            }
          />
        </main>
      </div>
    </BoardSelectionClearer>
  );
}

function MoveList({ kifu, trial }: { kifu: ReactNode; trial: ReactNode }) {
  const { view } = useGame();
  return view.trial ? trial : kifu;
}

export default AppLayout;
