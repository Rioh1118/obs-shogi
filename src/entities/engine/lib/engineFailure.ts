import { readKindedFailure } from "@/shared/lib/kindedFailure";
import type { StartFailure, StartFailureKind } from "@/entities/engine/api/rust-types";

/** エンジンの起動の失敗。`message` は画面に表示しない。画面の文は `kind` から決定する */
export type EngineStartFailure = Omit<StartFailure, "kind"> & {
  kind: EngineStartFailureKind;
};

/**
 * 起動の失敗の種類。`unknown` は、`invoke` そのものの失敗と、TypeScript に定義がない種類の失敗を
 * 示す
 */
export type EngineStartFailureKind = StartFailureKind | "unknown";

const START_FAILURE_KINDS = {
  spawnFailed: true,
  quarantined: true,
  notUsi: true,
  exitedEarly: true,
  evalTypeMismatch: true,
  timedOut: true,
  invalidValue: true,
  cancelled: true,
  other: true,
} satisfies Record<StartFailureKind, true>;

/**
 * `startAnalysisEngine` と `probeEngine` の reject の値を変換する。種類を判定できない場合は
 * `unknown` にする
 */
export function asStartFailure(error: unknown): EngineStartFailure {
  const field = (name: string): string | null => {
    const value =
      typeof error === "object" && error !== null && name in error
        ? (error as Record<string, unknown>)[name]
        : null;
    return typeof value === "string" ? value : null;
  };
  return {
    ...readKindedFailure(error, START_FAILURE_KINDS),
    lastOutput: field("lastOutput"),
    evalType: field("evalType"),
  };
}
