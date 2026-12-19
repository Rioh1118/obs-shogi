import { useContext } from "react";
import { MateSearchContext } from "@/entities/mate-search/model/context";
import type { MateSearchContextType } from "@/entities/mate-search/model/types";

export function useMateSearch(): MateSearchContextType {
  const ctx = useContext(MateSearchContext);
  if (!ctx) throw new Error("useMateSearch must be used within MateSearchProvider");
  return ctx;
}
