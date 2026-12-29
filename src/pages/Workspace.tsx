import { useRef, type ReactNode } from "react";
import "@/pages/Workspace.scss";
import { useGame } from "@/entities/game";
import DockActions from "@/pages/DockActions";
import { DOCK_VIEWS_BINDINGS } from "@/pages/dockViews";
import type { PaneLength } from "@/pages/paneLength";
import {
  AppErrorBoundary,
  BOUNDARY_LABELS,
  type BoundaryLabel,
} from "@/shared/ui/AppErrorBoundary";
import { ErrorFallbackBody, RETRY_LABEL } from "@/shared/ui/error-fallback/ErrorFallbackBody";
import { PaneSplitter } from "@/shared/ui/pane-splitter/PaneSplitter";
import Dock from "@/widgets/dock/ui/Dock";
import Board from "@/widgets/game-board/ui/Board";
import GameBoard from "@/widgets/game-board/ui/GameBoard";
import GameControls from "@/widgets/game-board/ui/GameControls";
import Hand from "@/widgets/game-board/ui/Hand";
import StandClock from "@/widgets/game-clock/ui/StandClock";
import KifuStreamList from "@/widgets/kifu-stream/ui/KifuStreamList";
import TrialList from "@/widgets/trial-list/ui/TrialList";

function KifuPaneBoundary({ label, children }: { label: BoundaryLabel; children: ReactNode }) {
  return (
    <AppErrorBoundary
      label={label}
      fallback={(view) => (
        <ErrorFallbackBody
          {...view}
          hint={`別の棋譜を開いてから「${RETRY_LABEL}」を押してください。`}
        />
      )}
    >
      {children}
    </AppErrorBoundary>
  );
}

function MoveList({ kifu, trial }: { kifu: ReactNode; trial: ReactNode }) {
  const { view } = useGame();
  return view.trial ? trial : kifu;
}

/** 棋譜を開いている間の作業画面。盤、棋譜の一覧、ドックを配置する。 */
export function Workspace({ dockHeight }: { dockHeight: PaneLength }) {
  const dockRef = useRef<HTMLElement>(null);

  return (
    <div className="workspace">
      <section className="workspace__main">
        <div className="workspace__boardPane">
          <KifuPaneBoundary label={BOUNDARY_LABELS.board}>
            <GameBoard
              topLeft={<Hand isSente={false} />}
              center={<Board />}
              bottomRight={<Hand isSente={true} />}
              goteAside={<StandClock side="white" />}
              senteAside={<StandClock side="black" />}
            />
          </KifuPaneBoundary>
        </div>
        <aside className="workspace__kifuPane">
          <KifuPaneBoundary label={BOUNDARY_LABELS.kifuStream}>
            <MoveList kifu={<KifuStreamList />} trial={<TrialList />} />
          </KifuPaneBoundary>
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
  );
}
