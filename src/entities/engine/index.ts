export { EngineProvider } from "@/entities/engine/model/provider";
export { useEngine } from "@/entities/engine/model/useEngine";
export { asStartFailure } from "@/entities/engine/lib/engineFailure";
export { toOptionValues } from "@/entities/engine/lib/optionValues";
export { runtimeKeyOf } from "@/entities/engine/lib/equalRuntime";
export { toSenteEvaluation } from "@/entities/engine/lib/senteEvaluation";
export { probeEngine } from "@/entities/engine/api/tauri";
export {
  ENGINE_START_FAILURE_NOTICES,
  engineFailureNoticeOf,
} from "@/entities/engine/lib/engineNotices";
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
