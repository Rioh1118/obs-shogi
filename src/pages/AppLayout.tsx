import { useRef, useState, type ReactNode, type RefObject } from "react";
import { Outlet } from "react-router";
import Sidebar from "@/widgets/sidebar/ui/Sidebar";
import GameBoard from "@/widgets/game-board/ui/GameBoard";
import Board from "@/widgets/game-board/ui/Board";
import Hand from "@/widgets/game-board/ui/Hand";

// 下の `Dock` 以降の import より前に置く。最後へ移すと、出力の CSS で `AppLayout` の規則が widget の規則の後ろへ動く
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

/** 作業画面の操作の手を置く。キーを受けるのは `AppWide` の `useKeybindingReceiver` */
function WorkspaceCommands() {
  useKifuNavigationKeys();
  useOpenFileSearchCommand();
  useCreateKifuCommand();
  useAnalysisCommands();
  useTrialCommands();
  useEndTrialOnGameStart();
  return null;
}

/**
 * 「棋譜が無ければ WelcomeScreen、あれば作業画面」は画面全体の切り替えなので、判断はページに置く。
 * 何をもって「ある」とするかは game が決める
 */
function KifuSwitch({ empty, workspace }: { empty: ReactNode; workspace: ReactNode }) {
  const { hasKifu } = useGamePosition();
  return hasKifu ? workspace : empty;
}

/**
 * 盤の外を押したら駒の選択を外す。「盤の外」は盤より広い範囲を見ないと判定できないので、捕まえるのはページのルート。
 * 何が盤の内側かは feature が知っている
 */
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

/**
 * 利用者が仕切りで決めた大きさを、作業画面のルートの CSS 変数に置く。外すと既定の式に戻る（式と最小・最大は `AppLayout.scss`）。
 *
 * **state に置かない。** state ならドラッグで動くたびに作業画面のルートが描き直り、
 * `memo` の無い盤・棋譜の一覧・ドックまで描き直る（`appLayoutRerender.test.tsx`）
 */
function userLength(rootRef: RefObject<HTMLElement | null>, property: string) {
  return {
    set: (px: number) => rootRef.current?.style.setProperty(property, `${px}px`),
    reset: () => rootRef.current?.style.removeProperty(property),
  };
}

function AppLayout() {
  // 開閉は持ち越さない。起動のたびに開いた状態で始まるのが既定で、これは意匠。
  // どのパネルを出すかは URL（`panel/*`）が持つが、開閉はそちらへ揃えない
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
      {/*
        モーダル1枚の事故で本体まで unmount させない。境界は `AppModalLayer` の中にある
        （鍵を読むために、ここが `FileTreeContext` を購読しないため）。

        **`.app-layout` は `grid-template-rows` が1行で、本体でちょうど埋まっている。**
        ここに置けるのは、この層が平常時 in-flow の子を1つも作らないから。
        その条件は `pages/AppModalLayer.tsx` の `ModalLayerContent` が持つ
      */}
      <AppModalLayer />

      {/* 見出しはタイトルバーの中に描かれる（`TitleBarContent`） */}
      <AppLayoutHeader toggleSidebar={toggleSidebar} isSidebarOpen={isSidebarOpen} />

      <div className="app-layout__body">
        <aside className="app-layout__sidebar-slot" ref={sidebarSlotRef}>
          {/* `panel/*` のルートがここに入る。行き先は AppRouter を見る */}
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
                {/* ドックが無い間の対局の姿。ようこそ画面から始めたときに、始めている間と失敗を出す */}
                <PlayNotice />
                <WelcomeScreen />
              </div>
            }
            workspace={
              <div className="workspace">
                <section className="workspace__main">
                  <div className="workspace__boardPane">
                    {/*
                      盤は局面から駒の配置を組み直すので、棋譜が壊れていれば描く前に落ちる。
                      unmount するのは盤だけで、棋譜一覧と手の移動と解析は残す
                    */}
                    <AppErrorBoundary
                      label={BOUNDARY_LABELS.board}
                      fallback={(view) => (
                        <ErrorFallbackBody
                          {...view}
                          // 棋譜が載った後で描画に失敗したときは、同じ棋譜をツリーで押しても
                          // `openKifuNode` は走らない（`FileNode` の `canSkipReopen` が真）。
                          // 効くのは別の棋譜を開くこと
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
                    {/*
                      `buildStreamRows` は盤上で再生できない手で投げる（→ #277。症状は #295 の本文）。
                      unmount するのは一覧だけで、盤と手の移動と解析は残す
                    */}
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
                  {/*
                    どのビューが入るかはここでは決めない。一覧は `entities/dock`、
                    部品の割り当ては `./dockViews.ts`、どのタブでも出す操作は `./DockActions.tsx`
                    （`widgets/dock` に置くと同層横断になる）。
                    境界もドックの中にあるので、ビューが落ちてもタブ列は残る
                  */}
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

/**
 * 盤の横の一覧。検討盤の間は検討盤の一覧が、棋譜の一覧の場所に出る。
 *
 * **一覧の要素は作業画面のルートで作って渡す。** ここは盤の値が変わるたびに描き直るが、受け取った要素は
 * 同じものなので、選んだ一覧までは描き直さない（`appLayoutRerender.test.tsx`）。
 */
function MoveList({ kifu, trial }: { kifu: ReactNode; trial: ReactNode }) {
  const { view } = useGame();
  return view.trial ? trial : kifu;
}

export default AppLayout;
