import type { ReactNode } from "react";
import { FileTreeRootGate } from "@/app/providers/gates/FileTreeRootGate";
import { GameMoveGate } from "@/app/providers/gates/GameMoveGate";
import { EnginePresetsProvider } from "@/entities/engine-presets";
import { EngineRuntimeGate } from "@/app/providers/gates/EngineRuntimeGate";
import { EngineFailureBridge } from "@/app/providers/bridges/EngineFailureBridge";
import { EngineStartWarningBridge } from "@/app/providers/bridges/EngineStartWarningBridge";
import { PresetsFileBridge } from "@/app/providers/bridges/PresetsFileBridge";
import { SearchRootGate } from "@/app/providers/gates/SearchRootGate";
import { AnalysisPositionGate } from "@/app/providers/gates/AnalysisPositionGate";
import { AnalysisRefusalBridge } from "@/app/providers/bridges/AnalysisRefusalBridge";
import { GameSessionRulingGate } from "@/app/providers/gates/GameSessionRulingGate";
import { GameRecordProvider } from "@/features/game-record";
import { BoardOrientationBridge } from "@/app/providers/bridges/BoardOrientationBridge";
import { WorkspaceWatchBridge } from "@/app/providers/bridges/WorkspaceWatchBridge";
import { StudyPositionsProvider } from "@/entities/study-positions/model/provider";
import { BookPositionGate } from "@/app/providers/gates/BookPositionGate";
import { MateSearchGate } from "@/app/providers/gates/MateSearchGate";

/**
 * `/app` の下でずっと生きている provider の入れ子と、スライス間の配線。
 *
 * `gates/` と `bridges/` は次の基準で分ける。
 * - `gates/` — 上位から取った値を、下位の provider に prop で渡すラッパー。`children` を描く
 * - `bridges/` — 2つのスライスを effect で繋ぐ。`null` を返す
 */
export function RuntimeProviders({ children }: { children: ReactNode }) {
  return (
    <FileTreeRootGate>
      <WorkspaceWatchBridge />
      {/*
        対局の進行は、棋譜のラッパー（`GameMoveGate`）より外に置く。対局はドックのタブより長生きで、
        棋譜が入れ替わっても走り続ける。棋譜の有無で unmount される位置に置くと、裁定を返す者が
        居なくなって `RULING_TIMEOUT` で対局が終わる（`GameSessionProvider` の doc）
      */}
      <GameSessionRulingGate>
        {/*
          記録の書き手も盤より外に置く。盤が別の棋譜を開いている間も、記録先へ書き続ける
        */}
        <GameRecordProvider>
          <GameMoveGate>
            <StudyPositionsProvider>
              <EnginePresetsProvider>
                <PresetsFileBridge />
                <EngineRuntimeGate>
                  <EngineFailureBridge />
                  <EngineStartWarningBridge />
                  <SearchRootGate>
                    <AnalysisPositionGate>
                      <AnalysisRefusalBridge />
                      <BoardOrientationBridge />
                      <MateSearchGate>
                        {/* 置き場の理由は `BookPositionGate` の doc */}
                        <BookPositionGate>{children}</BookPositionGate>
                      </MateSearchGate>
                    </AnalysisPositionGate>
                  </SearchRootGate>
                </EngineRuntimeGate>
              </EnginePresetsProvider>
            </StudyPositionsProvider>
          </GameMoveGate>
        </GameRecordProvider>
      </GameSessionRulingGate>
    </FileTreeRootGate>
  );
}
