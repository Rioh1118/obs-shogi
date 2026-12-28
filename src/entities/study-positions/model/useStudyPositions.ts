import { useContext } from "react";
import { StudyPositionsContext } from "@/entities/study-positions/model/context";
import type { StudyPositionsContextType } from "@/entities/study-positions/model/context";

/**
 * 課題局面の一覧と操作を返す。
 *
 * @throws {Error} `StudyPositionsProvider` の外で呼び出した場合
 */
export function useStudyPositions(): StudyPositionsContextType {
  const ctx = useContext(StudyPositionsContext);
  if (!ctx) {
    throw new Error("useStudyPositions must be used within StudyPositionsProvider");
  }
  return ctx;
}
