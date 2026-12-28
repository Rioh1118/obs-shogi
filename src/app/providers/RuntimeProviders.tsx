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

export function RuntimeProviders({ children }: { children: ReactNode }) {
  return (
    <FileTreeRootGate>
      <WorkspaceWatchBridge />
      <GameSessionRulingGate>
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
