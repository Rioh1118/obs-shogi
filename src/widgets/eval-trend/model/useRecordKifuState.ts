import { useLoadedKifuPath } from "@/entities/game";
import { useGameSession } from "@/entities/game-session";
import { useGameRecord } from "@/features/game-record";

/**
 * 開いている棋譜が、対局を記録している棋譜かどうかを返す。
 *
 * - `none`: 対局を記録している棋譜ではない
 * - `growing`: 対局が続いていて、指し手が増える
 * - `settled`: 対局が終了した
 */
export function useRecordKifuState(): "none" | "growing" | "settled" {
  const { record } = useGameRecord();
  const loadedAbsPath = useLoadedKifuPath();
  const { view: session } = useGameSession();

  if (!record?.absPath || record.absPath !== loadedAbsPath) return "none";
  if (record.creating === true || session.kind === "starting" || session.kind === "live") {
    return "growing";
  }
  return session.kind === "over" ? "settled" : "none";
}
