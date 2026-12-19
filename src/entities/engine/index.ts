/**
 * Rust の `engine` のうち、検討に使うプロセスの寿命と申告の取得だけを写す。対局のエンジンは Rust の `game` が自分で起こし、
 * フロントには `game-event`（`entities/game-session`）しか出さないので、ここには来ない。
 */
export { EngineProvider } from "@/entities/engine/model/provider";
export { useEngine } from "@/entities/engine/model/useEngine";
export { asStartFailure } from "@/entities/engine/lib/engineFailure";
// 利用者の値を送る形にする。詰み探索の起動も同じ規則で送る（`entities/mate-search`）
export { toOptionValues } from "@/entities/engine/lib/optionValues";
// 起動の設定を表す文字列。検討の候補手のキャッシュの鍵が読む（`entities/analysis`）
export { runtimeKeyOf } from "@/entities/engine/lib/equalRuntime";
// 先手から見た評価値。検討の表（`widgets/analysis-pane`）と対局の読み筋のコメント（`features/game-record`）が読む
export { toSenteEvaluation } from "@/entities/engine/lib/senteEvaluation";
// 申告だけを取る。読み手はプリセット編集（`features/settings`）
export { probeEngine } from "@/entities/engine/api/tauri";
export {
  ENGINE_START_FAILURE_NOTICES,
  engineFailureNoticeOf,
} from "@/entities/engine/lib/engineNotices";
// 最後に出した行。状態によって持つ欄が違う。読み手は検討の操作列（`widgets/analysis-pane`）
export { lastOutputOf } from "@/entities/engine/lib/lastOutput";
export type { EngineFailureNotice } from "@/entities/engine/lib/engineNotices";

export type {
  EngineRuntimeConfig,
  EnginePhase,
  EnginePhaseState,
  EngineNotReadyReason,
  EngineReadiness,
} from "@/entities/engine/model/types";
export type {
  EngineStartFailure,
  EngineStartFailureKind,
} from "@/entities/engine/lib/engineFailure";
export type {
  StartWarning,
  UsiOptionDef,
  ProbeOutcome,
  AnalysisResult,
  BookChoice,
  SetOptionValue,
  AnalysisCandidate,
  Evaluation,
} from "@/entities/engine/api/rust-types";
