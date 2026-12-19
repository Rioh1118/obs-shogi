import { createContext } from "react";
import type { EnginePresetsContextType } from "@/entities/engine-presets/model/types";

export const EnginePresetsContext = createContext<EnginePresetsContextType | null>(null);
