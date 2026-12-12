export { AnalysisProvider } from "./model/provider";
export { useAnalysis, useAnalysisStatus } from "./model/useAnalysis";
export { refusalNeedsRestart } from "./model/refusals";

export type { AnalysisState, PositionSyncAdapter } from "./model/types";

// 載せるのはスライスの外に呼び出し側が居るものだけ。呼び出し側の無い名前を載せると、
// 次に触る人がその名前を正しい入口だと読む。
export { pickTopCandidate } from "./lib/candidates";

// 局面を Rust へ渡す。読み手は局面の同期（`features/engine-position-sync`）
export { setPositionFromSfen } from "./api/tauri";

// 操作列の語。エンジンと検討の両方を読むので、エンジンより上のこのスライスに置く
export { engineStatusOf } from "./lib/engineStatus";
export type { EngineStatus } from "./lib/engineStatus";

// 候補手の見せ方。解析ビューと設定の両方が読む
export { ANALYSIS_DISPLAY_MODES, resolveAnalysisDisplayMode } from "./model/displayMode";
export type { AnalysisDisplayMode } from "./model/displayMode";

// 停止中に出す候補手のキャッシュを、鍵の元の値で読み書きする。読み書きするのは検討ペイン
export { lookupCachedCandidates, rememberCandidates } from "./lib/candidateCacheKey";
export type { CandidateCacheKeyParts } from "./lib/candidateCacheKey";
