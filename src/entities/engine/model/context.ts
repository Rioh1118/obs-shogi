import { createContext } from "react";
import type { EngineContextType } from "@/entities/engine/model/types";

export const EngineContext = createContext<EngineContextType | null>(null);
