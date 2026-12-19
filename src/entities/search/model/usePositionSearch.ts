import { useContext } from "react";
import { PositionSearchContext } from "@/entities/search/model/context";
import type { PositionSearchContextType } from "@/entities/search/model/types";

export function usePositionSearch(): PositionSearchContextType {
  const ctx = useContext(PositionSearchContext);
  if (!ctx) {
    throw new Error("usePositionSearch must be used within PositionSearchProvider");
  }
  return ctx;
}
