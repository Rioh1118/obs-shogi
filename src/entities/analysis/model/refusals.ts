export const START_REFUSED_MESSAGE = "検討を開始できませんでした。再起動してください。";
export const RESTART_FAILED_MESSAGE = "検討を再開できませんでした。再起動してください。";

export const LISTENERS_FAILED_MESSAGE = "検討の結果を受け取れません。アプリを再起動してください。";

const RESTART_REFUSALS: ReadonlySet<string> = new Set([
  START_REFUSED_MESSAGE,
  RESTART_FAILED_MESSAGE,
]);

/** `AnalysisState.error` の文が、エンジンの再起動で復帰できる拒否である場合に真を返す */
export const refusalNeedsRestart = (refusal: string) => RESTART_REFUSALS.has(refusal);
