import type { EngineStatus } from "@/entities/analysis";

/** 次に実行する操作を、アイコンではなく文字のボタンで表示する場合に true を返す。 */
export function isTextStep(status: EngineStatus, slowStart: boolean): boolean {
  switch (status) {
    case "exited":
    case "unresponsive":
    case "failed":
    case "cancelled":
      return true;
    case "starting":
      return slowStart;
    default:
      return false;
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
