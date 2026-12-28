import type { EngineStatus } from "@/entities/analysis";

/**
 * エンジンの状態に応じて、利用者が次に実行する操作。
 *
 * - `toggle`: 検討の開始または中断。アイコンのボタンで表示する。他の操作は、文字のボタンで表示する
 * - `recover`: 失敗した起動のやり直し。やり直しても成功しない失敗では、設定を開く
 */
export type EngineStep = "restart" | "recover" | "cancel-start" | "toggle";

export function engineStepOf(status: EngineStatus, slowStart: boolean): EngineStep {
  switch (status) {
    case "exited":
    case "unresponsive":
      return "restart";
    case "failed":
    case "cancelled":
      return "recover";
    case "starting":
      return slowStart ? "cancel-start" : "toggle";
    case "no-engine":
    case "standing-by":
    case "analyzing":
    case "finished":
      return "toggle";
  }
}

/** 検討を開始または中断できる場合に true を返す。 */
export function canToggleAnalysis(input: {
  status: EngineStatus;
  isAnalyzing: boolean;
  stopping: boolean;
  canStart: boolean;
}): boolean {
  const { status, isAnalyzing, stopping, canStart } = input;
  return !stopping && status !== "no-engine" && (isAnalyzing || canStart);
}
