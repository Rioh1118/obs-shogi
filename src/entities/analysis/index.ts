export { AnalysisProvider } from "@/entities/analysis/model/provider";
export { useAnalysis, useAnalysisStatus } from "@/entities/analysis/model/useAnalysis";
export { refusalNeedsRestart } from "@/entities/analysis/model/refusals";

export type { AnalysisState } from "@/entities/analysis/model/types";

// 載せるのはスライスの外に呼び出し側が居るものだけ。呼び出し側の無い名前を載せると、
// 次に触る人がその名前を正しい入口だと読む。
export { pickTopCandidate } from "@/entities/analysis/lib/candidates";

// 操作列の語。エンジンと検討の両方を読むので、エンジンより上のこのスライスに置く
export { engineStatusOf } from "@/entities/analysis/lib/engineStatus";
export type { EngineStatus } from "@/entities/analysis/lib/engineStatus";

// 候補手の見せ方。解析ビューと設定の両方が読む
export {
  ANALYSIS_DISPLAY_MODES,
  resolveAnalysisDisplayMode,
} from "@/entities/analysis/model/displayMode";
export type { AnalysisDisplayMode } from "@/entities/analysis/model/displayMode";

// 停止中に出す候補手のキャッシュを、鍵の元の値で読む。読むのは検討ペインで、書くのは `AnalysisProvider`
export { lookupCachedCandidates } from "@/entities/analysis/lib/candidateCacheKey";
export type { CandidateCacheKeyParts } from "@/entities/analysis/lib/candidateCacheKey";
