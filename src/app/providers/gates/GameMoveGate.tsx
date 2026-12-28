import type { ReactNode } from "react";
import { useGameSession } from "@/entities/game-session";
import { useGameMoveGate } from "@/features/game-move";
import { GameRecordBridge, isSearchCommentLine, useGameRecord } from "@/features/game-record";
import { GamePersistenceGate } from "@/app/providers/gates/GamePersistenceGate";

/** 対局と、対局の記録の状態を読み取るので、`GameSessionProvider` と `GameRecordProvider` の内側に配置する必要がある。 */
export function GameMoveGate({ children }: { children: ReactNode }) {
  const { record } = useGameRecord();
  const { view } = useGameSession();
  const recordPath = record?.holding === true ? record.absPath : null;
  const moveGate = useGameMoveGate(recordPath);
  const humanAgainstEngine = record?.holding === true && record.humanSides.length === 1;
  const hideSearchComments = humanAgainstEngine && view.kind === "live";

  return (
    <GamePersistenceGate
      moveGate={moveGate}
      recordPath={recordPath}
      hideRecordCommentLine={hideSearchComments ? isSearchCommentLine : undefined}
    >
      <GameRecordBridge />
      {children}
    </GamePersistenceGate>
  );
}
