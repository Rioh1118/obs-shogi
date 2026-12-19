import { useContext } from "react";
import { AnalysisContext, AnalysisStatusContext } from "@/entities/analysis/model/context";

export const useAnalysis = () => {
  const context = useContext(AnalysisContext);
  if (!context) {
    throw new Error("useAnalysis must be used within AnalysisProvider");
  }
  return context;
};

/** 候補手を読まない部品の入口。候補手の更新では描き直さない */
export const useAnalysisStatus = () => {
  const context = useContext(AnalysisStatusContext);
  if (!context) {
    throw new Error("useAnalysisStatus must be used within AnalysisProvider");
  }
  return context;
};
