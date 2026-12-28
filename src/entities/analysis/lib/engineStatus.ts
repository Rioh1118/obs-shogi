import type { EngineNotReadyReason, EnginePhase, EngineStartFailureKind } from "@/entities/engine";
import type { AnalysisState } from "@/entities/analysis/model/types";

/**
 * ドックの見出しに表示する、検討のエンジンの状態。`cancelled` は、利用者が起動を中止した状態である
 */
export type EngineStatus =
  | "no-engine"
  | "starting"
  | "standing-by"
  | "analyzing"
  | "finished"
  | "unresponsive"
  | "exited"
  | "failed"
  | "cancelled";

type Inputs = {
  phase: EnginePhase;
  /** エンジンを使用できる場合は `null` */
  notReadyReason: EngineNotReadyReason | null;
  /** `phase` が `error` の場合だけ、`null` ではない値である */
  failureKind: EngineStartFailureKind | null;
  analysis: Pick<AnalysisState, "isAnalyzing" | "starting" | "finished" | "analyzedSfen">;
  /** 盤に表示している局面 */
  currentSfen: string | null;
};

/**
 * エンジンの状態と検討の状態から、`EngineStatus` を返す。エンジンを使用できない場合は、検討の状態に
 * 関係なく、エンジンの状態を返す。
 */
export function engineStatusOf({
  phase,
  notReadyReason,
  failureKind,
  analysis,
  currentSfen,
}: Inputs): EngineStatus {
  if (notReadyReason === "no-engine") return "no-engine";
  if (phase === "exited") return "exited";
  if (phase === "unresponsive") return "unresponsive";
  if (phase === "error") return failureKind === "cancelled" ? "cancelled" : "failed";
  if (notReadyReason === "starting") return "starting";
  if (notReadyReason === "failed") return "failed";
  if (!analysis.isAnalyzing && !analysis.starting) return "standing-by";
  if (analysis.finished && analysis.analyzedSfen === currentSfen) return "finished";
  return "analyzing";
}
