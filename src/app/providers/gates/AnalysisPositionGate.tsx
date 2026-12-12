import type { ReactNode } from "react";
import { AnalysisProvider } from "@/entities/analysis";
import { useGamePosition } from "@/entities/game";

/**
 * 盤の現局面を `AnalysisProvider` へ渡す。
 *
 * `entities/analysis` に `useGame` を読ませない。読ませると `entities` どうしの横断が増える
 * （`src/__tests__/crossSliceImports.test.ts` の許可リスト）。共有したいのは値1つなので、上から prop で渡す。
 */
export function AnalysisPositionGate({ children }: { children: ReactNode }) {
  const view = useGamePosition();

  return <AnalysisProvider currentSfen={view.currentSfen}>{children}</AnalysisProvider>;
}
