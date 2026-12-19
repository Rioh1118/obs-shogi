import { createContext } from "react";
import type {
  AnalysisContextType,
  AnalysisStatusContextType,
} from "@/entities/analysis/model/types";

export const AnalysisContext = createContext<AnalysisContextType | null>(null);

export const AnalysisStatusContext = createContext<AnalysisStatusContextType | null>(null);
