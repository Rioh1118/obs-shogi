import { useContext } from "react";
import { StudyPositionsContext } from "@/entities/study-positions/model/context";
import type { StudyPositionsContextType } from "@/entities/study-positions/model/context";

export function useStudyPositions(): StudyPositionsContextType {
  const ctx = useContext(StudyPositionsContext);
  if (!ctx) {
    throw new Error("useStudyPositions must be used within StudyPositionsProvider");
  }
  return ctx;
}
