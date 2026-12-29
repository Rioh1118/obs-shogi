import { useMemo, type ReactNode } from "react";
import { GameRecordContext } from "@/features/game-record/model/context";
import type { GameRecordContextValue } from "@/features/game-record/model/types";
import { useRecordProgress } from "@/features/game-record/model/useRecordProgress";
import { useRecordWriter } from "@/features/game-record/model/useRecordWriter";
import { useStartRecordedGame } from "@/features/game-record/model/useStartRecordedGame";

/**
 * 対局の指し手と終局を、記録先の棋譜に書き込む。
 *
 * `GameSessionProvider` の中で、`GameProvider` の外に配置する。棋譜を切り替えても、記録を継続するためである。
 */
export function GameRecordProvider({ children }: { children: ReactNode }) {
  const { record, writer } = useRecordWriter();
  const startRecordedGame = useStartRecordedGame(writer);
  useRecordProgress(writer);

  const value = useMemo<GameRecordContextValue>(
    () => ({ record, startRecordedGame }),
    [record, startRecordedGame],
  );
  return <GameRecordContext.Provider value={value}>{children}</GameRecordContext.Provider>;
}
