import { useContext } from "react";
import { AnalysisContext, AnalysisStatusContext } from "@/entities/analysis/model/context";

export const useAnalysis = () => {
  const context = useContext(AnalysisContext);
  if (!context) {
    throw new Error("useAnalysis must be used within AnalysisProvider");
  }
  return context;
};

/**
 * 候補手を除いた検討の状態と操作を返す。候補手だけが変わった場合は、呼び出し側を再レンダーしない
 */
export const useAnalysisStatus = () => {
  const context = useContext(AnalysisStatusContext);
  if (!context) {
    throw new Error("useAnalysisStatus must be used within AnalysisProvider");
  }
  return context;
};
