import { useRef, type ReactNode } from "react";
import "@/pages/Workspace.scss";
import { useWorkspaceLayout, type WorkspaceLayout } from "@/entities/app-config";
import { BoardPreviewScope, useGame } from "@/entities/game";
import DockActions from "@/pages/DockActions";
import { DOCK_VIEWS_BINDINGS } from "@/pages/dockViews";
import { HoldableRegion } from "@/pages/HoldableRegion";
import type { PaneLength } from "@/pages/paneLength";
import {
  AppErrorBoundary,
  BOUNDARY_LABELS,
  type BoundaryLabel,
} from "@/shared/ui/AppErrorBoundary";
import { ErrorFallbackBody, RETRY_LABEL } from "@/shared/ui/error-fallback/ErrorFallbackBody";
import { useNoticeAnchor } from "@/shared/ui/notification/noticeAnchor";
import { PaneSplitter } from "@/shared/ui/pane-splitter/PaneSplitter";
import { BoardTools } from "@/widgets/analysis-pane/ui/BoardTools";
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

/**
 * 棋譜を開いている間の作業画面。盤、棋譜の一覧、ドックを配置する。
 *
 * 配置を切り替えてもコンポーネントの状態を維持するために、2つの配置で同じ構造の要素を使用する。
 */
export function Workspace({ dockHeights }: { dockHeights: Record<WorkspaceLayout, PaneLength> }) {
  const dockRef = useRef<HTMLElement>(null);
  const kifuPaneRef = useRef<HTMLElement>(null);
  const layout = useWorkspaceLayout();
  const isWideBoard = layout === "wide-board";
  useNoticeAnchor(isWideBoard ? kifuPaneRef : dockRef, { kind: "workspace" });
  const handForm = isWideBoard ? "strip" : "stand";

  return (
    <HoldableRegion className={`workspace workspace--${layout}`}>
      <section className="workspace__boardPane">
        <KifuPaneBoundary label={BOUNDARY_LABELS.board}>
          <BoardPreviewScope>
            <GameBoard
              hands={isWideBoard ? "stacked" : "beside"}
              topLeft={<Hand isSente={false} form={handForm} />}
              center={<Board />}
              bottomRight={<Hand isSente={true} form={handForm} />}
              goteAside={<StandClock side="white" inline={isWideBoard} />}
              senteAside={<StandClock side="black" inline={isWideBoard} />}
            />
          </BoardPreviewScope>
        </KifuPaneBoundary>
        {isWideBoard && <GameControls tools={<BoardTools />} />}
      </section>
      <aside className="workspace__kifuPane" ref={kifuPaneRef}>
        <KifuPaneBoundary label={BOUNDARY_LABELS.kifuStream}>
          <MoveList kifu={<KifuStreamList />} trial={<TrialList />} />
        </KifuPaneBoundary>
        {!isWideBoard && <GameControls />}
      </aside>

      <section className="workspace__dock" ref={dockRef}>
        <Dock views={DOCK_VIEWS_BINDINGS} actions={DockActions} />
      </section>
      <PaneSplitter
        edge={isWideBoard ? "bottom" : "top"}
        label="ドックの高さ"
        paneRef={dockRef}
        onResize={dockHeights[layout].set}
        onReset={dockHeights[layout].reset}
        className="workspace__dock-splitter"
      />
    </HoldableRegion>
  );
}
