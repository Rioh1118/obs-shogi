import { useContext } from "react";
import { EngineContext } from "@/entities/engine/model/context";
import type { EngineContextType } from "@/entities/engine/model/types";

export function useEngine(): EngineContextType {
  const ctx = useContext(EngineContext);
  if (!ctx) throw new Error("useEngine must be used within EngineProvider");
  return ctx;
}
