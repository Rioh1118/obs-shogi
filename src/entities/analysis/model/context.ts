import { createContext } from "react";
import type { AnalysisContextType, AnalysisStatusContextType } from "./types";

export const AnalysisContext = createContext<AnalysisContextType | null>(null);

export const AnalysisStatusContext = createContext<AnalysisStatusContextType | null>(null);
