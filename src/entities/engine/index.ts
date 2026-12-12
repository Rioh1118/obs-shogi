export { EngineProvider } from "./model/provider";
export { useEngine } from "./model/useEngine";
export { asStartFailure } from "./lib/engineFailure";
// 利用者の値を送る形にする。詰み探索の起動も同じ規則で送る（`entities/mate-search`）
export { toOptionValues } from "./lib/optionValues";
// 起動の設定を表す文字列。検討の候補手のキャッシュの鍵が読む（`entities/analysis`）
export { runtimeKeyOf } from "./lib/equalRuntime";
// 先手から見た評価値。検討の表（`widgets/analysis-pane`）と対局の読み筋のコメント（`features/game-record`）が読む
export { toSenteEvaluation } from "./lib/senteEvaluation";
// 申告だけを取る。読み手はプリセット編集（`features/settings`）
export { probeEngine } from "./api/tauri";
export { ENGINE_START_FAILURE_NOTICES, engineFailureNoticeOf } from "./lib/engineNotices";
export type { EngineFailureNotice } from "./lib/engineNotices";

export type {
  EngineRuntimeConfig,
  EnginePhase,
  EngineNotReadyReason,
  EngineReadiness,
} from "./model/types";
export type { EngineStartFailure, EngineStartFailureKind } from "./lib/engineFailure";
export type {
  StartWarning,
  UsiOptionDef,
  ProbeOutcome,
  AnalysisResult,
  BookChoice,
  SetOptionValue,
  AnalysisCandidate,
  Evaluation,
  UnresponsiveReason,
} from "./api/rust-types";
