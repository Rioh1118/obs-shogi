import type { ReactNode } from "react";
import { AnalysisProvider } from "@/entities/analysis";
import { useEngineSfen } from "@/features/trial-board";

/**
 * 盤の現局面を `AnalysisProvider` へ渡す。検討盤の反則の局面は渡さない（`null`。読む局面が無いので検討は止まる）。
 *
 * `entities/analysis` に `useGame` を読ませない。読ませると `entities` どうしの横断が増える
 * （`src/__tests__/crossSliceImports.test.ts` の許可リスト）。共有したいのは値1つなので、上から prop で渡す。
 */
export function AnalysisPositionGate({ children }: { children: ReactNode }) {
  const { sfen } = useEngineSfen();

  return <AnalysisProvider currentSfen={sfen}>{children}</AnalysisProvider>;
}
