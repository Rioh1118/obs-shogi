import type { ReactNode } from "react";
import { AnalysisProvider } from "@/entities/analysis";
import { useEngineSfen } from "@/features/trial-board";

export function AnalysisPositionGate({ children }: { children: ReactNode }) {
  const { sfen } = useEngineSfen();

  return <AnalysisProvider currentSfen={sfen}>{children}</AnalysisProvider>;
}
