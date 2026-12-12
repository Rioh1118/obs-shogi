import type { ReactNode } from "react";
import { useGameSession } from "@/entities/game-session";
import { useGameMoveGate } from "@/features/game-move";
import { GameRecordBridge, isSearchCommentLine, useGameRecord } from "@/features/game-record";
import { GamePersistenceGate } from "./GamePersistenceGate";

/**
 * 対局中の着手を通す `MoveGate` と、記録の書き手が持っている記録先を、盤へ渡す。
 *
 * **`GameSessionProvider` と `GameRecordProvider` の内側に置くこと。** `useGameMoveGate` は走っている対局を見て
 * 人の手を Rust へ出すかを決め、記録先は書き手から読む。
 *
 * 保存先のラッパー（`GamePersistenceGate`）と分けてあるのは、盤だけを立てる場所に
 * 対局を持ち込まないため。`moveGate` を渡さなければ盤は素通しで指せる。
 *
 * 人対エンジンの対局が `live` の間は、書き手が書く読み筋のコメントを盤の画面に出さない。
 * 相手のエンジンの読みを、既定では目に入る所に出さないため（`docs/spec/features/eval-view.md`）。
 */
export function GameMoveGate({ children }: { children: ReactNode }) {
  const { record } = useGameRecord();
  const { view } = useGameSession();
  const recordPath = record?.holding === true ? record.absPath : null;
  const moveGate = useGameMoveGate(recordPath);
  // 人の対局者が1人なら、もう1人はエンジン
  const humanAgainstEngine = record?.holding === true && record.humanSides.length === 1;
  const hideSearchComments = humanAgainstEngine && view.kind === "live";

  return (
    <GamePersistenceGate
      moveGate={moveGate}
      recordPath={recordPath}
      hideRecordCommentLine={hideSearchComments ? isSearchCommentLine : undefined}
    >
      {/* 盤の内側に置く。書き手の中身を盤に出すので `useGame` が要る */}
      <GameRecordBridge />
      {children}
    </GamePersistenceGate>
  );
}
